'use strict';
// Punto de entrada del proceso principal: ciclo de vida de la app.
const { app, dialog, safeStorage, shell } = require('electron');
const fs = require('fs');
const path = require('path');

app.setName('Rs-Agent-Ai');
app.setPath('userData', path.join(app.getPath('appData'), 'agente-ia'));

const log = require('./core/log');
const state = require('./core/state');
const { oauthFile } = require('./core/paths');
const { enc, dec, writeJson, init: initStorage } = require('./core/storage');
const { createWindow } = require('./core/window');
const { registerAll } = require('./ipc');
const mcp = require('./mcp/client');
const oauth = require('./mcp/oauth');
const bt = require('./betatester');
const { readMcp } = require('./services/mcp-config');

const userData = app.getPath('userData');
log.init(path.join(userData, 'logs'));
initStorage(userData);

// Errores que antes se perdían: quedan en el registro (userData/logs/app.log) y se avisa una sola vez.
let crashShown = false;
process.on('uncaughtException', e => {
  log.error('uncaughtException', e);
  if (!crashShown && app.isReady()) { crashShown = true; try { dialog.showErrorBox('Rs-Agent-Ai', 'Ocurrió un error inesperado. Quedó guardado en el registro:\n' + log.file()); } catch {} }
});
process.on('unhandledRejection', r => log.error('unhandledRejection', r));
app.on('render-process-gone', (_e, _wc, d) => log.error('render-process-gone', JSON.stringify(d)));
app.on('child-process-gone', (_e, d) => log.error('child-process-gone', JSON.stringify(d)));

// Una sola instancia: si se abre otra vez, se trae al frente la ventana existente.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  app.on('second-instance', () => {
    const w = state.win;
    if (w && !w.isDestroyed()) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); }
  });
  registerAll();

  app.on('before-quit', () => { bt.shutdown(); mcp.shutdown(); });
  app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId('com.rs.agentai');
    createWindow();
    const file = oauthFile();
    oauth.init({ openExternal: u => shell.openExternal(u), read: () => JSON.parse(fs.readFileSync(file, 'utf8')), write: o => writeJson(file, o, 0o600), enc, dec });
    mcp.load(readMcp()).catch(e => log.error('mcp.load', e));
    if (!safeStorage.isEncryptionAvailable()) {
      try { const n = require('./services/keys').upgradeKeys(); if (n) log.info('claves', n + ' clave(s) pasaron al cifrado local'); } catch (e) { log.error('upgradeKeys', e); }
      dialog.showMessageBox(state.win, { type: 'warning', title: 'Rs-Agent-Ai', message: 'Este sistema no tiene almacén seguro de claves (keyring).', detail: 'Tus API keys se guardarán cifradas con una clave local que queda junto a tus datos: es menos seguro que el keyring. En Linux instala gnome-keyring o kwallet.' }).catch(() => {});
    }
  });
  app.on('window-all-closed', () => app.quit());
}
