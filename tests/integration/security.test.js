// Regresión de la auditoría de seguridad (AUDITORIA-SEGURIDAD.md)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const p = require('../../src/main/agent/perms');
const tools = require('../../src/main/agent/tools');
const { tmp, rm } = require('../helpers');

const R = (rutas = {}, comandos = {}) => ({ comandos: { permitir: [], preguntar: [], bloquear: [], ...comandos }, rutas: { permitir: [], preguntar: [], bloquear: [], ...rutas } });
const root = path.resolve('/tmp/proj');

test('H-01: opciones que escriben ya no se consideran de solo lectura', () => {
  for (const c of ['git diff --no-index --output=x a b', 'git log --output=x', 'sort --output=x f', 'sort --output x f', 'find . -fls x', 'find . -fprintf x %p', 'git -c core.pager=x log', 'git diff --ext-diff', 'sort -ox f'])
    assert.strictEqual(p.classify(c).safe, false, c);
  for (const c of ['git diff', 'git log -n 3', 'sort f', 'find . -name x'])
    assert.strictEqual(p.classify(c).safe, true, c);
});
test('H-04: los globs de rutas.bloquear se aplican a run_command', () => {
  const r = R({ bloquear: ['secrets/**', '*.pem', '.env'] });
  for (const c of ['cat secrets/api.key', 'cat ./secrets/api.key', 'type secrets\\api.key', 'cat "keys/server.pem"', 'cat sub/.env', 'cat ' + path.join(root, 'secrets', 'x')])
    assert.strictEqual(p.evaluate(r, 'run_command', { command: c }, root), 'ask', c);
  assert.strictEqual(p.evaluate(r, 'run_command', { command: 'cat src/index.js' }, root), 'default');
});
test('H-05: el bloqueo de rutas no distingue mayúsculas', () => {
  const r = R({ bloquear: ['secrets/**', '*.pem'] });
  for (const f of ['secrets/api.key', 'Secrets/api.key', 'SECRETS/API.KEY', 'K.PEM'])
    assert.strictEqual(p.evaluate(r, 'read_file', { path: f }, root), 'block', f);
  assert.strictEqual(p.evaluate(r, 'run_command', { command: 'cat SECRETS/x' }, root), 'ask');
});
test('H-10: un único motor de glob coherente', () => {
  assert.strictEqual(p.isBlocked(R({ bloquear: ['**/secrets/**'] }), 'secrets/api.key'), true);
  assert.strictEqual(p.isBlocked(R({ bloquear: ['**/secrets/**'] }), 'a/b/secrets/api.key'), true);
  assert.strictEqual(p.isBlocked(R({ bloquear: ['.env'] }), 'api/.env'), true);
  assert.strictEqual(p.isBlocked(R({ bloquear: ['.env'] }), '.env.example'), false);
  assert.strictEqual(p.isBlocked(R({ bloquear: ['src/*.key'] }), 'src/a/b.key'), false);
  assert.strictEqual(p.isBlocked(R({ bloquear: ['*.pem'] }), 'deep/er/k.pem'), true);
});
test('H-10: sin permisos.json se aplica la plantilla (.env bloqueado)', () => {
  const d = tmp();
  try { assert.strictEqual(p.isBlocked(p.load(d).rules, '.env'), true); } finally { rm(d); }
});
test('H-11: comandos bloqueados se comparan por palabras completas', () => {
  const r = R({}, { bloquear: ['npm run build', 'curl http://banido'] });
  assert.strictEqual(p.evaluate(r, 'run_command', { command: 'npm run build' }, root), 'block');
  assert.strictEqual(p.evaluate(r, 'run_command', { command: 'npm run build --silent' }, root), 'block');
  assert.strictEqual(p.evaluate(r, 'run_command', { command: 'NPM  run   build' }, root), 'block');
  assert.strictEqual(p.evaluate(r, 'run_command', { command: 'echo x && npm run build' }, root), 'block');
  assert.strictEqual(p.evaluate(r, 'run_command', { command: 'npm run build:prod' }, root), 'block'); // R-03: sufijos de ruta/URL/script
  assert.strictEqual(p.evaluate(r, 'run_command', { command: 'curl http://banido/x' }, root), 'block');
  assert.strictEqual(p.evaluate(R({}, { bloquear: ['ls'] }), 'run_command', { command: 'lsof' }, root), 'default');
  assert.strictEqual(p.evaluate(R({}, { bloquear: ['del datos.txt'] }), 'run_command', { command: 'del datos.txt.bak' }, root), 'block');
  assert.strictEqual(p.evaluate(r, 'run_command', { command: 'npm run' }, root), 'default');
});
test('H-14: .agente pide permiso incluso para leer', () => {
  assert.strictEqual(p.evaluate(R(), 'read_file', { path: '.agente/registro.log' }, root), 'ask');
  assert.strictEqual(p.evaluate(R(), 'list_dir', { path: '.AGENTE' }, root), 'ask');
});
test('B-03: path que no es texto no rompe evaluate', () => {
  assert.doesNotThrow(() => p.evaluate(R(), 'read_file', { path: 123 }, root));
  assert.doesNotThrow(() => p.evaluate(R(), 'read_file', { path: {} }, root));
});

