'use strict';
// IPC: carpeta de trabajo, árbol de archivos, permisos del proyecto y deshacer cambios.
const fs = require('fs');
const path = require('path');
const { ipcMain, dialog } = require('electron');
const state = require('../core/state');
const { backupsDir } = require('../core/paths');
const tools = require('../agent/tools');
const perms = require('../agent/perms');
const backup = require('../agent/backup');
const { validWorkspace } = require('../services/workspace');

const { histories, meta } = state;

function register() {
  let fileCache = { root: null, t: 0, list: [] };
  ipcMain.handle('ws:files', (_e, q) => {
    if (!state.workspace) return [];
    const now = Date.now();
    if (fileCache.root !== state.workspace || now - fileCache.t > 4000) {
      const rules = perms.load(state.workspace).rules;
      fileCache = { root: state.workspace, t: now, list: tools.listFiles(state.workspace, rel => perms.isBlocked(rules, rel)) };
    }
    const s = String(q || '').toLowerCase();
    const scored = [];
    for (const rel of fileCache.list) {
      const l = rel.toLowerCase(), base = l.split('/').pop();
      const sc = !s ? 3 : base.startsWith(s) ? 0 : base.includes(s) ? 1 : l.includes(s) ? 2 : -1;
      if (sc >= 0) scored.push([sc, rel.length, rel]);
    }
    return scored.sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 8).map(x => x[2]);
  });
  ipcMain.handle('ws:pick', async () => {
    const r = await dialog.showOpenDialog(state.win, { properties: ['openDirectory'] });
    if (!r.canceled && validWorkspace(r.filePaths[0])) { state.workspace = r.filePaths[0]; histories.work = []; meta.work = null; }
    return state.workspace;
  });
  ipcMain.handle('ws:set', (_e, p) => {
    if (!validWorkspace(p)) return null;
    state.workspace = p; histories.work = []; meta.work = null;
    return state.workspace;
  });
  ipcMain.handle('changes:undo', () => {
    const id = meta.work?.id;
    if (!id || !state.workspace) return { error: 'No hay un chat de trabajo activo.' };
    try {
      const r = backup.undoLast(backupsDir(), id, state.workspace);
      return r ? { ok: true, tool: r.tool, rel: r.rel } : { none: true };
    } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('perms:get', () => (state.workspace ? { text: perms.read(state.workspace) } : { error: 'Elige un proyecto.' }));
  ipcMain.handle('perms:set', (_e, text) => (state.workspace ? perms.save(state.workspace, text) : { error: 'Elige un proyecto.' }));
  ipcMain.handle('ws:tree', (_e, rel) => {
    if (!state.workspace) return { entries: [] };
    try {
      const dir = tools.safe(state.workspace, rel || '.');
      const rules = perms.load(state.workspace).rules;
      const entries = fs.readdirSync(dir, { withFileTypes: true })
        .filter(d => !['.git', 'node_modules'].includes(d.name))
        .filter(d => !perms.isBlocked(rules, path.relative(state.workspace, path.join(dir, d.name)).split(path.sep).join('/')))
        .map(d => ({ name: d.name, dir: d.isDirectory() }))
        .sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
      return { entries };
    } catch { return { entries: [] }; }
  });
}

module.exports = { register };
