'use strict';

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