test('H-03: isPrivateUrl detecta loopback, redes privadas y variantes', () => {
  for (const u of ['http://127.0.0.1/', 'http://localhost:3000', 'http://sub.localhost/', 'http://10.0.0.5/', 'http://172.16.0.1/', 'http://172.31.255.1/', 'http://192.168.1.1/', 'http://169.254.169.254/', 'http://[::1]/', 'http://[fd00::1]/', 'http://[::ffff:127.0.0.1]/', 'http://0.0.0.0/', 'http://2130706433/', 'http://0x7f000001/', 'http://metadata.google.internal/', 'http://100.64.0.1/', 'http://intranet.local/'])
    assert.strictEqual(tools.isPrivateUrl(u), true, u);
  for (const u of ['https://example.com/', 'http://8.8.8.8/', 'http://172.32.0.1/', 'https://docs.anthropic.com/x'])
    assert.strictEqual(tools.isPrivateUrl(u), false, u);
  assert.strictEqual(tools.isPrivateUrl('no es url'), false);
});
test('H-03: fetch_url rechaza destinos privados por defecto', async () => {
  const d = tmp();
  try {
    for (const u of ['http://127.0.0.1:1/', 'http://localhost/', 'http://192.168.0.1/', 'http://[::1]/', 'http://169.254.169.254/latest'])
      await assert.rejects(tools.run('fetch_url', { url: u }, d), /bloqueada/, u);
  } finally { rm(d); }
});
test('H-02: redirección hacia destino interno se bloquea en cada salto', async () => {
  const orig = global.fetch, seen = [];
  global.fetch = async u => {
    seen.push(String(u));
    return new Response('', { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' } });
  };
  const d = tmp();
  try {
    await assert.rejects(tools.run('fetch_url', { url: 'https://example.com/x' }, d), /Redirección bloqueada/);
    assert.strictEqual(seen.length, 1);
  } finally { global.fetch = orig; rm(d); }
});
test('H-02: redirección a localhost y a esquema no http también se bloquea', async () => {
  const orig = global.fetch, d = tmp();
  try {
    for (const loc of ['http://localhost:8080/admin', 'http://10.1.1.1/', 'file:///etc/passwd', 'http://[::1]/']) {
      global.fetch = async () => new Response('', { status: 301, headers: { location: loc } });
      await assert.rejects(tools.run('fetch_url', { url: 'https://example.com/' }, d), /Redirección bloqueada/, loc);
    }
  } finally { global.fetch = orig; rm(d); }
});
test('H-02: redirecciones legítimas (relativas y a sitios públicos) funcionan; bucle infinito se corta', async () => {
  const orig = global.fetch, d = tmp(); let n = 0;
  try {
    global.fetch = async u => (String(u).endsWith('/a') ? new Response('', { status: 302, headers: { location: '/b' } }) : new Response('hola final', { status: 200, headers: { 'content-type': 'text/plain' } }));
    const r = await tools.run('fetch_url', { url: 'https://example.com/a' }, d);
    assert.match(r, /example\.com\/b/); assert.match(r, /hola final/);
    global.fetch = async () => { n++; return new Response('', { status: 302, headers: { location: '/loop' } }); };
    await assert.rejects(tools.run('fetch_url', { url: 'https://example.com/' }, d), /Demasiadas redirecciones/);
    assert.ok(n <= 7);
  } finally { global.fetch = orig; rm(d); }
});
test('H-03: allowPrivate permite localhost solo cuando se concede, pero la metadata cloud sigue bloqueada', async () => {
  const d = tmp();
  try {
    await assert.rejects(tools.run('fetch_url', { url: 'http://169.254.169.254/' }, d, undefined, { allowPrivate: true }), /bloqueada/);
    await assert.rejects(tools.run('fetch_url', { url: 'http://metadata.google.internal/' }, d, undefined, { allowPrivate: true }), /bloqueada/);
  } finally { rm(d); }
});

test('H-13: read_file y list_dir respetan skip (rutas bloqueadas)', async () => {
  const d = tmp();
  try {
    fs.mkdirSync(path.join(d, 'secrets')); fs.writeFileSync(path.join(d, 'secrets/k'), 'TOP');
    fs.writeFileSync(path.join(d, 'ok.txt'), 'ok');
    const opts = { skip: rel => /^secrets(\/|$)/.test(rel) };
    await assert.rejects(tools.run('read_file', { path: 'secrets/k' }, d, undefined, opts), /bloqueada/);
    await assert.rejects(tools.run('list_dir', { path: 'secrets' }, d, undefined, opts), /bloqueada/);
    assert.strictEqual(await tools.run('read_file', { path: 'ok.txt' }, d, undefined, opts), 'ok');
    assert.strictEqual(await tools.run('read_file', { path: 'secrets/k' }, d, undefined, {}), 'TOP');
  } finally { rm(d); }
});
test('B-01: rutas legítimas que empiezan por ".." ya no se rechazan', () => {
  const d = tmp();
  try {
    assert.strictEqual(tools.safe(d, '..config/x'), path.join(d, '..config/x'));
    assert.throws(() => tools.safe(d, '../x'), /fuera/);
    assert.throws(() => tools.safe(d, '..'), /fuera/);
  } finally { rm(d); }
});
test('B-07: el script temporal de comandos largos no deja residuos en %TEMP%', { skip: process.platform === 'win32' }, async () => {
  const os = require('os'); const d = tmp();
  const before = fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('rsagent-') && !n.startsWith('rsagent-test-')).length;
  try {
    const r = await tools.run('run_command', { command: 'echo largo\n# ' + 'x'.repeat(7000) }, d);
    assert.match(r, /largo/);
    assert.strictEqual(fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('rsagent-') && !n.startsWith('rsagent-test-')).length, before);
  } finally { rm(d); }
});

