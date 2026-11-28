'use strict';
// OAuth 2.1 para servidores MCP remotos: descubrimiento, registro dinámico, PKCE y renovación de tokens.
const http = require('http');
const crypto = require('crypto');

let io = null;   // { openExternal, read, write, enc, dec }
let tokens = {}; // id -> { access, refresh, expires, client_id, token_endpoint, resource }
const inflight = new Map();
const b64u = b => Buffer.from(b).toString('base64url');

function init(o) {
  io = o;
  tokens = {};
  let raw = {};
  try { raw = o.read(); } catch (e) { if (e.code !== 'ENOENT') require('../core/log').warn('oauth lectura', e); }
  for (const [id, v] of Object.entries(raw || {})) { try { tokens[id] = JSON.parse(o.dec(v)); } catch (e) { require('../core/log').warn('oauth token ' + id, e); } }
}
function persist() {
  const out = {};
  for (const [id, t] of Object.entries(tokens)) out[id] = io.enc(JSON.stringify(t));
  io.write(out);
}
const has = id => !!tokens[id];
const bearer = id => tokens[id]?.access || null;
function clear(id) { if (tokens[id]) { delete tokens[id]; persist(); } }

async function getJson(url, init = {}) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
  const t = await r.text();
  if (!r.ok) throw new Error('HTTP ' + r.status + ': ' + t.slice(0, 200));
  try { return JSON.parse(t); } catch { throw new Error('Respuesta no válida de ' + url); }
}
async function postForm(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams(body), signal: AbortSignal.timeout(20000) });
  const t = await r.text();
  let j = {};
  try { j = JSON.parse(t); } catch {}
  if (!r.ok) throw new Error(j.error_description || j.error || 'HTTP ' + r.status + ': ' + t.slice(0, 200));
  return j;
}

async function discover(serverUrl, www) {
  const u = new URL(serverUrl);
  const rm = (/resource_metadata="([^"]+)"/.exec(www || '') || [])[1];
  const p = u.pathname === '/' ? '' : u.pathname.replace(/\/$/, '');
  let res = null;
  for (const c of [rm, u.origin + '/.well-known/oauth-protected-resource' + p, u.origin + '/.well-known/oauth-protected-resource'].filter(Boolean)) {
    try { res = await getJson(c); break; } catch {}
  }
  const issuer = res?.authorization_servers?.[0] || u.origin;
  const a = new URL(issuer), ap = a.pathname.replace(/\/$/, '');
  let meta = null;
  for (const c of [a.origin + '/.well-known/oauth-authorization-server' + ap, a.origin + '/.well-known/openid-configuration' + ap, issuer.replace(/\/$/, '') + '/.well-known/openid-configuration']) {
    try { const m = await getJson(c); if (m.authorization_endpoint && m.token_endpoint) { meta = m; break; } } catch {}
  }
  if (!meta) throw new Error('No se pudo descubrir el inicio de sesión de este servidor. Si tienes un token, ponlo en Cabeceras como "Authorization: Bearer ...".');
  const wsc = (/scope="([^"]+)"/.exec(www || '') || [])[1];
  const scope = (res?.scopes_supported || []).join(' ') || wsc || '';
  return { meta, resource: res?.resource || serverUrl, scope };
}

const pack = (j, base) => {
  if (!j.access_token) throw new Error('El servidor no devolvió access_token.');
  return { ...base, access: j.access_token, refresh: j.refresh_token || base.refresh, expires: Date.now() + (j.expires_in ? j.expires_in * 1000 : 3600e3) };
};

async function login(cfg, www) {
  const { meta, resource, scope } = await discover(cfg.url, www);
  if (!meta.registration_endpoint) throw new Error('Este servidor no permite registro automático de aplicaciones.');
  const state = b64u(crypto.randomBytes(16)), verifier = b64u(crypto.randomBytes(32));
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  let ok, ko;
  const codeP = new Promise((res, rej) => { ok = res; ko = rej; });
  codeP.catch(() => {});
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname !== '/callback') { res.statusCode = 404; return res.end(); }
    const err = u.searchParams.get('error');
    const code = !err && u.searchParams.get('state') === state ? u.searchParams.get('code') : null;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><meta charset="utf-8"><title>Rs-Agent-Ai</title><body style="font-family:sans-serif;text-align:center;margin-top:20vh">' + (code ? '✓ Sesión iniciada. Puedes cerrar esta pestaña y volver a la app.' : 'No se pudo iniciar sesión. Vuelve a la app e inténtalo de nuevo.') + '</body>');
    if (code) ok(code); else ko(new Error(err ? 'Acceso denegado: ' + (u.searchParams.get('error_description') || err) : 'Respuesta de inicio de sesión inválida.'));
  });
  await new Promise((res, rej) => { srv.once('error', rej); srv.listen(0, '127.0.0.1', res); });
  const timer = setTimeout(() => ko(new Error('Tiempo agotado esperando el inicio de sesión (5 min).')), 300000);
  try {
    const redirect = 'http://127.0.0.1:' + srv.address().port + '/callback';
    const reg = await getJson(meta.registration_endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ client_name: 'Rs-Agent-Ai', redirect_uris: [redirect], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', ...(scope ? { scope } : {}) })
    });
    if (!reg.client_id) throw new Error('El servidor no devolvió client_id.');
    const q = new URLSearchParams({ response_type: 'code', client_id: reg.client_id, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', state, resource, ...(scope ? { scope } : {}) });
    const url = meta.authorization_endpoint + (meta.authorization_endpoint.includes('?') ? '&' : '?') + q;
    if (!/^https?:\/\//i.test(url)) throw new Error('Dirección de inicio de sesión no válida.');
    io.openExternal(url);
    const code = await codeP;
    const j = await postForm(meta.token_endpoint, { grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: reg.client_id, code_verifier: verifier, resource });
    tokens[cfg.id] = pack(j, { client_id: reg.client_id, token_endpoint: meta.token_endpoint, resource });
    persist();
  } finally { clearTimeout(timer); srv.close(); }
}

function refresh(id) {
  const t = tokens[id];
  if (!t || !t.refresh) return Promise.resolve(false);
  if (inflight.has(id)) return inflight.get(id);
  const p = postForm(t.token_endpoint, { grant_type: 'refresh_token', refresh_token: t.refresh, client_id: t.client_id, resource: t.resource })
    .then(j => { tokens[id] = pack(j, t); persist(); return true; })
    .catch(() => false)
    .finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
}
async function fresh(id) {
  const t = tokens[id];
  if (t && t.refresh && t.expires - Date.now() < 60000) await refresh(id);
}

module.exports = { init, has, bearer, clear, login, refresh, fresh };
