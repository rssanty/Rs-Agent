'use strict';
// Registro de errores en userData/logs/app.log (rota a 1 MB). Oculta claves y tokens.
const fs = require('fs');
const path = require('path');
const { restrict } = require('./private');

const MAX = 1024 * 1024;
let dir = null;

function init(d) {
  dir = d;
  try { fs.mkdirSync(dir, { recursive: true }); restrict(dir, true); } catch {}
}

const redact = s => String(s).replace(/(sk-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{20,}|Bearer\s+[A-Za-z0-9._~+\/=-]{8,}|(?:api[_-]?key|token|secret|password)["':= ]+[^\s"',}]{6,})/gi, '[oculto]');

function write(level, ctx, err) {
  const msg = err && err.stack ? err.stack : err && err.message ? err.message : err;
  const line = `${new Date().toISOString()} ${level} [${ctx}] ${redact(msg)}\n`;
  if (!dir) { if (level === 'ERROR') { try { process.stderr.write(line); } catch {} } return line; }
  try {
    const f = path.join(dir, 'app.log');
    try { if (fs.statSync(f).size > MAX) fs.renameSync(f, f + '.1'); } catch {}
    fs.appendFileSync(f, line, { mode: 0o600 });
  } catch {}
  return line;
}

module.exports = {
  init,
  redact,
  error: (ctx, err) => write('ERROR', ctx, err),
  warn: (ctx, err) => write('WARN', ctx, err),
  info: (ctx, msg) => write('INFO', ctx, msg),
  file: () => (dir ? path.join(dir, 'app.log') : null),
  dir: () => dir
};
