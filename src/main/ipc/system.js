'use strict';
// IPC: fondo personalizado, descarga de recursos para el panel y apertura de enlaces.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ipcMain, dialog, shell } = require('electron');
const state = require('../core/state');
const { bgDir } = require('../core/paths');
const tools = require('../agent/tools');
const mcp = require('../mcp/client');
const { BG_MIME, bgRead, bgWipe } = require('../services/background');
const log = require('../core/log');

function register() {
  ipcMain.handle('bg:pick', async () => {
    const r = await dialog.showOpenDialog(state.win, { properties: ['openFile'], filters: [{ name: 'Imágenes', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'] }] });
    if (r.canceled || !r.filePaths[0]) return { canceled: true };
    const src = r.filePaths[0], ext = path.extname(src).toLowerCase();
    if (!BG_MIME[ext]) return { error: 'Formato no compatible.' };
    try {
      if (fs.statSync(src).size > 15 * 1024 * 1024) return { error: 'La imagen pesa más de 15 MB.' };
      fs.mkdirSync(bgDir(), { recursive: true });
      bgWipe();
      fs.copyFileSync(src, path.join(bgDir(), 'bg' + ext));
      return { ok: true, dataUrl: bgRead() };
    } catch { return { error: 'No se pudo copiar la imagen.' }; }
  });
  ipcMain.handle('bg:get', () => bgRead());
  ipcMain.handle('bg:clear', () => { bgWipe(); return true; });
  ipcMain.handle('res:fetch', async (_e, u) => {
    try {
      u = String(u);
      const max = 60 * 1024 * 1024;
      if (!/^https?:\/\//i.test(u)) return { error: 'URL no válida.' };
      if (tools.isPrivateUrl(u)) return { error: 'Dirección bloqueada.' };
      const r = await fetch(u, { signal: AbortSignal.timeout(45000), redirect: 'follow' });
      if (!r.ok) return { error: 'HTTP ' + r.status };
      if (tools.isPrivateUrl(r.url)) return { error: 'Dirección bloqueada.' };
      if (Number(r.headers.get('content-length')) > max) return { error: 'Archivo demasiado grande (máx. 60 MB).' };
      const chunks = [];
      let n = 0;
      for await (const c of r.body) {
        n += c.length;
        if (n > max) return { error: 'Archivo demasiado grande (máx. 60 MB).' };
        chunks.push(c);
      }
      return { data: Buffer.concat(chunks).toString('base64'), type: r.headers.get('content-type') || '' };
    } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('res:img', (_e, id) => mcp.img(id) || { error: 'Imagen no disponible.' });
  ipcMain.handle('res:save', async (_e, name, b64) => {
    try {
      const safe = String(name || 'imagen.png').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
      const r = await dialog.showSaveDialog(state.win, { defaultPath: safe });
      if (r.canceled || !r.filePath) return { canceled: true };
      fs.writeFileSync(r.filePath, Buffer.from(String(b64), 'base64'));
      return { ok: true };
    } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('app:user', () => ({ name: os.hostname() }));
  ipcMain.handle('logs:open', async () => {
    const d = log.dir();
    if (!d) return 'El registro todavía no está activo.';
    fs.mkdirSync(d, { recursive: true });
    return (await shell.openPath(d)) || '';
  });
  ipcMain.handle('open:url', (_e, u) => { if (/^https?:\/\//i.test(String(u))) shell.openExternal(String(u)); return true; });
}

module.exports = { register };
