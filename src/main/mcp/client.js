'use strict';
// Cliente MCP (Model Context Protocol) sin dependencias: servidores locales (stdio) y remotos (HTTP).
const { spawn, execFile } = require('child_process');
const os = require('os');
const oauth = require('./oauth');

const PROTO = '2024-11-05';
const T_INIT = 30000, T_CALL = 120000, MAX_OUT = 100 * 1024;
const clean = s => String(s).replace(/[^a-zA-Z0-9_-]/g, '_');
const abortErr = () => Object.assign(new Error('Detenido.'), { name: 'AbortError' });

class Stdio {
  constructor(cfg) { this.cfg = cfg; this.id = 0; this.pending = new Map(); this.buf = ''; this.err = ''; this.closed = false; }
  start() {
    const { command, args = [], env = {} } = this.cfg;
    const opts = { cwd: os.homedir(), env: { ...process.env, ...env }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] };
    const q = a => (/[\s"&|<>^]/.test(a) ? '"' + a.replace(/"/g, '\\"') + '"' : a);
    this.p = process.platform === 'win32' ? spawn([command, ...args].map(q).join(' '), { ...opts, shell: true }) : spawn(command, args, opts);
    this.p.stdin.on('error', () => {});
    this.p.on('error', e => this.dead('No se pudo iniciar "' + command + '": ' + e.message));
    this.p.on('exit', code => this.dead('El servidor se cerró (código ' + code + ').'));
    this.p.stderr.on('data', d => { this.err = (this.err + d).slice(-1500); });
    this.p.stdout.on('data', d => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        if (line) this.onLine(line);
      }
      if (this.buf.length > 5 * 1024 * 1024) this.buf = '';
    });
  }
  dead(msg) {
    if (this.closed) return;
    this.closed = true;
    this.why = msg;
    for (const p of [...this.pending.values()]) p.reject(new Error(msg));
  }
  onLine(line) {
    let m;
    try { m = JSON.parse(line); } catch { return; }
    if (m.id != null && !m.method) {
      const p = this.pending.get(m.id);
      if (!p) return;
      if (m.error) p.reject(new Error(m.error.message || 'Error MCP')); else p.resolve(m.result);
    } else if (m.id != null && m.method) {
      this.send(m.method === 'ping' ? { jsonrpc: '2.0', id: m.id, result: {} } : { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'No soportado' } });
    }
  }
  send(m) { try { this.p.stdin.write(JSON.stringify(m) + '\n'); } catch {} }
  notify(method, params) { this.send({ jsonrpc: '2.0', method, params }); return Promise.resolve(); }
  request(method, params, ms, signal) {
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(new Error(this.why));
      if (signal?.aborted) return reject(abortErr());
      const id = ++this.id;
      const done = (fn, v) => { clearTimeout(t); signal?.removeEventListener('abort', onAbort); this.pending.delete(id); fn(v); };
      const t = setTimeout(() => done(reject, new Error('Tiempo agotado esperando "' + method + '".')), ms);
      const onAbort = () => { this.notify('notifications/cancelled', { requestId: id, reason: 'Detenido' }); done(reject, abortErr()); };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.pending.set(id, { resolve: v => done(resolve, v), reject: e => done(reject, e) });
      this.send({ jsonrpc: '2.0', id, method, params });
    });
  }
  close() {
    this.closed = true;
    this.why ||= 'Servidor detenido.';
    try {
      if (process.platform === 'win32' && this.p?.pid) execFile('taskkill', ['/pid', String(this.p.pid), '/T', '/F'], () => {});
      else this.p?.kill();
    } catch {}
  }
}

