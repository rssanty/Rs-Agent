// Registro de errores, almacenamiento, anti DNS rebinding, instancia única e idioma.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const vm = require('vm');

const log = require('../../src/main/core/log');
const storage = require('../../src/main/core/storage');
const tools = require('../../src/main/agent/tools');
const bt = require('../../src/main/betatester');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rob-'));
const rm = d => fs.rmSync(d, { recursive: true, force: true });
const src = (...p) => fs.readFileSync(path.join(__dirname, '../../src', ...p), 'utf8');

// ---- registro
test('log: escribe con fecha y nivel, y oculta claves y tokens', () => {
  const d = tmp();
  try {
    log.init(d);
    const line = log.error('prueba', new Error('falló con sk-abcdefgh12345678 y Bearer abcdefghijkl1234 y api_key=supersecreto99'));
    const txt = fs.readFileSync(path.join(d, 'app.log'), 'utf8');
    assert.match(txt, /^\d{4}-\d\d-\d\dT[\d:.]+Z ERROR \[prueba\] Error: falló/);
    assert.ok(!/sk-abcdefgh|abcdefghijkl1234|supersecreto99/.test(txt), 'sin secretos');
    assert.match(line, /\[oculto\]/);
    log.warn('w', 'aviso'); log.info('i', 'dato');
    assert.match(fs.readFileSync(path.join(d, 'app.log'), 'utf8'), /WARN \[w\] aviso[\s\S]*INFO \[i\] dato/);
    assert.strictEqual(log.file(), path.join(d, 'app.log'));
    assert.strictEqual(log.dir(), d);
  } finally { rm(d); }
});

test('log: rota al pasar de 1 MB y funciona sin carpeta', () => {
  const d = tmp();
  try {
    log.init(d);
    fs.writeFileSync(path.join(d, 'app.log'), Buffer.alloc(1024 * 1024 + 10, 'x'));
    log.error('x', 'nuevo');
    assert.ok(fs.existsSync(path.join(d, 'app.log.1')));
    assert.ok(fs.statSync(path.join(d, 'app.log')).size < 1000);
    log.init(null);
    const w = process.stderr.write; let out = '';
    process.stderr.write = s => { out += s; return true; };
    try { assert.match(log.error('sin-dir', new Error('boom')), /ERROR \[sin-dir\]/); log.warn('sin-dir', 'x'); } finally { process.stderr.write = w; }
    assert.match(out, /boom/);
    assert.strictEqual(log.file(), null);
  } finally { log.init(null); rm(d); }
});

// ---- almacenamiento
test('storage: cifrado local sin keyring, ida y vuelta, y compatibilidad con valores antiguos', () => {
  const d = tmp();
  try {
    storage.init(d);
    assert.strictEqual(storage.avail(), false);
    const a = storage.enc('sk-clave-secreta'), b = storage.enc('sk-clave-secreta');
    assert.match(a, /^v2:/);
    assert.notStrictEqual(a, b, 'IV distinto en cada cifrado');
    assert.ok(!Buffer.from(a.slice(3), 'base64').toString('latin1').includes('clave-secreta'));
    assert.strictEqual(storage.dec(a), 'sk-clave-secreta');
    const seed = path.join(d, '.seed');
    assert.strictEqual(fs.readFileSync(seed).length, 32);
    if (process.platform !== 'win32') assert.strictEqual(fs.statSync(seed).mode & 0o777, 0o600);
    const bad = Buffer.from(a.slice(3), 'base64'); bad[bad.length - 1] ^= 1;
    assert.throws(() => storage.dec('v2:' + bad.toString('base64')));
    assert.strictEqual(storage.dec(Buffer.from('antigua').toString('base64')), 'antigua');
    // la misma semilla sigue valiendo después de reiniciar
    storage.init(d);
    assert.strictEqual(storage.dec(a), 'sk-clave-secreta');
  } finally { rm(d); }
});

test('storage: escritura atómica con nombres temporales únicos', () => {
  const d = tmp();
  try {
    const f = path.join(d, 'sub', 'datos.json');
    const names = new Set(Array.from({ length: 50 }, () => storage.tmpName(f)));
    assert.strictEqual(names.size, 50);
    assert.ok([...names].every(n => n.startsWith(f + '.') && n.endsWith('.tmp')));
    storage.writeJson(f, { a: 1 }, 0o600);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { a: 1 });
    storage.writeJson(f, { a: 2 });
    assert.deepStrictEqual(fs.readdirSync(path.dirname(f)), ['datos.json'], 'sin restos .tmp');
  } finally { rm(d); }
});

