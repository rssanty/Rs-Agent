// OAuth de servidores MCP (contra un servidor de pruebas real) y marco azul nativo (con Electron simulado).
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const crypto = require('crypto');
const Module = require('module');
const fs = require('fs');
const os = require('os');
const path = require('path');
const oauth = require('../../src/main/mcp/oauth');
const log = require('../../src/main/core/log');

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- servidor OAuth de pruebas
async function authServer(opts = {}) {
  const st = { registered: 0, tokens: [], challenge: null, redirect: null, scope: null, resource: null, tokenCalls: 0, failRefresh: false, noRegister: false, noProtected: opts.noProtected };
  const srv = http.createServer((req, res) => {
    const base = 'http://127.0.0.1:' + srv.address().port;
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      const json = (o, code = 200) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
      const u = new URL(req.url, base);
      if (u.pathname.startsWith('/.well-known/oauth-protected-resource')) return st.noProtected ? json({}, 404) : json({ resource: base + '/mcp', authorization_servers: [base], scopes_supported: ['leer', 'escribir'] });
      if (u.pathname === '/.well-known/oauth-authorization-server') return json({ authorization_endpoint: base + '/authorize', token_endpoint: base + '/token', ...(st.noRegister ? {} : { registration_endpoint: base + '/register' }) });
      if (u.pathname === '/register') { st.registered++; return json({ client_id: 'cid-' + st.registered }); }
      if (u.pathname === '/token') {
        st.tokenCalls++;
        const f = Object.fromEntries(new URLSearchParams(body));
        st.tokens.push(f);
        if (f.grant_type === 'authorization_code') {
          if (f.code !== 'codigo-ok') return json({ error: 'invalid_grant', error_description: 'código inválido' }, 400);
          const h = crypto.createHash('sha256').update(f.code_verifier).digest('base64url');
          if (h !== st.challenge) return json({ error: 'invalid_grant', error_description: 'PKCE no coincide' }, 400);
          return json({ access_token: 'acceso-1', refresh_token: 'refresco-1', expires_in: 3600 });
        }
        if (f.grant_type === 'refresh_token') {
          if (st.failRefresh) return json({ error: 'invalid_grant' }, 400);
          return setTimeout(() => json({ access_token: 'acceso-' + st.tokenCalls, expires_in: 3600 }), 40);
        }
      }
      json({}, 404);
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  return { srv, st, url: 'http://127.0.0.1:' + srv.address().port + '/mcp', close: () => srv.close() };
}

function newIo(saved = {}) {
  const mem = { saved, opened: [], writes: 0 };
  const io = { read: () => mem.saved, write: o => { mem.saved = o; mem.writes++; }, enc: s => 'E:' + Buffer.from(s).toString('base64'), dec: v => Buffer.from(String(v).slice(2), 'base64').toString(), openExternal: u => mem.opened.push(u) };
  return { io, mem };
}

// simula al navegador: abre la dirección de inicio de sesión y vuelve a la dirección de retorno
function browser(mem, st, answer) {
  return u => {
    const q = new URL(u).searchParams;
    st.challenge = q.get('code_challenge'); st.redirect = q.get('redirect_uri'); st.scope = q.get('scope'); st.resource = q.get('resource');
    assert.strictEqual(q.get('response_type'), 'code');
    assert.strictEqual(q.get('code_challenge_method'), 'S256');
    const back = new URL(st.redirect);
    for (const [k, v] of Object.entries(answer(q))) back.searchParams.set(k, v);
    setTimeout(() => fetch(back).catch(() => {}), 30);
    mem.opened.push(u);
  };
}

test('oauth: inicio de sesión completo con PKCE y tokens guardados cifrados', async () => {
  const A = await authServer();
  const { io, mem } = newIo();
  try {
    oauth.init(io);
    io.openExternal = browser(mem, A.st, q => ({ code: 'codigo-ok', state: q.get('state') }));
    assert.strictEqual(oauth.has('srv1'), false);
    await oauth.login({ id: 'srv1', url: A.url });
    assert.strictEqual(oauth.has('srv1'), true);
    assert.strictEqual(oauth.bearer('srv1'), 'acceso-1');
    assert.strictEqual(A.st.registered, 1);
    assert.strictEqual(A.st.scope, 'leer escribir');
    assert.strictEqual(A.st.resource, A.url);
    assert.ok(/^http:\/\/127\.0\.0\.1:\d+\/callback$/.test(A.st.redirect), 'el retorno es solo local');
    const tk = A.st.tokens[0];
    assert.deepStrictEqual([tk.grant_type, tk.client_id, tk.resource], ['authorization_code', 'cid-1', A.url]);
    assert.ok(mem.saved.srv1.startsWith('E:'), 'se guarda cifrado');
    assert.ok(!JSON.stringify(mem.saved).includes('acceso-1'));
    // reiniciar la app: los tokens se recuperan
    oauth.init(newIo(mem.saved).io);
    assert.strictEqual(oauth.bearer('srv1'), 'acceso-1');
    oauth.clear('srv1');
    assert.strictEqual(oauth.has('srv1'), false);
    oauth.clear('no-existe');
  } finally { A.close(); }
});

test('oauth: rechazos del usuario, estado falso, código inválido y servidores sin registro', async () => {
  const A = await authServer();
  const { io, mem } = newIo();
  try {
    oauth.init(io);
    io.openExternal = browser(mem, A.st, () => ({ error: 'access_denied', error_description: 'No quiero' }));
    await assert.rejects(() => oauth.login({ id: 's', url: A.url }), /Acceso denegado: No quiero/);
    io.openExternal = browser(mem, A.st, () => ({ code: 'codigo-ok', state: 'falso' }));
    await assert.rejects(() => oauth.login({ id: 's', url: A.url }), /Respuesta de inicio de sesión inválida/);
    io.openExternal = browser(mem, A.st, q => ({ code: 'malo', state: q.get('state') }));
    await assert.rejects(() => oauth.login({ id: 's', url: A.url }), /código inválido/);
    assert.strictEqual(oauth.has('s'), false);
    A.st.noRegister = true;
    await assert.rejects(() => oauth.login({ id: 's', url: A.url }), /no permite registro automático/);
  } finally { A.close(); }
  await assert.rejects(() => oauth.login({ id: 'x', url: 'http://127.0.0.1:1/mcp' }), /No se pudo descubrir/);
});

test('oauth: descubrimiento con cabecera WWW-Authenticate y sin recurso protegido', async () => {
  const A = await authServer({ noProtected: true });
  const { io, mem } = newIo();
  try {
    oauth.init(io);
    io.openExternal = browser(mem, A.st, q => ({ code: 'codigo-ok', state: q.get('state') }));
    await oauth.login({ id: 'w', url: A.url }, `Bearer resource_metadata="http://127.0.0.1:1/nada", scope="solo-lectura"`);
    assert.strictEqual(A.st.scope, 'solo-lectura', 'usa el scope de la cabecera');
    assert.strictEqual(A.st.resource, A.url, 'sin metadatos el recurso es la URL del servidor');
  } finally { A.close(); }
});

test('oauth: renovación de tokens (una sola petición a la vez) y fallo de renovación', async () => {
  const A = await authServer();
  const { io, mem } = newIo();
  try {
    oauth.init(io);
    io.openExternal = browser(mem, A.st, q => ({ code: 'codigo-ok', state: q.get('state') }));
    await oauth.login({ id: 'r', url: A.url });
    const calls0 = A.st.tokenCalls;
    await oauth.fresh('r');
    assert.strictEqual(A.st.tokenCalls, calls0, 'un token vigente no se renueva');
    assert.strictEqual(await oauth.refresh('nada'), false);

    // caducado: dos renovaciones a la vez comparten la misma petición
    const saved = JSON.parse(io.dec(mem.saved.r)); saved.expires = Date.now() - 1000;
    oauth.init(newIo({ r: io.enc(JSON.stringify(saved)) }).io);
    const both = await Promise.all([oauth.refresh('r'), oauth.refresh('r')]);
    assert.deepStrictEqual(both, [true, true]);
    assert.strictEqual(A.st.tokenCalls - calls0, 1);
    assert.match(oauth.bearer('r'), /^acceso-\d+$/);
    assert.strictEqual(A.st.tokens.at(-1).grant_type, 'refresh_token');
    assert.strictEqual(A.st.tokens.at(-1).refresh_token, 'refresco-1', 'conserva el refresh token si no llega uno nuevo');

    saved.expires = Date.now() - 1000;
    oauth.init(newIo({ r: io.enc(JSON.stringify(saved)) }).io);
    A.st.failRefresh = true;
    await oauth.fresh('r');
    assert.strictEqual(await oauth.refresh('r'), false, 'si el servidor rechaza la renovación devuelve false');
  } finally { A.close(); }
});

test('oauth: tokens dañados se ignoran y se anotan en el registro', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'oa-'));
  try {
    log.init(d);
    const { io } = newIo({ bueno: 'E:' + Buffer.from(JSON.stringify({ access: 'x' })).toString('base64'), roto: 'E:!!!no-json' });
    oauth.init(io);
    assert.strictEqual(oauth.has('bueno'), true);
    assert.strictEqual(oauth.has('roto'), false);
    assert.match(fs.readFileSync(path.join(d, 'app.log'), 'utf8'), /WARN \[oauth token roto\]/);
    io.read = () => { throw Object.assign(new Error('permiso denegado'), { code: 'EACCES' }); };
    oauth.init(io);
    assert.match(fs.readFileSync(path.join(d, 'app.log'), 'utf8'), /oauth lectura\] Error: permiso denegado/);
    io.read = () => { throw Object.assign(new Error('no existe'), { code: 'ENOENT' }); };
    oauth.init(io);
    assert.ok(!/no existe/.test(fs.readFileSync(path.join(d, 'app.log'), 'utf8')), 'un archivo que no existe no es un error');
  } finally { log.init(null); fs.rmSync(d, { recursive: true, force: true }); }
});

