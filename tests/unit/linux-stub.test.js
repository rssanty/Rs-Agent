// Capa de Linux con los comandos del sistema (xdotool, import, tesseract, python3) sustituidos por un doble.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const MOD = require.resolve('../../src/main/betatester/linux');

function load({ ok = true, display = ':0', abort = false } = {}) {
  const calls = [];
  const orig = { execFile: cp.execFile, spawnSync: cp.spawnSync, display: process.env.DISPLAY };
  const GEO = 'WINDOW=11\nX=5\nY=7\nWIDTH=800\nHEIGHT=600\nSCREEN=0\n';
  cp.spawnSync = () => ({ status: ok ? 0 : 1 });
  cp.execFile = (cmd, args, opts, cb) => {
    calls.push([cmd, ...args]);
    if (abort) return setImmediate(() => cb(Object.assign(new Error('x'), { name: 'AbortError' }), '', ''));
    const done = (out, err) => setImmediate(() => (err ? cb(Object.assign(new Error(err), { name: 'Error' }), '', err) : cb(null, out, '')));
    if (cmd === 'sh') return done('11|123|WINDOW=11 X=0 Y=0 WIDTH=800 HEIGHT=600|Mi | App\n12|0|WINDOW=12 X=0 Y=0 WIDTH=10 HEIGHT=10|Chico\n13|5|WINDOW=13 X=0 Y=0 WIDTH=300 HEIGHT=200|\n14|6|X=1 Y=2 WIDTH=300 HEIGHT=200|Otra\nbasura\n');
    if (cmd === 'xdotool' && args[0] === 'getactivewindow') return done('11\n');
    if (cmd === 'xdotool' && args[0] === 'getwindowpid') return done('123\n');
    if (cmd === 'xdotool' && args[0] === 'getwindowgeometry') return args.includes('99') ? done('', 'no existe') : done(GEO);
    if (cmd === 'xdotool' && args[0] === 'windowactivate') return args.includes('77') ? done('', 'sin foco') : done('');
    if (cmd === 'xdotool' && args[0] === 'windowfocus') return done('', 'sin foco');
    if (cmd === 'xdotool' && args[0] === 'windowquit') return args.includes('55') ? done('', 'no se cierra') : done('');
    if (cmd === 'import') { fs.writeFileSync(args[args.length - 1].replace(/^png:/, ''), 'png'); return done(''); }
    if (cmd === 'tesseract') {
      if (args.includes('-l') && args[args.indexOf('-l') + 1] === 'zz') return done('', 'idioma no instalado');
      return done('level\tp\tb\tl\tw\tw2\tx\ty\tw\th\tconf\ttext\n5\t1\t1\t1\t1\t1\t10\t20\t50\t15\t90\tHola\n5\t1\t1\t1\t1\t2\t70\t20\t40\t15\t95\tmundo\n5\t1\t1\t2\t1\t1\t10\t60\t30\t15\t10\truido\n5\t1\t1\t2\t1\t2\t50\t60\t30\t15\t80\t\n4\t1\t1\t1\t1\t1\t0\t0\t1\t1\t90\tnivel\n');
    }
    if (cmd === 'python3') return done(JSON.stringify([{ t: 'Papelera', ty: 'Button', x: 5, y: 6, w: 30, h: 30 }]));
    return done('');
  };
  process.env.DISPLAY = display;
  if (!display) delete process.env.DISPLAY;
  delete require.cache[MOD];
  const L = require(MOD);
  const restore = () => { cp.execFile = orig.execFile; cp.spawnSync = orig.spawnSync; if (orig.display === undefined) delete process.env.DISPLAY; else process.env.DISPLAY = orig.display; delete require.cache[MOD]; };
  return { L, calls, restore };
}

const find = (calls, ...first) => calls.filter(c => first.every((f, i) => c[i] === f));

test('linux: lista ventanas, descarta las pequeñas o sin título y lee el primer plano', async () => {
  const t = load();
  try {
    const l = await t.L.list();
    assert.deepStrictEqual(l.map(w => w.hwnd), [11, 14]);
    assert.deepStrictEqual(l[0], { hwnd: 11, pid: 123, x: 0, y: 0, w: 800, h: 600, title: 'Mi | App' });
    assert.strictEqual(l[1].pid, 6);
    assert.strictEqual(await t.L.foreground(), 11);
  } finally { t.restore(); }
});

test('linux: soporte según DISPLAY y herramientas instaladas', () => {
  const ok = load();
  try { assert.strictEqual(ok.L.supported, process.platform === 'linux'); assert.strictEqual(ok.L.hasAtspi, process.platform === 'linux'); } finally { ok.restore(); }
  const bad = load({ ok: false, display: '' });
  try {
    assert.strictEqual(bad.L.supported, false);
    assert.strictEqual(bad.L.uia, null);
    if (process.platform === 'linux') {
      assert.match(bad.L.NOT_SUPPORTED, /DISPLAY/);
      assert.match(bad.L.NOT_SUPPORTED, /xdotool, imagemagick, tesseract-ocr/);
    } else assert.match(bad.L.NOT_SUPPORTED, /solo funciona en Windows y Linux/);
  } finally { bad.restore(); }
});