test('storage.readJson: guarda una copia del archivo dañado y lo registra', () => {
  const d = tmp();
  try {
    log.init(path.join(d, 'logs'));
    const f = path.join(d, 'keys.json');
    assert.deepStrictEqual(storage.readJson(f, { vacio: true }, 'keys.json'), { vacio: true });
    assert.deepStrictEqual(fs.readdirSync(d).filter(n => n.includes('corrupto')), [], 'un archivo que no existe no es un error');
    fs.writeFileSync(f, '{"a":');
    assert.deepStrictEqual(storage.readJson(f, [], 'keys.json'), []);
    const copies = fs.readdirSync(d).filter(n => n.startsWith('keys.json.corrupto-'));
    assert.strictEqual(copies.length, 1);
    assert.strictEqual(fs.readFileSync(path.join(d, copies[0]), 'utf8'), '{"a":');
    assert.match(fs.readFileSync(path.join(d, 'logs', 'app.log'), 'utf8'), /ERROR \[keys\.json\]/);
    fs.writeFileSync(f, '{"ok":1}');
    assert.deepStrictEqual(storage.readJson(f, null), { ok: 1 });
  } finally { log.init(null); rm(d); }
});

// ---- anti DNS rebinding
test('fetch_url: se conecta solo a las direcciones ya validadas (no vuelve a resolver el nombre)', async () => {
  const dns = require('dns');
  const origLookup = dns.promises.lookup, origCb = dns.lookup;
  let resolved = 0, osLookups = 0;
  dns.promises.lookup = async () => { resolved++; return [{ address: '127.0.0.1', family: 4 }]; };
  dns.lookup = (h, ...a) => { if (h === 'rebind.invalid') osLookups++; return origCb(h, ...a); };
  const srv = http.createServer((req, res) => {
    if (req.url === '/r') { res.statusCode = 302; res.setHeader('location', '/fin'); return res.end(); }
    res.setHeader('content-type', 'text/plain'); res.end('contenido ' + req.headers.host);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const d = tmp();
  try {
    const port = srv.address().port;
    const out = await tools.run('fetch_url', { url: `http://rebind.invalid:${port}/` }, d, undefined, { allowPrivate: true });
    assert.match(out, new RegExp('contenido rebind\\.invalid:' + port), 'envía el nombre original como Host');
    assert.strictEqual(osLookups, 0, 'el sistema no resolvió el nombre otra vez');
    const red = await tools.run('fetch_url', { url: `http://rebind.invalid:${port}/r` }, d, undefined, { allowPrivate: true });
    assert.match(red, /\/fin/);
    assert.ok(resolved >= 3, 'cada salto se valida de nuevo');
  } finally { dns.promises.lookup = origLookup; dns.lookup = origCb; srv.close(); rm(d); }
});

test('fetch_url: un nombre que cambia a una red privada después de validar no sale', async () => {
  const dns = require('dns');
  const orig = dns.promises.lookup;
  const answers = [[{ address: '93.184.216.34', family: 4 }], [{ address: '10.0.0.5', family: 4 }]];
  dns.promises.lookup = async () => answers.shift() || [{ address: '10.0.0.5', family: 4 }];
  const origFetch = global.fetch;
  const d = tmp();
  try {
    global.fetch = async () => new Response('', { status: 302, headers: { location: 'http://cambia.example/otro' } });
    await assert.rejects(() => tools.run('fetch_url', { url: 'http://cambia.example/' }, d), /Redirección bloqueada.*red privada/);
  } finally { dns.promises.lookup = orig; global.fetch = origFetch; rm(d); }
});

// ---- Betatester: el aviso dice a qué se conecta
test('describe test_open: dice puerto, ventana y URL (nunca "undefined")', () => {
  assert.match(bt.describe('test_open', { attach: true, port: 9222 }), /puerto 9222/);
  assert.match(bt.describe('test_open', { attach: true, port: 9222, title: 'Mi sesión' }), /puerto 9222 \(ventana "Mi sesión"\)/);
  assert.match(bt.describe('test_open', { attach: true, title: 'Bloc' }), /la ventana "Bloc"/);
  assert.match(bt.describe('test_open', { attach: true }), /\(sin título\)/);
  assert.match(bt.describe('test_open', { attach: true, port: 1 }), /podrá leer y controlar/);
  for (const a of [{ attach: true, port: 9222 }, { attach: true }, { url: 'http://x' }, {}]) assert.ok(!/undefined/.test(bt.describe('test_open', a)), JSON.stringify(a));
  assert.match(bt.describe('test_open', { url: 'http://localhost:3000', session: 'b' }), /en http:\/\/localhost:3000 \(sesión b\)/);
});

// ---- main.js y textos (comprobaciones estáticas: no se puede cargar sin Electron)
test('main.js: instancia única, registro de errores y avisos', () => {
  const m = src('main', 'main.js');
  assert.match(m, /requestSingleInstanceLock\(\)/);
  assert.match(m, /app\.on\('second-instance'/);
  assert.match(m, /w\.isMinimized\(\)\) w\.restore\(\)/);
  assert.match(m, /process\.on\('uncaughtException'/);
  assert.match(m, /process\.on\('unhandledRejection'/);
  assert.match(m, /render-process-gone/);
  assert.match(m, /log\.init\(path\.join\(userData, 'logs'\)\)/);
  assert.match(m, /initStorage\(userData\)/);
  assert.ok(!/catch\(\(\) => \{\}\);\n\s*if \(!safeStorage/.test(m), 'mcp.load ya no ignora errores');
  assert.match(m, /cifradas con una clave local/);
  const lock = m.indexOf('requestSingleInstanceLock'), win = m.indexOf('createWindow();');
  assert.ok(lock > -1 && win > lock, 'la ventana solo se crea si se obtuvo el bloqueo');
});

test('textos de autorización del Betatester: 10 minutos, no "hasta cerrar la app"', () => {
  for (const f of [['renderer', 'js', 'actions.js'], ['main', 'agent', 'runner.js']]) {
    const t = src(...f);
    assert.ok(!/(acciones del Betatester|Betatester queda autorizado) hasta cerrar/.test(t), f.join('/'));
    assert.match(t, /10 minutos/);
  }
  const readme = fs.readFileSync(path.join(__dirname, '../../README.md'), 'utf8');
  assert.match(readme, /Betatester durante 10 minutos/);
  assert.ok(!/Betatester hasta cerrar la app/.test(readme));
  assert.match(src('main', 'core', 'state.js'), /BT_TTL = 10 \* 60 \* 1000/);
});

// ---- idioma
function domEnv(lang) {
  class Text { constructor(v) { this.nodeType = 3; this.nodeValue = v; } }
  class El {
    constructor(tag, attrs = {}, kids = []) { this.nodeType = 1; this.tagName = tag.toUpperCase(); this.attrs = { ...attrs }; this.childNodes = kids; }
    hasAttribute(a) { return a in this.attrs; }
    getAttribute(a) { return this.attrs[a]; }
    setAttribute(a, v) { this.attrs[a] = v; }
  }
  const mem = lang ? { lang } : {};
  const observers = [];
  const body = new El('body', {}, []);
  const ctx = vm.createContext({
    document: { body, documentElement: { lang: '' } }, navigator: { language: 'es-CL' }, store: { get: (k, d) => (k in mem ? mem[k] : d) },
    MutationObserver: class { constructor(cb) { this.cb = cb; observers.push(this); } observe() {} takeRecords() { return []; } }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../src/renderer/js/i18n-en.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../src/renderer/js/i18n.js'), 'utf8'), ctx);
  return { ctx, body, Text, El, mem, observers, I18N: vm.runInContext('I18N', ctx), dict: vm.runInContext('I18N_EN', ctx), doc: ctx.document };
}

test('i18n: en inglés traduce textos y atributos; en español no toca nada', () => {
  const e = domEnv('en');
  const t1 = new e.Text('Guardar'), t2 = new e.Text('  Enviar mensaje  '), t3 = new e.Text('Texto sin traducción'), t4 = new e.Text('Cargando…');
  const btn = new e.El('button', { title: 'Detener', 'aria-label': 'Nuevo chat', placeholder: 'Pega tu API key', 'data-x': 'Guardar' }, [t1]);
  const script = new e.El('script', {}, [new e.Text('Guardar')]);
  e.body.childNodes.push(btn, new e.El('p', {}, [t2, t3]), script, t4);
  e.I18N.apply();
  assert.strictEqual(e.I18N.lang, 'en');
  assert.strictEqual(e.doc.documentElement.lang, 'en');
  assert.strictEqual(t1.nodeValue, 'Save');
  assert.strictEqual(t2.nodeValue, '  Send message  ', 'conserva los espacios');
  assert.strictEqual(t3.nodeValue, 'Texto sin traducción');
  assert.strictEqual(t4.nodeValue, 'Loading…');
  assert.deepStrictEqual([btn.attrs.title, btn.attrs['aria-label'], btn.attrs.placeholder, btn.attrs['data-x']], ['Stop', 'New chat', 'Paste your API key', 'Guardar']);
  assert.strictEqual(script.childNodes[0].nodeValue, 'Guardar', 'no toca scripts');
  const ta = new e.El('textarea', { placeholder: 'Enviar', title: 'Detener' }, [new e.Text('Guardar')]);
  e.body.childNodes.push(ta);
  e.I18N.apply();
  assert.deepStrictEqual([ta.attrs.placeholder, ta.attrs.title], ['Send', 'Stop'], 'traduce atributos de campos de texto');
  assert.strictEqual(ta.childNodes[0].nodeValue, 'Guardar', 'pero no lo que escribe el usuario');
  assert.strictEqual(e.I18N.t('Sesiones'), 'Sessions');
  assert.strictEqual(e.I18N.t('algo raro'), 'algo raro');

  // vuelve al español y a inglés sin perder el original
  e.mem.lang = 'es'; e.I18N.apply();
  assert.strictEqual(t1.nodeValue, 'Guardar');
  assert.strictEqual(t2.nodeValue, '  Enviar mensaje  ');
  assert.strictEqual(btn.attrs.title, 'Detener');
  assert.strictEqual(e.doc.documentElement.lang, 'es');
  e.mem.lang = 'en'; e.I18N.apply();
  assert.strictEqual(t1.nodeValue, 'Save');
});

test('i18n: idioma automático según el sistema y textos que la app cambia después', () => {
  const e = domEnv();
  e.I18N.apply();
  assert.strictEqual(e.I18N.lang, 'es');
  e.ctx.navigator.language = 'en-US';
  e.I18N.apply();
  assert.strictEqual(e.I18N.lang, 'en');
  const e2 = domEnv('en'), t = new e2.Text('Guardar');
  e2.body.childNodes.push(new e2.El('span', {}, [t]));
  e2.I18N.apply();
  assert.strictEqual(t.nodeValue, 'Save');
  t.nodeValue = 'Cancelar'; // la app pone otro texto
  e2.I18N.apply();
  assert.strictEqual(t.nodeValue, 'Cancel');
  assert.strictEqual(domEnv('fr').I18N.tr('Guardar', 'fr'), 'Guardar');
});

test('i18n: el observador traduce lo que se crea después', () => {
  const e = domEnv('en');
  e.I18N.apply();
  assert.strictEqual(e.observers.length, 1);
  const nuevo = new e.El('div', { title: 'Cerrar panel' }, [new e.Text('Eliminar')]);
  e.observers[0].cb([{ type: 'childList', addedNodes: [nuevo] }]);
  assert.strictEqual(nuevo.childNodes[0].nodeValue, 'Delete');
  assert.strictEqual(nuevo.attrs.title, 'Close panel');
  const tx = new e.Text('Claro');
  e.observers[0].cb([{ type: 'characterData', target: tx }]);
  assert.strictEqual(tx.nodeValue, 'Light');
  nuevo.attrs.title = 'Enviar';
  e.observers[0].cb([{ type: 'attributes', target: nuevo }]);
  assert.strictEqual(nuevo.attrs.title, 'Send');
  e.mem.lang = 'es'; e.I18N.apply();
  const otro = new e.Text('Claro');
  e.observers[0].cb([{ type: 'characterData', target: otro }]);
  assert.strictEqual(otro.nodeValue, 'Claro', 'en español el observador no cambia nada');
});

test('i18n: el diccionario es coherente con la interfaz', () => {
  const e = domEnv('en');
  const base = path.join(__dirname, '../../src/renderer');
  const all = [fs.readFileSync(path.join(base, 'index.html'), 'utf8'), ...fs.readdirSync(path.join(base, 'js')).filter(f => f !== 'i18n-en.js').map(f => fs.readFileSync(path.join(base, 'js', f), 'utf8'))].join('\n');
  const entries = Object.entries(e.dict);
  assert.ok(entries.length > 250, 'hay traducciones suficientes');
  const missing = [];
  for (const [k, v] of entries) {
    assert.strictEqual(k, k.trim(), 'clave sin espacios en los extremos: ' + k);
    assert.ok(typeof v === 'string' && v.trim().length > 0, 'traducción vacía: ' + k);
    assert.ok(!/[áéíóúñ¿¡]/.test(v.replace(/Español/g, '')), 'la traducción sigue en español: ' + k);
    if (!(all.includes(k) || all.includes(k.replace(/"/g, '\\"')) || all.includes(k.replace(/'/g, "\\'")))) missing.push(k);
  }
  assert.deepStrictEqual(missing, [], 'claves que ya no existen en la interfaz');
  assert.match(fs.readFileSync(path.join(base, 'index.html'), 'utf8'), /js\/i18n-en\.js[\s\S]*js\/i18n\.js[\s\S]*I18N\.apply\(\)/);
  assert.match(fs.readFileSync(path.join(base, 'js', 'settings.js'), 'utf8'), /store\.set\('lang', lg\.value\); I18N\.apply\(\)/);
});
