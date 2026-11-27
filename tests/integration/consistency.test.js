const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Module = require('module');

const root = path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
};
// Todo el código del proceso principal (excepto preload y betatester) y todos los scripts del renderer.
const mainSrc = () => ['src/main/main.js', ...['core', 'ipc', 'services', 'agent', 'mcp'].flatMap(d => walk('src/main/' + d))].map(read).join('\n');
const rendererSrc = () => walk('src/renderer/js').map(read).join('\n');
const listJs = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'tests', 'dist'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listJs(p, out); else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
};

test('todos los .js tienen sintaxis válida', () => {
  for (const f of listJs(root)) {
    let src = fs.readFileSync(f, 'utf8').replace(/^#!.*/, '');
    assert.doesNotThrow(() => new vm.Script(Module.wrap(src), { filename: f }), f);
  }
});
test('package.json: campos y archivos referenciados existen', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.name && pkg.version && pkg.main);
  assert.ok(fs.existsSync(path.join(root, pkg.main)));
  assert.match(pkg.version, /^\d+\.\d+\.\d+(-[\w.]+)?$/);
  assert.strictEqual(pkg.scripts.test, 'node --test');
  for (const f of [pkg.build.win.icon, pkg.build.linux.icon, pkg.build.icon, ...pkg.build.asarUnpack]) assert.ok(fs.existsSync(path.join(root, f)), f);
  assert.ok(pkg.build.files.includes('!tests/**'));
});
test('package-lock.json coincide con package.json', () => {
  const pkg = JSON.parse(read('package.json')), lock = JSON.parse(read('package-lock.json'));
  assert.strictEqual(lock.name, pkg.name);
  assert.strictEqual(lock.version, pkg.version);
});
test('HTML: scripts, estilos e imágenes referenciados existen', () => {
  for (const f of ['src/renderer/index.html', 'src/renderer/toast/toast.html']) {
    const dir = path.dirname(path.join(root, f));
    for (const m of read(f).matchAll(/(?:src|href)="([^"#:]+)"/g)) assert.ok(fs.existsSync(path.join(dir, m[1])), f + ' → ' + m[1]);
  }
});
test('HTML: ids duplicados', () => {
  for (const f of ['src/renderer/index.html', 'src/renderer/toast/toast.html']) {
    const ids = [...read(f).matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
    assert.deepStrictEqual(ids.filter((x, i) => ids.indexOf(x) !== i), [], f);
  }
});
test('renderer: los getElementById/$ apuntan a ids existentes en index.html', () => {
  const ids = new Set([...read('src/renderer/index.html').matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
  const js = rendererSrc();
  const used = new Set([...js.matchAll(/getElementById\('([^']+)'\)/g)].map(m => m[1]));
  const missing = [...used].filter(i => !ids.has(i) && !new RegExp(`id\\s*=\\s*['"\`]${i}|id="${i}"`).test(js));
  assert.deepStrictEqual(missing, []);
});

// ---- IPC: preload ↔ main ↔ renderer
const preloadChannels = () => [...read('src/main/preload.js').matchAll(/ipcRenderer\.(invoke|send|on)\('([^']+)'/g)].map(m => ({ kind: m[1], ch: m[2] }));
const mainChannels = () => new Set([...mainSrc().matchAll(/ipcMain\.(?:handle|on)\('([^']+)'/g)].map(m => m[1]));

test('IPC: cada invoke/send de preload tiene handler en main', () => {
  const main = mainChannels();
  const missing = preloadChannels().filter(c => c.kind !== 'on').map(c => c.ch).filter(c => !main.has(c));
  assert.deepStrictEqual(missing, []);
});
test('IPC: cada canal que escucha preload (on) se emite desde main', () => {
  const src = mainSrc();
  const missing = preloadChannels().filter(c => c.kind === 'on').map(c => c.ch).filter(c => !src.includes(`'${c}'`));
  assert.deepStrictEqual(missing, []);
});
test('IPC: sin handlers duplicados en main', () => {
  const all = [...mainSrc().matchAll(/ipcMain\.handle\('([^']+)'/g)].map(m => m[1]);
  assert.deepStrictEqual(all.filter((x, i) => all.indexOf(x) !== i), []);
});
test('IPC: todo handle de main está expuesto en preload (o es del toast)', () => {
  const exposed = new Set(preloadChannels().map(c => c.ch)), toast = read('src/renderer/toast/toast-preload.js');
  const orphans = [...mainSrc().matchAll(/ipcMain\.handle\('([^']+)'/g)].map(m => m[1]).filter(c => !exposed.has(c) && !toast.includes(`'${c}'`));
  assert.deepStrictEqual(orphans, []);
});
test('renderer solo usa métodos de window.api que existen en preload', () => {
  const exposed = new Set(); const calls = [];
  const fake = { contextBridge: { exposeInMainWorld: (n, o) => { for (const k of Object.keys(o)) exposed.add(k); } }, ipcRenderer: { send() {}, invoke() {}, on() {} } };
  const orig = Module._load;
  Module._load = function (req, ...a) { return req === 'electron' ? fake : orig.call(this, req, ...a); };
  try { delete require.cache[require.resolve('../../src/main/preload.js')]; require('../../src/main/preload.js'); } finally { Module._load = orig; }
  assert.ok(exposed.size > 20);
  for (const m of rendererSrc().matchAll(/(?<![\w./])api\.([a-zA-Z]+)\b(?!\.)/g)) calls.push(m[1]);
  assert.deepStrictEqual([...new Set(calls)].filter(c => !exposed.has(c)), []);
});
test('preload: cada función expuesta llama a su canal con los argumentos', async () => {
  const sent = []; let api;
  const fake = {
    contextBridge: { exposeInMainWorld: (n, o) => { api = o; } },
    ipcRenderer: { send: (...a) => sent.push(['send', ...a]), invoke: (...a) => { sent.push(['invoke', ...a]); return Promise.resolve(1); }, on: (...a) => sent.push(['on', a[0]]) }
  };
  const orig = Module._load;
  Module._load = function (req, ...a) { return req === 'electron' ? fake : orig.call(this, req, ...a); };
  try { delete require.cache[require.resolve('../../src/main/preload.js')]; require('../../src/main/preload.js'); } finally { Module._load = orig; }
  api.setTheme('dark');
  await api.renameChat('c1', 'T');
  assert.deepStrictEqual(sent[0], ['send', 'theme:set', 'dark']);
  assert.deepStrictEqual(sent[1], ['invoke', 'chats:rename', 'c1', 'T']);
  assert.strictEqual(api.platform, process.platform);
  const got = [];
  api.onModels(d => got.push(d));
  assert.deepStrictEqual(sent.at(-1), ['on', 'models:progress']);
  for (const [k, v] of Object.entries(api)) assert.ok(['function', 'string'].includes(typeof v), k);
});
test('proveedores: cada ctx de PROVIDERS es un nombre de archivo .md', () => {
  const { PROVIDERS } = require('../../src/main/agent/providers');
  for (const p of Object.values(PROVIDERS)) assert.match(p.ctx, /^[A-Z]+\.md$/);
});
test('doc: README y betatester.md existen y no están vacíos', () => {
  for (const f of ['README.md', 'docs/betatester.md', 'LICENSE', 'NOTICE']) assert.ok(read(f).trim().length > 20, f);
});
test('.gitignore ignora node_modules y dist', () => {
  const g = read('.gitignore');
  assert.match(g, /node_modules/);
  assert.match(g, /dist/);
});

// ---- Renderer: recursos y navegación
test('renderer: las imágenes referenciadas desde CSS y JS existen y están en assets/', () => {
  const base = path.join(root, 'src/renderer');
  for (const m of read('src/renderer/styles/app.css').matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) {
    if (/^(data:|https?:|#)/.test(m[1])) continue;
    // Las fuentes (src/renderer/fonts) son opcionales: si faltan se usa la del sistema.
    if (/\.woff2?$/.test(m[1])) { assert.match(m[1], /^\.\.\/fonts\//, 'fuente fuera de fonts/: ' + m[1]); continue; }
    assert.ok(fs.existsSync(path.join(base, 'styles', m[1])), 'CSS → ' + m[1]);
  }
  const js = rendererSrc();
  for (const m of js.matchAll(/['"]((?:\.\.\/)?assets\/[\w./-]+\.(?:png|svg|jpe?g|webp|ico))['"]/g)) assert.ok(fs.existsSync(path.join(base, m[1])), 'JS → ' + m[1]);
  for (const m of js.matchAll(/['"]([\w./-]+\.(?:png|jpe?g|webp|ico))['"]/g)) assert.match(m[1], /^(\.\.\/)?assets\//, 'imagen fuera de assets: ' + m[1]);
});
test('menú lateral: se cierra al navegar aunque el botón se redibuje', () => {
  const nav = read('src/renderer/js/navigation.js');
  assert.match(nav, /function navBtn[^]*?setDrawer\(false\); go\(v\)/);
  assert.match(nav, /navCfg button'\)\) setDrawer\(false\); \}, true\);/);
});
test('configuración: tiene flecha para volver al chat, proyecto o inicio', () => {
  assert.match(read('src/renderer/js/navigation.js'), /if \(v === 'config' && view !== 'config'\) backView = view/);
  assert.match(read('src/renderer/js/settings.js'), /pane\.prepend\(back\)/);
});

// ---- Estilos de la app
test('estilos: cada estilo de STYLES tiene paleta clara y oscura completa en el CSS', () => {
  const core = read('src/renderer/js/core.js'), css = read('src/renderer/styles/app.css');
  const ids = [...core.slice(core.indexOf('const STYLES')).split('];')[0].matchAll(/id: '([a-z]+)'/g)].map(m => m[1]);
  assert.ok(ids.length >= 4 && ids.includes('ambar'), 'faltan estilos: ' + ids);
  const need = ['bg', 'side', 'card', 'line', 'gbd', 'tx', 'dim', 'acc', 'amber', 'onamber'];
  for (const id of ids) {
    assert.ok(css.includes(`[data-style=${id}]{--rs:`), `${id}: falta --rs y --ui`);
    for (const sel of [`[data-style=${id}][data-theme=dark]{`, `[data-style=${id}]:not([data-theme=dark]){`]) {
      const i = css.indexOf(sel);
      assert.ok(i >= 0, `${id}: falta ${sel}`);
      const blk = css.slice(i, css.indexOf('}', i));
      for (const v of need) assert.ok(blk.includes(`--${v}:`), `${id}: falta --${v} en ${sel}`);
    }
  }
});
test('estilos: los radios fijos usan la escala --rs (así los estilos cambian los bordes)', () => {
  const css = read('src/renderer/styles/app.css').split('/* ===== Estilos de la app')[0];
  for (const m of css.matchAll(/border-radius:([^;}]+)/g)) {
    const sinCalc = m[1].replace(/calc\([^)]*\)/g, '');
    assert.ok(!/\b([1-4]?\d(\.\d+)?)px\b/.test(sinCalc), 'radio sin escalar: ' + m[0]);
  }
});

// ---- Bienvenida y tutorial
test('bienvenida: está en el HTML, se carga antes de events.js y el nombre viene del equipo', () => {
  const html = read('src/renderer/index.html');
  assert.ok(html.includes('id="welcome"'));
  assert.ok(html.indexOf('js/welcome.js') > 0 && html.indexOf('js/welcome.js') < html.indexOf('js/events.js'));
  assert.match(mainSrc(), /ipcMain\.handle\('app:user', \(\) => \(\{ name: os\.hostname\(\) \}\)\)/);
});
test('tutorial: cubre las funciones principales', () => {
  const t = read('src/renderer/js/tutorial.js');
  for (const title of ['Adjuntar archivos', 'Herramientas MCP con #', 'Lo que hace el agente', 'Panel de resultados', 'Volver', 'Estilo de la app', 'Servidores MCP']) assert.ok(t.includes(`title: '${title}'`), 'falta el paso: ' + title);
  assert.ok(t.includes('Siete secciones'));
});