test('linux: clic, texto, rueda, teclas, mouse, arrastre y tamaño construyen bien los comandos', async () => {
  const t = load();
  try {
    await t.L.click(11, 100.4, 50, { button: 1, count: 2 });
    assert.deepStrictEqual(find(t.calls, 'xdotool', 'mousemove').pop(), ['xdotool', 'mousemove', '--window', '11', '100', '50', 'click', '--repeat', '2', '--delay', '70', '3']);
    await t.L.click(11, 10, 10);
    assert.strictEqual(find(t.calls, 'xdotool', 'mousemove').pop().slice(-1)[0], '1');
    await assert.rejects(() => t.L.click(11, 900, 10), /outside/);
    await assert.rejects(() => t.L.click(11, -1, 10), /outside/);
    await assert.rejects(() => t.L.click(99, 10, 10), /gone/);

    await t.L.type(11, 'hola\r\nmundo');
    assert.deepStrictEqual(find(t.calls, 'xdotool', 'type').pop(), ['xdotool', 'type', '--delay', '8', '--', 'hola\nmundo']);
    await t.L.wheel(11, 50, 50, -360);
    assert.deepStrictEqual(find(t.calls, 'xdotool', 'mousemove').pop().slice(-5), ['--repeat', '3', '--delay', '30', '5']);
    await t.L.wheel(11, 50, 50, 120);
    assert.strictEqual(find(t.calls, 'xdotool', 'mousemove').pop().slice(-1)[0], '4');
    await t.L.keys(11, 'ctrl+Enter');
    assert.deepStrictEqual(find(t.calls, 'xdotool', 'key').pop(), ['xdotool', 'key', '--clearmodifiers', '--', 'ctrl+Return']);
    await assert.rejects(() => t.L.keys(11, 'ctrl+nada'), /Tecla desconocida/);

    await t.L.move(11, 30, 40);
    assert.deepStrictEqual(find(t.calls, 'xdotool', 'mousemove').pop(), ['xdotool', 'mousemove', '--window', '11', '30', '40']);
    await t.L.drag(11, 10, 10, 130, 10);
    const d = find(t.calls, 'xdotool', 'mousemove').pop();
    assert.ok(d.includes('mousedown') && d.includes('mouseup'));
    assert.strictEqual(d.filter(x => x === 'mousemove').length, 13);
    assert.deepStrictEqual(d.slice(d.lastIndexOf('mousemove'), d.lastIndexOf('mousemove') + 5), ['mousemove', '--window', '11', '130', '10']);
    await assert.rejects(() => t.L.drag(11, 900, 10, 10, 10), /outside/);
    await t.L.resize(11, 500.6, 400);
    assert.deepStrictEqual(find(t.calls, 'xdotool', 'windowsize').pop(), ['xdotool', 'windowsize', '11', '501', '400']);
  } finally { t.restore(); }
});

test('linux: si no se puede activar la ventana usa windowfocus y falla con nofocus', async () => {
  const t = load();
  try {
    await assert.rejects(() => t.L.type(77, 'x'), /gone|nofocus/);
  } finally { t.restore(); }
});

test('linux: captura con recorte y escala, y OCR con idioma de respaldo', async () => {
  const t = load();
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lin-'));
  try {
    const file = path.join(d, 'x', 's.png');
    const full = await t.L.snap({ hwnd: 11, region: { x: 0, y: 0, w: 800, h: 600 }, file });
    assert.deepStrictEqual(find(t.calls, 'import').pop(), ['import', '-window', '11', 'png:' + file]);
    assert.deepStrictEqual(full.win, { hwnd: 11, x: 5, y: 7, w: 800, h: 600 });
    assert.deepStrictEqual(full.words.map(w => w.t), ['Hola', 'mundo'], 'descarta confianza baja, vacíos y otros niveles');
    assert.deepStrictEqual([full.words[0].l, full.words[1].l], [0, 0]);
    assert.deepStrictEqual(find(t.calls, 'tesseract').pop().slice(-2), ['11', 'tsv']);

    await t.L.snap({ hwnd: 11, region: { x: 10, y: 20, w: 100, h: 50 }, scale: 2, file, lang: 'es' });
    assert.deepStrictEqual(find(t.calls, 'import').pop(), ['import', '-window', '11', '-crop', '100x50+10+20', '+repage', '-filter', 'Lanczos', '-resize', '200%', 'png:' + file]);
    assert.ok(find(t.calls, 'tesseract').pop().includes('spa'));

    const before = find(t.calls, 'tesseract').length;
    const w = await t.L.ocr(file, 'zz');
    assert.strictEqual(find(t.calls, 'tesseract').length - before, 2, 'reintenta sin idioma');
    assert.strictEqual(w.length, 2);
  } finally { t.restore(); fs.rmSync(d, { recursive: true, force: true }); }
});

test('linux: accesibilidad (AT-SPI), cerrar ventanas y matar procesos', async () => {
  const t = load();
  try {
    if (!t.L.uia) return;
    const a = await t.L.uia(11, undefined, { pid: 123 });
    assert.deepStrictEqual(a, [{ t: 'Papelera', ty: 'Button', x: 5, y: 6, w: 30, h: 30 }]);
    const py = find(t.calls, 'python3').pop();
    assert.deepStrictEqual([py[0], py[1], py[3], py[4], py[5]], ['python3', '-c', '123', '5', '7']);
    await t.L.uia(11);
    assert.ok(find(t.calls, 'xdotool', 'getwindowpid').length >= 1, 'sin pid, lo pregunta');

    await t.L.closeWindow(11);
    assert.ok(find(t.calls, 'xdotool', 'windowquit').length === 1);
    await t.L.closeWindow(55);
    assert.ok(find(t.calls, 'xdotool', 'windowclose').length === 1, 'si windowquit falla usa windowclose');

    assert.strictEqual(await t.L.killTree(2 ** 22 + 12345), undefined);
  } finally { t.restore(); }
});

test('linux: cancelar propaga el error de aborto', async () => {
  const t = load({ abort: true });
  try {
    await assert.rejects(() => t.L.foreground(), e => e.name === 'AbortError');
    await assert.rejects(() => t.L.click(11, 1, 1), e => e.name === 'AbortError');
  } finally { t.restore(); }
});