// ---------- marco azul nativo con Electron simulado
function fakeElectron({ ready = true } = {}) {
  const wins = [];
  class BrowserWindow {
    constructor(o) { this.o = o; this.visible = false; this.destroyed = false; this.bounds = null; this.url = null; this.ignore = null; this.top = null; wins.push(this); }
    setIgnoreMouseEvents(v) { this.ignore = v; }
    setAlwaysOnTop(v, lvl) { this.top = [v, lvl]; }
    loadURL(u) { this.url = u; }
    isDestroyed() { return this.destroyed; }
    isVisible() { return this.visible; }
    setBounds(b) { this.bounds = b; }
    showInactive() { this.visible = true; }
    hide() { this.visible = false; }
    destroy() { this.destroyed = true; this.visible = false; }
  }
  return { wins, mod: { BrowserWindow, app: { isReady: () => ready }, screen: { screenToDipRect: (_w, r) => ({ ...r, x: r.x / 2, y: r.y / 2, width: r.width / 2, height: r.height / 2 }) } } };
}

async function withElectron(fake, fn) {
  const load = Module._load;
  Module._load = function (req, ...a) { return req === 'electron' ? fake.mod : load.call(this, req, ...a); };
  const overlayPath = require.resolve('../../src/main/betatester/overlay');
  delete require.cache[overlayPath];
  const overlay = require(overlayPath);
  try { await fn(overlay); } finally { overlay.destroy(); Module._load = load; delete require.cache[overlayPath]; }
}

