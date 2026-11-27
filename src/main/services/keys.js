'use strict';
// API keys por proveedor: lectura/escritura cifrada, orden de uso y validaciones.
const fs = require('fs');
const { PROVIDERS } = require('../agent/providers');
const { keysFile } = require('../core/paths');
const { dec, writeJson } = require('../core/storage');

function readKeys() {
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(keysFile(), 'utf8')); } catch {}
  const out = {};
  for (const [p, v] of Object.entries(raw)) out[p] = typeof v === 'string' ? { active: 'principal', items: { principal: v } } : v;
  return out;
}
const writeKeys = k => writeJson(keysFile(), k, 0o600);
function keyOrder(p) {
  const k = readKeys()[p];
  if (!k) return [];
  return [k.active, ...Object.keys(k.items).filter(n => n !== k.active)].filter(n => k.items[n]);
}
const getKey = (p, name) => { const k = readKeys()[p]; return k && k.items[name] ? dec(k.items[name]) : null; };
function setActive(p, name) { const k = readKeys(); if (k[p]) { k[p].active = name; writeKeys(k); } }

const validProvider = p => typeof p === 'string' && Object.prototype.hasOwnProperty.call(PROVIDERS, p);
const validName = n => typeof n === 'string' && /^[\w .@-]{1,60}$/.test(n) && !['__proto__', 'constructor', 'prototype'].includes(n);

module.exports = { readKeys, writeKeys, keyOrder, getKey, setActive, validProvider, validName };
