'use strict';
// Punto de entrada del proceso principal: ciclo de vida de la app.
const { app, dialog, safeStorage, shell } = require('electron');
const fs = require('fs');
const path = require('path');

app.setName('Rs-Agent-Ai');
app.setPath('userData', path.join(app.getPath('appData'), 'agente-ia'));

const state = require('./core/state');
const { oauthFile } = require('./core/paths');
const { enc, dec, writeJson } = require('./core/storage');
const { createWindow } = require('./core/window');
const { registerAll } = require('./ipc');
const mcp = require('./mcp/client');
const oauth = require('./mcp/oauth');
const bt = require('./betatester');
const { readMcp } = require('./services/mcp-config');

registerAll();

app.on('before-quit', () => { bt.shutdown(); mcp.shutdown(); });
app.whenReady().then(() => {
  if (process.platform === 'win32') app.setAppUserModelId('com.rs.agentai');
  createWindow();
  const file = oauthFile();
  oauth.init({ openExternal: u => shell.openExternal(u), read: () => JSON.parse(fs.readFileSync(file, 'utf8')), write: o => writeJson(file, o, 0o600), enc, dec });
  mcp.load(readMcp()).catch(() => {});
  if (!safeStorage.isEncryptionAvailable()) {
    dialog.showMessageBox(state.win, { type: 'warning', title: 'Rs-Agent-Ai', message: 'Este sistema no tiene almacén seguro de claves (keyring).', detail: 'Tus API keys se guardarán sin cifrar en el disco. En Linux instala gnome-keyring o kwallet.' }).catch(() => {});
  }
});
app.on('window-all-closed', () => app.quit());