test('overlay: crea una ventana transparente que sigue a la app y se oculta al capturar', async () => {
  const f = fakeElectron();
  await withElectron(f, async overlay => {
    let rect = { x: 100, y: 200, w: 800, h: 600 };
    assert.strictEqual(overlay.show('a', async () => rect), true);
    await sleep(40);
    const w = f.wins[0];
    assert.strictEqual(w.o.transparent, true);
    assert.strictEqual(w.o.frame, false);
    assert.strictEqual(w.o.focusable, false);
    assert.strictEqual(w.o.alwaysOnTop, true);
    assert.strictEqual(w.ignore, true, 'no recibe clics');
    assert.deepStrictEqual(w.top, [true, 'screen-saver']);
    assert.match(decodeURIComponent(w.url), /Rs Studios AI/);
    assert.deepStrictEqual(w.bounds, { x: 50, y: 100, width: 400, height: 300 }, 'convierte a píxeles de pantalla del sistema');
    assert.strictEqual(w.visible, true);

    await overlay.suspend();
    assert.strictEqual(w.visible, false);
    overlay.resume();
    await sleep(40);
    assert.strictEqual(w.visible, true);

    rect = null; // la ventana de la app ya no existe
    await sleep(450);
    assert.strictEqual(w.visible, false);
    rect = { x: 0, y: 0, w: 200, h: 100 };
    await sleep(450);
    assert.strictEqual(w.visible, true);
    assert.deepStrictEqual(w.bounds, { x: 0, y: 0, width: 100, height: 50 });

    overlay.show('a', async () => rect); // se reemplaza, no se duplica
    assert.strictEqual(f.wins[0].destroyed, true);
    assert.strictEqual(f.wins.length, 2);
    overlay.hide('a');
    assert.strictEqual(f.wins[1].destroyed, true);
    overlay.hide('a');
  });
});

test('overlay: sin Electron listo no hace nada, y un error al seguir la ventana no rompe', async () => {
  await withElectron(fakeElectron({ ready: false }), async overlay => {
    assert.strictEqual(overlay.show('x', async () => null), false);
    await overlay.suspend();
    overlay.resume();
  });
  const f = fakeElectron();
  await withElectron(f, async overlay => {
    overlay.show('e', async () => { throw new Error('ventana cerrada'); });
    await sleep(60);
    assert.strictEqual(f.wins[0].visible, false);
    overlay.show('d', async () => ({ x: 0, y: 0, w: 10, h: 10 }));
    await sleep(40);
    f.wins[1].destroyed = true;
    await sleep(450);
  });
});
