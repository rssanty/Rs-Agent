'use strict';
// Rutas de la app: recursos empaquetados y datos del usuario (userData).
const { app } = require('electron');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const data = (...p) => path.join(app.getPath('userData'), ...p);

module.exports = {
  ROOT,
  RENDERER: path.join(ROOT, 'src', 'renderer'),
  ICON: path.join(ROOT, 'build', 'icon.png'),
  keysFile: () => data('keys.json'),
  chatsDir: () => data('chats'),
  backupsDir: () => data('backups'),
  agentsDir: () => data('agents'),
  pricesFile: () => data('prices.json'),
  skillsFile: () => data('skills.json'),
  bgDir: () => data('background'),
  mcpFile: () => data('mcp.json'),
  oauthFile: () => data('oauth.json')
};
