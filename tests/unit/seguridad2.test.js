// Permisos privados, claves antiguas, registro desde los ajustes, chats dañados, permisos y flujos de CI.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const Module = require('module');

const root = path.join(__dirname, '../..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'seg2-'));
const rm = d => fs.rmSync(d, { recursive: true, force: true });
const fresh = names => { for (const n of names) delete require.cache[require.resolve(path.join(root, 'src/main', n))]; };

function asPlatform(p, fn) {
  const d = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: p });
  try { return fn(); } finally { Object.defineProperty(process, 'platform', d); }
}
function withEnv(env, fn) {
  const old = {};
  for (const k of Object.keys(env)) { old[k] = process.env[k]; if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
  try { return fn(); } finally { for (const k of Object.keys(env)) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } }
}
// Carga módulos con 'child_process.spawnSync' y 'electron' sustituidos.
function sandbox({ spawn, electron }, mods, fn) {
  const origSpawn = cp.spawnSync, load = Module._load;
  if (spawn) cp.spawnSync = spawn;
  if (electron) Module._load = function (req, ...a) { return req === 'electron' ? electron : load.call(this, req, ...a); };
  fresh(mods);
  try { return fn(); } finally { cp.spawnSync = origSpawn; Module._load = load; fresh(mods); }
}

test('private.restrict: chmod en Linux y icacls en Windows', () => {
  const d = tmp();
  try {
    const f = path.join(d, 'secreto.json'), dir = path.join(d, 'logs');
    fs.writeFileSync(f, '{}'); fs.mkdirSync(dir);
    const calls = [];
    sandbox({ spawn: (cmd, args, o) => { calls.push([cmd, ...args]); return { status: 0 }; } }, ['core/private.js'], () => {
      const { restrict } = require('../../src/main/core/private');
      if (process.platform !== 'win32') {
        assert.strictEqual(restrict(f), true);
        assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
        assert.strictEqual(restrict(dir, true), true);
        assert.strictEqual(fs.statSync(dir).mode & 0o777, 0o700);
        assert.strictEqual(restrict(path.join(d, 'no-existe')), false);
        assert.deepStrictEqual(calls, [], 'en Linux no se llama a icacls');
      }
      withEnv({ USERNAME: 'ana', USERDOMAIN: 'PC1' }, () => asPlatform('win32', () => {
        assert.strictEqual(restrict('C:\\datos\\keys.json'), true);
        assert.deepStrictEqual(calls.at(-1), ['icacls', 'C:\\datos\\keys.json', '/inheritance:r', '/grant:r', 'PC1\\ana:(F)']);
        assert.strictEqual(restrict('C:\\datos\\logs', true), true);
        assert.strictEqual(calls.at(-1)[4], 'PC1\\ana:(OI)(CI)F');
      }));
      withEnv({ USERNAME: 'ana', USERDOMAIN: undefined }, () => asPlatform('win32', () => { restrict('x'); assert.strictEqual(calls.at(-1)[4], 'ana:(F)'); }));
      withEnv({ USERNAME: undefined }, () => asPlatform('win32', () => assert.strictEqual(restrict('x'), false, 'sin usuario no hace nada')));
    });
    sandbox({ spawn: () => ({ status: 5 }) }, ['core/private.js'], () => {
      withEnv({ USERNAME: 'ana' }, () => asPlatform('win32', () => assert.strictEqual(require('../../src/main/core/private').restrict('x'), false)));
    });
    sandbox({ spawn: () => { throw new Error('sin icacls'); } }, ['core/private.js'], () => {
      withEnv({ USERNAME: 'ana' }, () => asPlatform('win32', () => assert.strictEqual(require('../../src/main/core/private').restrict('x'), false)));
    });
  } finally { rm(d); }
});

test('storage y log aplican permisos privados a claves, semilla y carpeta del registro', () => {
  const d = tmp();
  try {
    const calls = [];
    sandbox({ spawn: (cmd, args) => { calls.push(args[0]); return { status: calls.length % 2 ? 0 : 1 }; } }, ['core/private.js', 'core/log.js', 'core/storage.js'], () => {
      withEnv({ USERNAME: 'ana', USERDOMAIN: 'PC' }, () => asPlatform('win32', () => {
        const log = require('../../src/main/core/log'), storage = require('../../src/main/core/storage');
        log.init(path.join(d, 'logs'));
        assert.strictEqual(calls[0], path.join(d, 'logs'), 'la carpeta del registro queda privada');
        storage.init(d);
        const f = path.join(d, 'keys.json');
        storage.writeJson(f, { a: 1 }, 0o600);
        assert.ok(calls.includes(f), 'keys.json queda privado');
        const n = calls.length;
        storage.writeJson(path.join(d, 'publico.json'), {});
        assert.strictEqual(calls.length, n, 'sin modo no se restringe');
        storage.enc('sk-x');
        assert.ok(calls.includes(path.join(d, '.seed')), 'la semilla queda privada');
        log.init(null);
      }));
    });
    // si icacls falla se anota en el registro (la 2.ª llamada del doble falla)
    const logDir = path.join(d, 'logs2');
    sandbox({ spawn: () => ({ status: 1 }) }, ['core/private.js', 'core/log.js', 'core/storage.js'], () => {
      withEnv({ USERNAME: 'ana' }, () => asPlatform('win32', () => {
        const log = require('../../src/main/core/log'), storage = require('../../src/main/core/storage');
        log.init(logDir); storage.init(d);
        storage.writeJson(path.join(d, 'k2.json'), {}, 0o600);
        assert.match(fs.readFileSync(path.join(logDir, 'app.log'), 'utf8'), /WARN \[permisos\] No se pudo restringir el acceso a .*k2\.json/);
        log.init(null);
      }));
    });
  } finally { rm(d); }
});