class Http {
  constructor(cfg) { this.cfg = cfg; this.id = 0; this.sid = null; this.err = ''; }
  headers() {
    const tok = oauth.bearer(this.cfg.id), user = this.cfg.headers || {};
    const hasAuth = Object.keys(user).some(k => k.toLowerCase() === 'authorization');
    return { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(this.sid ? { 'Mcp-Session-Id': this.sid, 'MCP-Protocol-Version': PROTO } : {}), ...(tok && !hasAuth ? { Authorization: 'Bearer ' + tok } : {}), ...user };
  }
  async post(body, ms, signal, retried) {
    if (signal?.aborted) throw abortErr();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    const onAbort = () => ctl.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      await Promise.race([oauth.fresh(this.cfg.id), new Promise((_, no) => { if (ctl.signal.aborted) no(abortErr()); else ctl.signal.addEventListener('abort', () => no(abortErr()), { once: true }); })]);
      const res = await fetch(this.cfg.url, { method: 'POST', headers: this.headers(), body: JSON.stringify(body), signal: ctl.signal });
      const sid = res.headers.get('mcp-session-id');
      if (sid) this.sid = sid;
      if (res.status === 401) {
        await res.text().catch(() => {});
        if (!retried && await oauth.refresh(this.cfg.id)) return await this.post(body, ms, signal, true);
        throw Object.assign(new Error('Requiere iniciar sesión: ve a Ajustes > MCP y pulsa "Iniciar sesión".'), { code: 'AUTH', www: res.headers.get('www-authenticate') || '' });
      }
      if (!res.ok) throw new Error('HTTP ' + res.status + ': ' + (await res.text()).slice(0, 300));
      if (body.id == null) { await res.text().catch(() => {}); return null; }
      if ((res.headers.get('content-type') || '').includes('text/event-stream')) {
        const reader = res.body.getReader(), dec = new TextDecoder();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const parts = buf.split(/\r?\n\r?\n/);
          buf = parts.pop();
          for (const ev of parts) {
            const data = ev.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n');
            try { const m = JSON.parse(data); if (m.id === body.id) { reader.cancel().catch(() => {}); return m; } } catch {}
          }
        }
        throw new Error('El servidor cerró la respuesta sin resultado.');
      }
      return await res.json();
    } catch (e) {
      if (signal?.aborted) throw abortErr();
      if (e.name === 'AbortError') throw new Error('Tiempo agotado.');
      throw e;
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
  }
  async request(method, params, ms, signal) {
    const id = ++this.id;
    const m = await this.post({ jsonrpc: '2.0', id, method, params }, ms, signal);
    if (!m) throw new Error('Respuesta vacía.');
    if (m.error) throw new Error(m.error.message || 'Error MCP');
    return m.result;
  }
  notify(method, params) { return this.post({ jsonrpc: '2.0', method, params }, 10000).catch(() => {}); }
  close() { if (this.sid) fetch(this.cfg.url, { method: 'DELETE', headers: this.headers() }).catch(() => {}); }
}

const servers = new Map(); // id -> { cfg, key, client, tools, status, error }
let byName = new Map();    // nombre expuesto -> { sid, tool }
let defsCache = [];

function rebuild() {
  const names = new Map(), defs = [];
  for (const [sid, st] of servers) {
    if (st.status !== 'ready') continue;
    for (const t of st.tools) {
      if (!t || typeof t.name !== 'string') continue;
      let name = ('mcp__' + clean(st.cfg.name) + '__' + clean(t.name)).slice(0, 64), n = 1;
      while (names.has(name)) name = name.slice(0, 60) + '_' + n++;
      names.set(name, { sid, tool: t.name });
      const sch = t.inputSchema && typeof t.inputSchema === 'object' ? { ...t.inputSchema } : {};
      delete sch.$schema;
      defs.push({ name, description: ('[MCP ' + st.cfg.name + '] ' + (t.description || t.title || t.name)).slice(0, 1000), parameters: { ...sch, type: 'object', properties: sch.properties || {} } });
    }
  }
  byName = names;
  defsCache = defs;
}

