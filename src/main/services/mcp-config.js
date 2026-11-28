'use strict';
// Configuración de servidores MCP (userData/mcp.json; env y cabeceras cifradas).
const fs = require('fs');
const { mcpFile } = require('../core/paths');
const { enc, dec, writeJson, readJson } = require('../core/storage');
const log = require('../core/log');

function readMcp() {
  const raw = readJson(mcpFile(), [], 'mcp.json');
  if (!Array.isArray(raw)) return [];
  return raw.filter(c => c && typeof c === 'object').map(c => {
    let sec = {};
    try { if (c.secret) sec = JSON.parse(dec(c.secret)); } catch (e) { log.warn('mcp secretos de ' + (c.name || c.id || '?'), e); }
    const { secret, ...rest } = c;
    return { ...rest, env: sec.env || {}, headers: sec.headers || {} };
  });
}
function cleanMcp(list) {
  if (!Array.isArray(list)) return { error: 'Formato inválido.' };
  const out = [], names = new Set();
  for (const k of list.slice(0, 30)) {
    if (!k || typeof k !== 'object') continue;
    const name = String(k.name || '').trim();
    if (!/^[\w .-]{1,40}$/.test(name)) return { error: 'Nombre inválido: usa letras, números, espacios, punto o guion (máx. 40).' };
    if (names.has(name.toLowerCase())) return { error: 'Nombre repetido: ' + name };
    names.add(name.toLowerCase());
    const c = { id: String(k.id || Date.now().toString(36) + out.length).replace(/[^\w-]/g, '').slice(0, 40) || 'm' + out.length, name, type: k.type === 'http' ? 'http' : 'stdio', enabled: k.enabled !== false, auto: !!k.auto, env: {}, headers: {} };
    const pairs = (o, re, what) => {
      for (const [a, b] of Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 50)) {
        if (!re.test(a)) return `${what} inválido: ${a}`;
        (what === 'Variable' ? c.env : c.headers)[a] = String(b).slice(0, 2000);
      }
    };
    if (c.type === 'stdio') {
      c.command = String(k.command || '').trim().slice(0, 500);
      if (!c.command) return { error: `"${name}": falta el comando.` };
      c.args = (Array.isArray(k.args) ? k.args : []).slice(0, 50).map(a => String(a).slice(0, 1000));
      const e = pairs(k.env, /^[A-Za-z_][A-Za-z0-9_]*$/, 'Variable');
      if (e) return { error: e };
    } else {
      c.url = String(k.url || '').trim().slice(0, 1000);
      if (!/^https?:\/\/\S+$/i.test(c.url)) return { error: `"${name}": la URL debe empezar con http:// o https://` };
      const e = pairs(k.headers, /^[A-Za-z0-9-]+$/, 'Cabecera');
      if (e) return { error: e };
    }
    out.push(c);
  }
  return { list: out };
}

const writeMcp = list => writeJson(mcpFile(), list.map(({ env, headers, ...c }) => ({ ...c, secret: enc(JSON.stringify({ env, headers })) })), 0o600);

module.exports = { readMcp, cleanMcp, writeMcp };