test('storage.upgrade y keys.upgradeKeys: las claves en base64 pasan al cifrado local', () => {
  const d = tmp();
  try {
    const electron = { app: { getPath: () => d } };
    sandbox({ electron }, ['core/paths.js', 'core/private.js', 'core/log.js', 'core/storage.js', 'services/keys.js'], () => {
      const storage = require('../../src/main/core/storage'), keys = require('../../src/main/services/keys');
      storage.init(d);
      const b64 = s => Buffer.from(s).toString('base64');
      assert.match(storage.upgrade(b64('sk-vieja-123')), /^v2:/);
      assert.strictEqual(storage.dec(storage.upgrade(b64('sk-vieja-123'))), 'sk-vieja-123');
      assert.strictEqual(storage.upgrade('v2:ya'), 'v2:ya');
      assert.strictEqual(storage.upgrade(Buffer.from([0, 1, 2, 255]).toString('base64')), Buffer.from([0, 1, 2, 255]).toString('base64'), 'binario: no se toca');
      assert.strictEqual(storage.upgrade(5), 5);

      fs.writeFileSync(path.join(d, 'keys.json'), JSON.stringify({ openai: { active: 'principal', items: { principal: b64('sk-abc'), trabajo: b64('sk-def') } }, anthropic: b64('sk-formato-antiguo') }));
      assert.strictEqual(keys.upgradeKeys(), 3);
      const raw = JSON.parse(fs.readFileSync(path.join(d, 'keys.json'), 'utf8'));
      assert.ok(raw.openai.items.principal.startsWith('v2:') && raw.openai.items.trabajo.startsWith('v2:'));
      assert.ok(raw.anthropic.items.principal.startsWith('v2:'), 'el formato antiguo (texto) también se mejora');
      assert.ok(!JSON.stringify(raw).includes(b64('sk-abc')));
      assert.strictEqual(keys.getKey('openai', 'principal'), 'sk-abc');
      assert.strictEqual(keys.getKey('openai', 'trabajo'), 'sk-def');
      assert.strictEqual(keys.getKey('anthropic', 'principal'), 'sk-formato-antiguo');
      assert.strictEqual(keys.upgradeKeys(), 0, 'la segunda vez no cambia nada');

      // archivo dañado: se conserva una copia y no se pierde al guardar otra clave
      fs.writeFileSync(path.join(d, 'keys.json'), '{"openai":');
      assert.deepStrictEqual(keys.readKeys(), {});
      assert.ok(fs.readdirSync(d).some(n => n.startsWith('keys.json.corrupto-')));
    });
  } finally { rm(d); }
});

test('IPC logs:open: abre la carpeta del registro o explica por qué no puede', async () => {
  const handlers = {}, opened = [];
  const d = tmp();
  try {
    const electron = { app: { getPath: () => d }, ipcMain: { handle: (c, f) => { handlers[c] = f; }, on() {} }, dialog: {}, shell: { openPath: async p => { opened.push(p); return opened.length === 3 ? 'No se puede abrir' : ''; }, openExternal() {} } };
    await sandbox({ electron }, ['core/paths.js', 'core/log.js', 'core/state.js', 'ipc/system.js'], async () => {
      const log = require('../../src/main/core/log');
      require('../../src/main/ipc/system').register();
      assert.ok(handlers['logs:open']);
      log.init(null);
      assert.strictEqual(await handlers['logs:open'](), 'El registro todavía no está activo.');
      assert.deepStrictEqual(opened, []);
      log.init(path.join(d, 'logs'));
      assert.strictEqual(await handlers['logs:open'](), '');
      assert.deepStrictEqual(opened, [path.join(d, 'logs')]);
      assert.ok(fs.existsSync(path.join(d, 'logs')));
      assert.strictEqual(await handlers['logs:open'](), '');
      assert.strictEqual(await handlers['logs:open'](), 'No se puede abrir');
      log.init(null);
    });
  } finally { rm(d); }
  const pre = fs.readFileSync(path.join(root, 'src/main/preload.js'), 'utf8');
  assert.match(pre, /openLogs: \(\) => ipcRenderer\.invoke\('logs:open'\)/);
});

