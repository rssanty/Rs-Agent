'use strict';
// Estado mutable compartido del proceso principal (un único objeto para todos los módulos).
const BT_TTL = 10 * 60 * 1000; // la autorización del Betatester caduca a los 10 min

const state = {
  win: null,
  workspace: null,
  abort: null,
  running: false,
  deleted: new Set(),
  histories: { chat: [], work: [] },
  meta: { chat: null, work: null },
  pending: new Map(),
  sessionAllow: new Set(),
  gitChecked: new Set(),
  notifyCfg: { on: true, onlyBg: true, style: 'own', theme: 'dark' },
  btAllow: false,
  btUntil: 0,
  btOk() { return this.btAllow && Date.now() < this.btUntil; },
  btGrant() { this.btAllow = true; this.btUntil = Date.now() + BT_TTL; }
};

module.exports = state;
