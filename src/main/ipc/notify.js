'use strict';
// IPC: avisos, toast y tema de la barra de título.
const { ipcMain } = require('electron');
const state = require('../core/state');
const { notify, closeToast, focusMain } = require('../core/notify');

function register() {
  ipcMain.on('toast:click', () => { closeToast(); focusMain(); });
  ipcMain.on('toast:close', () => closeToast());
  ipcMain.handle('notify:set', (_e, c) => { c = c || {}; state.notifyCfg = { on: !!c.on, onlyBg: !!c.onlyBg, style: ['own', 'system', 'both'].includes(c.style) ? c.style : 'own', theme: c.theme === 'light' ? 'light' : 'dark' }; return true; });
  ipcMain.handle('notify:test', () => { notify('Rs-Agent-Ai', 'Así se verán los avisos.', true, 'ok'); state.win.webContents.send('notify:sound', 'done'); return true; });
  ipcMain.on('theme:set', (_e, t) => {
    try { state.win.setTitleBarOverlay(t === 'dark' ? { color: '#00000000', symbolColor: '#ECE8DF', height: 52 } : { color: '#00000000', symbolColor: '#1D1A14', height: 52 }); } catch {}
  });
}

module.exports = { register };
