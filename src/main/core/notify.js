'use strict';
// Avisos: tarjeta propia (toast) y notificación del sistema.
const { BrowserWindow, Notification, screen } = require('electron');
const path = require('path');
const state = require('./state');
const { ICON, RENDERER } = require('./paths');

let toastWin = null, toastTimer = null;
function closeToast() {
  clearTimeout(toastTimer);
  if (toastWin && !toastWin.isDestroyed()) toastWin.destroy();
  toastWin = null;
}
function focusMain() {
  const win = state.win;
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
function showToast(title, body, kind) {
  closeToast();
  const wa = screen.getPrimaryDisplay().workArea, W = 380, H = 104;
  toastWin = new BrowserWindow({ width: W, height: H, x: wa.x + wa.width - W - 8, y: wa.y + wa.height - H - 8, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false, skipTaskbar: true, alwaysOnTop: true, focusable: false, show: false, hasShadow: false, webPreferences: { preload: path.join(RENDERER, 'toast', 'toast-preload.js'), contextIsolation: true, sandbox: true } });
  const tw = toastWin;
  tw.setAlwaysOnTop(true, 'screen-saver');
  tw.webContents.on('will-navigate', e => e.preventDefault());
  tw.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  tw.once('ready-to-show', () => { if (!tw.isDestroyed()) tw.showInactive(); });
  tw.loadFile(path.join(RENDERER, 'toast', 'toast.html'), { query: { t: String(title).slice(0, 60), b: String(body || '').replace(/\s+/g, ' ').slice(0, 140), k: kind || 'ok', th: state.notifyCfg.theme } });
  toastTimer = setTimeout(closeToast, 7000);
}
function notify(title, body, force, kind) {
  try {
    const win = state.win, notifyCfg = state.notifyCfg;
    if (!win || win.isDestroyed()) return;
    if (!force) {
      if (!notifyCfg.on) return;
      if (notifyCfg.onlyBg && win.isFocused() && win.isVisible() && !win.isMinimized()) return;
    }
    const st = notifyCfg.style;
    if (st === 'own' || st === 'both') showToast(title, body, kind);
    if ((st === 'system' || st === 'both') && Notification.isSupported()) {
      const n = new Notification({ title, body: String(body || '').replace(/\s+/g, ' ').slice(0, 160), icon: ICON });
      n.on('click', focusMain);
      n.show();
    }
  } catch (e) { require('./log').warn('notificación', e); }
}

module.exports = { notify, closeToast, focusMain };