async function startServer(cfg, key) {
  const st = { cfg, key, client: null, tools: [], status: 'starting', error: '' };
  servers.set(cfg.id, st);
  try {
    const client = cfg.type === 'http' ? new Http(cfg) : new Stdio(cfg);
    st.client = client;
    if (client.start) client.start();
    await client.request('initialize', { protocolVersion: PROTO, capabilities: {}, clientInfo: { name: 'Rs-Agent-Ai', version: '1.0.0' } }, T_INIT);
    await client.notify('notifications/initialized', {});
    const list = [];
    let cursor;
    for (let i = 0; i < 20; i++) {
      const r = await client.request('tools/list', cursor ? { cursor } : {}, T_INIT);
      list.push(...(r.tools || []));
      cursor = r.nextCursor;
      if (!cursor) break;
    }
    st.tools = list.slice(0, 100);
    st.status = 'ready';
  } catch (e) {
    st.status = e.code === 'AUTH' ? 'auth' : 'error';
    st.www = e.www || '';
    st.error = (e.message + (st.client?.err ? '\n' + st.client.err.trim() : '')).slice(0, 600);
    try { st.client?.close(); } catch {}
  }
  rebuild();
}

// Arranca los servidores activos y detiene los demás; los que no cambiaron se conservan.
async function load(list) {
  const want = new Map(list.filter(c => c.enabled).map(c => [c.id, c]));
  for (const [id, st] of [...servers]) {
    if (!want.has(id) || st.key !== JSON.stringify(want.get(id)) || st.status === 'error' || st.status === 'auth') { try { st.client?.close(); } catch {} servers.delete(id); }
  }
  rebuild();
  await Promise.all([...want.values()].filter(c => !servers.has(c.id)).map(c => startServer(c, JSON.stringify(c))));
}

const defs = () => defsCache;
const find = name => defsCache.find(d => d.name === name);
const isTool = name => byName.has(name);
const label = name => {
  const e = byName.get(name);
  return { server: e ? servers.get(e.sid).cfg.name : '', tool: e ? e.tool : name };
};
const autoApprove = name => { const e = byName.get(name); return !!(e && servers.get(e.sid).cfg.auto); };

const imgs = require('../services/imgstore');
const stashImg = c => imgs.stash(c.data, c.mimeType);
const img = id => imgs.get(id);

async function run(name, args, signal) {
  const e = byName.get(name);
  if (!e) throw new Error('Herramienta MCP no disponible.');
  const st = servers.get(e.sid);
  let r;
  try { r = await st.client.request('tools/call', { name: e.tool, arguments: args && typeof args === 'object' ? args : {} }, T_CALL, signal); }
  catch (err) { if (err.code === 'AUTH') { st.needsAuth = true; st.www = err.www; } throw err; }
  let text = (r.content || []).map(c => (c.type === 'text' ? c.text : c.type === 'image' ? '[imagen ' + (c.mimeType || '') + ' omitida · img:' + stashImg(c) + ']' : c.type === 'resource' ? (c.resource?.text ?? '[recurso ' + c.resource?.uri + ']') : c.type === 'resource_link' ? '[enlace: ' + c.uri + ']' : JSON.stringify(c))).join('\n');
  if (!text && r.structuredContent) text = JSON.stringify(r.structuredContent);
  if (r.isError) throw new Error(text || 'El servidor MCP devolvió un error.');
  return text.length > MAX_OUT ? text.slice(0, MAX_OUT) + '\n[…resultado recortado]' : text || '(sin contenido)';
}

const status = () => [...servers].map(([id, st]) => ({ id, status: st.status, error: st.error, tools: st.tools.map(t => t.name), auth: st.status === 'auth' || !!st.needsAuth, signed: oauth.has(id) }));
async function login(id) {
  const st = servers.get(id);
  if (!st) throw new Error('Activa el servidor primero.');
  if (st.cfg.type !== 'http') throw new Error('Solo los servidores remotos permiten iniciar sesión.');
  await oauth.login(st.cfg, st.www || '');
  st.needsAuth = false;
  try { st.client?.close(); } catch {}
  await startServer(st.cfg, st.key);
}
function logout(id) { oauth.clear(id); const st = servers.get(id); if (st) st.needsAuth = false; }
function shutdown() { for (const st of servers.values()) { try { st.client?.close(); } catch {} } servers.clear(); rebuild(); }

module.exports = { load, defs, find, isTool, label, autoApprove, run, img, status, login, logout, shutdown };