// ---- main.js: comprobaciones estáticas (no se puede cargar sin Electron)
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []));
const mainRoot = path.join(__dirname, '../../src/main');
const main = ['main.js', ...['core', 'ipc', 'services', 'agent', 'mcp'].flatMap(d => walk(path.join(mainRoot, d)).map(f => path.relative(mainRoot, f)))].map(f => fs.readFileSync(path.join(mainRoot, f), 'utf8')).join('\n');
test('H-12: key:set/use/del validan proveedor y nombre', () => {
  assert.match(main, /validProvider\(provider\)[^]*?ipcMain\.handle\('key:use'/);
  for (const ch of ['key:set', 'key:use', 'key:del']) {
    const i = main.indexOf(`ipcMain.handle('${ch}'`);
    assert.match(main.slice(i, i + 300), /validProvider\(provider\)/, ch);
  }
});
test('H-03: urlMentioned compara la URL completa, no solo el host', () => {
  const i = main.indexOf('function urlMentioned');
  const body = main.slice(i, main.indexOf('function previewFor'));
  assert.ok(!/\.host/.test(body));
  assert.match(main, /tools\.isPrivateUrl\(c\.args\.url\) \|\| !urlMentioned/);
});
test('H-09: ws:set rechaza raíces demasiado amplias', () => {
  assert.match(main, /ipcMain\.handle\('ws:set'[^]{0,120}validWorkspace\(p\)/);
  assert.match(main, /function validWorkspace[^]{0,200}isDirectory\(\) \|\| tooBroad/);
  assert.match(main, /ws:pick[^]{0,300}validWorkspace\(r\.filePaths\[0\]\)/);
  assert.match(main, /workspace = validWorkspace\(d\.workspace\)/);
});
test('H-06: win.js usa carpeta privada aleatoria, no una ruta fija en %TEMP%', () => {
  const w = fs.readFileSync(path.join(__dirname, '../../src/main/betatester/win.js'), 'utf8');
  assert.ok(!/\$env:TEMP/.test(w));
  assert.match(w, /RSAGENT_DIR/);
  assert.match(w, /mkdtempSync/);
});

test('R-01: un nombre que resuelve a metadata cloud se bloquea aunque allowPrivate esté activo', async () => {
  const dns = require('dns'), orig = dns.promises.lookup, d = tmp();
  dns.promises.lookup = async () => [{ address: '169.254.169.254', family: 4 }];
  try {
    await assert.rejects(tools.run('fetch_url', { url: 'http://evil.example/x' }, d, undefined, { allowPrivate: true }), /metadata/);
    await assert.rejects(tools.run('fetch_url', { url: 'http://evil.example/x' }, d), /metadata/);
  } finally { dns.promises.lookup = orig; rm(d); }
});
test('R-01: nombre que resuelve a red privada: bloqueado sin allowPrivate', async () => {
  const dns = require('dns'), orig = dns.promises.lookup, d = tmp();
  dns.promises.lookup = async () => [{ address: '10.0.0.8', family: 4 }];
  try { await assert.rejects(tools.run('fetch_url', { url: 'http://intra.example/' }, d), /red privada/); } finally { dns.promises.lookup = orig; rm(d); }
});
test('R-02: la plantilla bloquea secretos habituales a cualquier profundidad', () => {
  const d = tmp();
  try {
    const rules = p.load(d).rules;
    for (const f of ['.env', 'a/.env.local', '.env.production', 'k/server.pem', 'x/y.key', 'id_rsa', '.ssh/id_ed25519', 'home/.aws/credentials', '.npmrc', 'sub/.pypirc', 'secrets/a'])
      assert.strictEqual(p.isBlocked(rules, f), true, f);
    for (const f of ['src/index.js', 'README.md', '.env-example-doc.txt'.replace('.env-', 'envs-')])
      assert.strictEqual(p.isBlocked(rules, f), false, f);
  } finally { rm(d); }
});
test('R-07: get-* solo es lectura si es un cmdlet conocido', () => {
  assert.strictEqual(p.classify('Get-ChildItem').safe, true);
  assert.strictEqual(p.classify('Get-Content a.txt').safe, true);
  assert.strictEqual(p.classify('get-evil.exe').safe, false);
  assert.strictEqual(p.classify('Get-Whatever').safe, false);
});
test('R-08: date -s ya no es solo lectura', () => {
  for (const c of ['date -s "2020-01-01"', 'date --set=2020-01-01', 'date -s x']) assert.strictEqual(p.classify(c).safe, false, c);
  for (const c of ['date', 'date +%Y', 'date -u', 'date --utc']) assert.strictEqual(p.classify(c).safe, true, c);
});
test('R-03/R-09: URL con ruta bloqueada dentro de un comando pide permiso', () => {
  const r = R({ bloquear: ['secrets/**'] });
  assert.strictEqual(p.evaluate(r, 'run_command', { command: 'curl http://x/secrets/api.key' }, root), 'ask');
});
test('H-08: la autorización del Betatester caduca y se revoca al parar', () => {
  assert.match(main, /BT_TTL = 10 \* 60 \* 1000/);
  assert.match(main, /btOk\(\) \{ return this\.btAllow && Date\.now\(\) < this\.btUntil/);
  assert.match(main, /ipcMain\.on\('agent:stop', \(\) => \{ state\.btAllow = false;/);
  assert.ok(!/if \(ok && bt\.isTool\(c\.name\)\) (state\.)?btAllow = true/.test(main));
});
test('H-07: test_open siempre pide permiso, aunque el Betatester esté autorizado', () => {
  assert.match(main, /\(!state\.btOk\(\) \|\| c\.name === 'test_open'\)/);
});