test('chats:list anota los chats dañados en vez de ocultarlos', async () => {
  const handlers = {}, d = tmp();
  try {
    const electron = { app: { getPath: () => d }, ipcMain: { handle: (c, f) => { handlers[c] = f; }, on() {} } };
    await sandbox({ electron }, ['core/paths.js', 'core/log.js', 'core/state.js', 'core/private.js', 'core/storage.js', 'services/chats.js', 'services/workspace.js', 'ipc/chats.js'], async () => {
      const log = require('../../src/main/core/log');
      log.init(path.join(d, 'logs'));
      const dir = path.join(d, 'chats');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'bueno.json'), JSON.stringify({ id: 'bueno', title: 'Hola', updated: 5, tab: 'chat', history: [] }));
      fs.writeFileSync(path.join(dir, 'roto.json'), '{"id":');
      fs.writeFileSync(path.join(dir, 'otro.txt'), 'x');
      require('../../src/main/ipc/chats').register();
      const l = handlers['chats:list'](null, 'chat');
      assert.deepStrictEqual(l.map(c => c.id), ['bueno']);
      assert.match(fs.readFileSync(path.join(d, 'logs', 'app.log'), 'utf8'), /WARN \[chat dañado roto\.json\]/);
      log.init(null);
    });
  } finally { rm(d); }
});

test('perms.addCommand: un permisos.json dañado no se pierde al guardar un comando nuevo', () => {
  const d = tmp();
  try {
    fs.mkdirSync(path.join(d, '.agente'));
    const f = path.join(d, '.agente', 'permisos.json');
    fs.writeFileSync(f, '{"comandos":{"permitir":[');
    const perms = require('../../src/main/agent/perms');
    perms.addCommand(d, 'npm test');
    const copies = fs.readdirSync(path.join(d, '.agente')).filter(n => n.startsWith('permisos.json.corrupto-'));
    assert.strictEqual(copies.length, 1);
    assert.strictEqual(fs.readFileSync(path.join(d, '.agente', copies[0]), 'utf8'), '{"comandos":{"permitir":[');
    assert.ok(JSON.parse(fs.readFileSync(f, 'utf8')).comandos.permitir.includes('npm test'));
    perms.addCommand(d, 'npm run build');
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(f, 'utf8')).comandos.permitir.sort(), ['npm run build', 'npm test']);
    assert.strictEqual(fs.readdirSync(path.join(d, '.agente')).filter(n => n.includes('corrupto')).length, 1, 'un archivo bueno no genera copias');
  } finally { rm(d); }
});

test('main.js: mejora las claves antiguas cuando no hay keyring', () => {
  const m = fs.readFileSync(path.join(root, 'src/main/main.js'), 'utf8');
  assert.match(m, /if \(!safeStorage\.isEncryptionAvailable\(\)\) \{\s*try \{ const n = require\('\.\/services\/keys'\)\.upgradeKeys\(\)/);
});

// ---- CI y empaquetado
const wf = n => fs.readFileSync(path.join(root, '.github/workflows', n), 'utf8');

test('CI: el selftest nativo corre en Linux (pantalla virtual) y en Windows', () => {
  const t = wf('test.yml');
  assert.ok(!/\t/.test(t));
  assert.match(t, /xvfb-run -a npm run selftest/);
  assert.match(t, /if: runner\.os == 'Windows'\s*\n\s*run: npm run selftest/);
  assert.strictEqual((t.match(/run: npm test/g) || []).length, 1, 'npm test una sola vez');
  assert.match(t, /cache: npm/);
  assert.match(t, /concurrency:/);
  assert.match(t, /tesseract-ocr-spa/);
  assert.match(t, /windows-latest/);
});

test('CI: la publicación crea una Release con los instaladores y sumas de verificación', () => {
  const r = wf('release.yml');
  assert.ok(!/\t/.test(r));
  assert.match(r, /npm run dist -- --publish never/);
  assert.match(r, /tags: \['v\*'\]/);
  assert.match(r, /La etiqueta debe coincidir con package\.json/);
  assert.match(r, /softprops\/action-gh-release@v2/);
  assert.match(r, /permissions:\s*\n\s*contents: write/);
  assert.match(r, /sha256sum \* > SHA256SUMS\.txt/);
  assert.match(r, /needs: build/);
  assert.match(r, /if: startsWith\(github\.ref, 'refs\/tags\/v'\)/);
  assert.match(r, /WIN_CSC_LINK/);
  assert.match(r, /WIN_CSC_KEY_PASSWORD/);
  assert.match(r, /dist\/\*\.exe/);
  assert.match(r, /dist\/\*\.AppImage/);
  assert.match(r, /dist\/\*\.deb/);
});

test('paquete: dependencias del .deb y jsdom solo para desarrollo', () => {
  const p = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const dep = p.build.deb.depends;
  for (const x of ['xdotool', 'imagemagick', 'tesseract-ocr', 'tesseract-ocr-spa', 'libgtk-3-0', 'libnss3', 'xdg-utils']) assert.ok(dep.includes(x), x);
  assert.ok(p.build.deb.recommends.includes('python3-gi') && p.build.deb.recommends.includes('gir1.2-atspi-2.0'));
  assert.ok(p.devDependencies.jsdom);
  assert.ok(!p.dependencies || !p.dependencies.jsdom);
  assert.strictEqual(p.scripts.selftest, 'node src/main/betatester/selftest.js');
});
