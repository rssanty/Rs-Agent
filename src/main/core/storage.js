'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const log = require('./log');
const { restrict } = require('./private');

const ss = () => { try { return require('electron').safeStorage; } catch { return undefined; } };
const avail = () => { const s = ss(); return !!(s && s.isEncryptionAvailable && s.isEncryptionAvailable()); };



let seedDir = process.env.RSAGENT_DATA || path.join(os.homedir(), '.rs-agent-ai');
const init = d => { seedDir = d; };
function seed() {
  const f = path.join(seedDir, '.seed');
  try { const b = fs.readFileSync(f); if (b.length === 32) return b; } catch {}
  const b = crypto.randomBytes(32);
  fs.mkdirSync(seedDir, { recursive: true });
  fs.writeFileSync(f, b, { mode: 0o600 });
  if (!restrict(f)) log.warn('permisos', 'No se pudo restringir el acceso a ' + f);
  return b;
}
function encFallback(s) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', seed(), iv);
  const ct = Buffer.concat([c.update(String(s), 'utf8'), c.final()]);
  return 'v2:' + Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}
function decFallback(v) {
  const b = Buffer.from(String(v).slice(3), 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', seed(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

const enc = s => (avail() ? ss().encryptString(s).toString('base64') : encFallback(s));
const dec = v => (String(v).startsWith('v2:') ? decFallback(v) : avail() ? ss().decryptString(Buffer.from(v, 'base64')) : Buffer.from(v, 'base64').toString());

const tmpName = f => `${f}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;

function writeJson(f, data, mode) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const t = tmpName(f);
  fs.writeFileSync(t, JSON.stringify(data), mode ? { mode } : undefined);
  fs.renameSync(t, f);
  if (mode && !restrict(f)) log.warn('permisos', 'No se pudo restringir el acceso a ' + f);
}


function readJson(f, fallback, label) {
  let txt;
  try { txt = fs.readFileSync(f, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') log.warn(label || f, e); return fallback; }
  try { return JSON.parse(txt); } catch (e) {
    log.error(label || f, e);
    try { fs.copyFileSync(f, f + '.corrupto-' + Date.now()); } catch {}
    return fallback;
  }
}


function upgrade(v) {
  if (avail() || typeof v !== 'string' || v.startsWith('v2:')) return v;
  let plain;
  try { plain = Buffer.from(v, 'base64').toString('utf8'); } catch { return v; }
  return /^[\x20-\x7e]+$/.test(plain) ? encFallback(plain) : v;
}

module.exports = { enc, dec, writeJson, readJson, init, tmpName, avail, upgrade };
