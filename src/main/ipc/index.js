'use strict';
// Registro de todos los canales IPC (un módulo por dominio).
const modules = [
  require('./workspace'),
  require('./providers'),
  require('./chats'),
  require('./settings'),
  require('./mcp'),
  require('./notify'),
  require('./system'),
  require('./agent')
];

const registerAll = () => modules.forEach(m => m.register());

module.exports = { registerAll };
