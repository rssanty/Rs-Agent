'use strict';
// IPC: lista, apertura, borrado, renombrado y fijado de chats.
const fs = require('fs');
const path = require('path');
const { ipcMain } = require('electron');
const state = require('../core/state');
const { chatsDir } = require('../core/paths');
const { view, patchChat } = require('../services/chats');
const { validWorkspace } = require('../services/workspace');
const log = require('../core/log');

const { histories, meta, pending, deleted } = state;

function register() {
  ipcMain.handle('chats:list', (_e, tab) => {
    const out = [];
    try {
      for (const f of fs.readdirSync(chatsDir())) {
        if (!f.endsWith('.json')) continue;
        try {
          const d = JSON.parse(fs.readFileSync(path.join(chatsDir(), f), 'utf8'));
          if ((!tab || d.tab === tab) && Array.isArray(d.history)) out.push({ id: d.id, title: d.title, updated: d.updated, tab: d.tab, provider: d.provider, pinned: !!d.pinned, workspace: d.tab === 'work' ? d.workspace || null : null });
        } catch (e) { log.warn('chat dañado ' + f, e); }
      }
    } catch (e) { log.warn('chats:list', e); }
    return out.sort((a, b) => b.updated - a.updated);
  });

  ipcMain.handle('chats:open', (_e, id) => {
    try {
      const d = JSON.parse(fs.readFileSync(path.join(chatsDir(), path.basename(id) + '.json'), 'utf8'));
      if (!Array.isArray(d.history) || !histories[d.tab]) return { error: 'Chat dañado.' };
      histories[d.tab] = d.history;
      meta[d.tab] = { id: d.id, title: d.title, provider: d.provider, model: d.model, pinned: !!d.pinned, usage: d.usage || { input: 0, output: 0, cost: null } };
      if (d.tab === 'work') state.workspace = validWorkspace(d.workspace);
      return { id: d.id, tab: d.tab, provider: d.provider, model: d.model, workspace: d.tab === 'work' ? state.workspace : null, usage: meta[d.tab].usage, view: view(d.history) };
    } catch { return { error: 'No se pudo abrir el chat.' }; }
  });

  ipcMain.handle('chats:delete', (_e, id) => {
    if (['chat', 'work'].some(t => meta[t]?.id === id)) { state.abort?.abort(); for (const r of pending.values()) r({ ok: false }); pending.clear(); }
    try { fs.unlinkSync(path.join(chatsDir(), path.basename(id) + '.json')); } catch {}
    for (const t of ['chat', 'work']) if (meta[t]?.id === id) { meta[t] = null; histories[t] = []; deleted.add(id); }
    return true;
  });
  ipcMain.handle('chats:rename', (_e, id, title) => {
    const t = String(title).trim().slice(0, 80);
    if (!t) return { error: 'El nombre no puede estar vacío.' };
    try { patchChat(id, d => { d.title = t; }); return { ok: true }; } catch { return { error: 'No se pudo renombrar.' }; }
  });
  ipcMain.handle('chats:pin', (_e, id, pinned) => {
    try { patchChat(id, d => { d.pinned = !!pinned; }); return { ok: true }; } catch { return { error: 'No se pudo fijar.' }; }
  });
  ipcMain.handle('chat:reset', (_e, tab) => { if (tab in histories) { histories[tab] = []; meta[tab] = null; } });
}

module.exports = { register };
