'use strict';
const test = require('node:test');
const assert = require('node:assert');
const deps = require('../../src/main/services/deps');

const all = () => true;
const env = { DISPLAY: ':0' };
const FEDORA = 'NAME="Fedora Linux"\nID=fedora\n';
const UBUNTU = 'ID=ubuntu\nID_LIKE=debian\n';

test('deps: detecta el gestor de paquetes según /etc/os-release', () => {
  assert.strictEqual(deps.detectManager(FEDORA), 'dnf');
  assert.strictEqual(deps.detectManager(UBUNTU), 'apt');
  assert.strictEqual(deps.detectManager('ID=linuxmint\nID_LIKE="ubuntu debian"\n'), 'apt');
  assert.strictEqual(deps.detectManager('ID=manjaro\nID_LIKE=arch\n'), 'pacman');
  assert.strictEqual(deps.detectManager('ID=opensuse-leap\nID_LIKE="suse opensuse"\n'), 'zypper');
  assert.strictEqual(deps.detectManager('ID=rocky\nID_LIKE="rhel centos fedora"\n'), 'dnf');
  assert.strictEqual(deps.detectManager('ID=algo-raro\n'), null);
  assert.strictEqual(deps.detectManager(''), null);
});

test('deps: con todo instalado no hay avisos', () => {
  const r = deps.check({ platform: 'linux', has: all, env, listLangs: () => ['eng', 'spa'], osRelease: () => FEDORA });
  assert.deepStrictEqual(r.problems, []);
  assert.strictEqual(r.command, '');
});

test('deps: en Windows y macOS no se revisa nada', () => {
  for (const platform of ['win32', 'darwin']) {
    const r = deps.check({ platform, has: () => false, env: {}, osRelease: () => FEDORA });
    assert.deepStrictEqual(r.problems, []);
  }
});

test('deps: Fedora, falta xdotool y tesseract → comando dnf con nombres de Fedora', () => {
  const r = deps.check({ platform: 'linux', has: c => c === 'import', env, osRelease: () => FEDORA });
  assert.strictEqual(r.problems.length, 2);
  assert.strictEqual(r.command, 'sudo dnf install -y xdotool tesseract');
});

test('deps: Ubuntu, falta ImageMagick → comando apt', () => {
  const r = deps.check({ platform: 'linux', has: c => c !== 'import', env, listLangs: () => ['spa'], osRelease: () => UBUNTU });
  assert.strictEqual(r.command, 'sudo apt install imagemagick');
});

test('deps: falta el idioma español de Tesseract', () => {
  const r = deps.check({ platform: 'linux', has: all, env, listLangs: () => ['eng', 'osd'], osRelease: () => FEDORA });
  assert.match(r.problems[0], /español/);
  assert.strictEqual(r.command, 'sudo dnf install -y tesseract-langpack-spa');
  const u = deps.check({ platform: 'linux', has: all, env, listLangs: () => ['eng'], osRelease: () => UBUNTU });
  assert.strictEqual(u.command, 'sudo apt install tesseract-ocr-spa');
});

test('deps: si no se pueden listar los idiomas no se avisa de más', () => {
  const r = deps.check({ platform: 'linux', has: all, env, listLangs: () => null, osRelease: () => FEDORA });
  assert.deepStrictEqual(r.problems, []);
});

test('deps: sin DISPLAY avisa de X11 pero no inventa un comando', () => {
  const r = deps.check({ platform: 'linux', has: all, env: {}, listLangs: () => ['spa'], osRelease: () => FEDORA });
  assert.strictEqual(r.problems.length, 1);
  assert.match(r.problems[0], /X11/);
  assert.strictEqual(r.command, '');
});

test('deps: distribución desconocida avisa pero sin comando', () => {
  const r = deps.check({ platform: 'linux', has: () => false, env, osRelease: () => 'ID=algo-raro\n' });
  assert.ok(r.problems.length >= 3);
  assert.strictEqual(r.command, '');
});

test('deps.notify: no muestra nada si no falta nada', async () => {
  let called = false;
  const dialog = { showMessageBox: () => { called = true; return Promise.resolve({ response: 0 }); } };
  assert.strictEqual(await deps.notify({ dialog, clipboard: {}, result: { problems: [], command: '' } }), false);
  assert.strictEqual(called, false);
});

test('deps.notify: muestra el aviso en cada llamada y el botón copia el comando', async () => {
  const shown = [];
  let copied = null;
  const dialog = { showMessageBox: (_w, o) => { shown.push(o); return Promise.resolve({ response: 1 }); } };
  const clipboard = { writeText: t => { copied = t; } };
  const result = { problems: ['xdotool (mover el ratón y escribir en otras apps)'], command: 'sudo dnf install -y xdotool' };
  assert.strictEqual(await deps.notify({ dialog, clipboard, result }), true);
  assert.strictEqual(await deps.notify({ dialog, clipboard, result }), true);
  assert.strictEqual(shown.length, 2);
  assert.deepStrictEqual(shown[0].buttons, ['Entendido', 'Copiar comando']);
  assert.match(shown[0].detail, /sudo dnf install -y xdotool/);
  assert.match(shown[0].detail, /cada vez que abras/);
  assert.strictEqual(copied, 'sudo dnf install -y xdotool');
});

test('deps.notify: "Entendido" no copia y sin comando solo hay un botón', async () => {
  let copied = false;
  const clipboard = { writeText: () => { copied = true; } };
  const d1 = { showMessageBox: () => Promise.resolve({ response: 0 }) };
  await deps.notify({ dialog: d1, clipboard, result: { problems: ['x'], command: 'sudo apt install x' } });
  assert.strictEqual(copied, false);
  let opts;
  const d2 = { showMessageBox: (_w, o) => { opts = o; return Promise.resolve({ response: 0 }); } };
  await deps.notify({ dialog: d2, clipboard, result: { problems: ['una sesión X11'], command: '' } });
  assert.deepStrictEqual(opts.buttons, ['Entendido']);
});

test('deps.notify: un fallo del diálogo se registra y no rompe el arranque', async () => {
  const errs = [];
  const dialog = { showMessageBox: () => Promise.reject(new Error('boom')) };
  const r = await deps.notify({ dialog, clipboard: {}, log: { error: (...a) => errs.push(a) }, result: { problems: ['x'], command: '' } });
  assert.strictEqual(r, false);
  assert.strictEqual(errs.length, 1);
});

test('main.js: llama al aviso de dependencias al arrancar', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../../src/main/main.js'), 'utf8');
  assert.match(src, /services\/deps'\)\.notify/);
  assert.match(src, /clipboard/);
});
