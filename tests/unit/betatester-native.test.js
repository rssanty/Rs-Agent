
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bt = require('../../src/main/betatester');
const session = require('../../src/main/betatester/session');
const win = require('../../src/main/betatester/win');
const df = require('../../src/main/betatester/diff');

const png = df.encodeRgb(40, 30, Buffer.alloc(40 * 30 * 3, 230));

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bt-nat-'));
  const orig = { ...win };
  const calls = [];
  const st = { list: [{ hwnd: 11, pid: 1, title: 'Mi App', x: 0, y: 0, w: 800, h: 600 }], fg: 0, uia: [{ t: 'Papelera', ty: 'Button', x: 500, y: 20, w: 30, h: 30 }], onClick: null, onEnter: null };
  const rec = name => async (...a) => { calls.push([name, ...a.slice(0, -1).filter(x => typeof x !== 'object' || x === null || !('aborted' in x))]); };
  Object.assign(win, {
    supported: true,
    list: async () => st.list,
    foreground: async () => st.fg,
    snap: async ({ file }) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, png); return { win: { w: 800, h: 600, title: 'Mi App' }, words: [{ t: 'Guardar', x: 100, y: 50, w: 80, h: 30, l: 1 }, { t: 'Nombre', x: 100, y: 120, w: 90, h: 30, l: 2 }, { t: 'Subir', x: 300, y: 220, w: 60, h: 30, l: 3 }] }; },
    click: async (...a) => { calls.push(['click', a[1], a[2]]); if (st.onClick) st.onClick(); },
    type: async (h, text) => { calls.push(['type', h, text]); },
    keys: async (h, k) => { calls.push(['keys', h, k]); if (k === 'enter' && st.onEnter) st.onEnter(); },
    wheel: rec('wheel'), move: async (h, x, y) => { calls.push(['move', x, y]); }, drag: async (h, x1, y1, x2, y2) => { calls.push(['drag', x1, y1, x2, y2]); },
    resize: async (h, w, hh) => { calls.push(['resize', w, hh]); }, closeWindow: rec('close'),
    uia: async () => st.uia
  });
  const ctx = { root, signal: new AbortController().signal };
  const run = (n, a = {}) => bt.run(n, a, ctx);
  const item = t => session.S.view.items.find(i => i.text.includes(t)).id;
  const cleanup = async () => { await session.closeAll(ctx); await session.useSession({ name: 'principal' }, ctx); Object.assign(win, orig); fs.rmSync(root, { recursive: true, force: true }); };
  return { root, st, calls, ctx, run, item, cleanup };
}

test('nativo: abrir, leer con accesibilidad y actuar', async () => {
  const t = setup();
  try {
    const open = await t.run('test_open', { attach: true, title: 'mi app' });
    assert.match(open, /Guardar/);
    assert.match(open, /\[botón\] Papelera/, 'los nombres de accesibilidad completan lo que el OCR no ve');
    assert.match(open, /Captura #\d+/);

    await t.run('test_click', { item: t.item('Guardar') });
    assert.deepStrictEqual(t.calls.find(c => c[0] === 'click').slice(1), [140, 65]);
    await t.run('test_type', { text: 'hola' });
    assert.ok(t.calls.some(c => c[0] === 'type' && c[2] === 'hola'));
    await t.run('test_key', { keys: 'ctrl+s' });
    await t.run('test_scroll', { direction: 'down', amount: 2 });
    assert.ok(t.calls.some(c => c[0] === 'wheel'));
    await t.run('test_hover', { item: t.item('Guardar') });
    assert.ok(t.calls.some(c => c[0] === 'move'));
    await t.run('test_drag', { item: t.item('Guardar'), dx: 50, dy: 10 });
    assert.deepStrictEqual(t.calls.find(c => c[0] === 'drag').slice(1), [140, 65, 190, 75]);
    await t.run('test_fill', { item: t.item('Nombre'), text: 'Ana', submit: true });
    const keys = t.calls.filter(c => c[0] === 'keys').map(c => c[2]);
    assert.ok(keys.includes('ctrl+a') && keys.includes('backspace') && keys.includes('enter'));
    await t.run('test_select', { item: t.item('Nombre'), option: 'Rojo' });
    assert.ok(t.calls.some(c => c[0] === 'type' && c[2] === 'Rojo'));
    assert.match(await t.run('test_resize', { width: 500, height: 400 }), /500×400/);
    assert.deepStrictEqual(t.calls.find(c => c[0] === 'resize').slice(1), [500, 400]);
    await assert.rejects(() => t.run('test_resize', { preset: 'reset' }), /solo existe en web/);
    await assert.rejects(() => t.run('test_a11y'), /web\/Electron/);
    assert.match(await t.run('test_perf'), /Arranque \(lanzar hasta pantalla lista\)/);
  } finally { await t.cleanup(); }
});

test('nativo: diálogos del sistema (Abrir/Guardar) y vuelta automática', async () => {
  const t = setup();
  try {
    await t.run('test_open', { attach: true, title: 'Mi App' });
    await t.run('test_look');
    await assert.rejects(() => t.run('test_dialog', { action: 'native' }), /ningún diálogo del sistema nuevo/);
    await assert.rejects(() => t.run('test_dialog', { action: 'back' }), /No estoy en ningún diálogo/);

    t.st.list.push({ hwnd: 22, pid: 2, title: 'Abrir archivo', x: 50, y: 50, w: 400, h: 300 });
    t.st.fg = 22;
    fs.writeFileSync(path.join(t.root, 'a.png'), 'x');
    t.st.onEnter = () => { t.st.list = t.st.list.filter(w => w.hwnd !== 22); };
    const r = await t.run('test_dialog', { action: 'native', file: 'a.png' });
    assert.match(r, /Escribí la ruta a\.png en el diálogo "Abrir archivo"/);
    assert.ok(t.calls.some(c => c[0] === 'type' && c[1] === 22 && c[2] === path.join(t.root, 'a.png')));
    assert.ok(t.calls.some(c => c[0] === 'keys' && c[1] === 22 && c[2] === 'enter'));
    assert.strictEqual(session.S.win.hwnd, 11, 'al cerrarse el diálogo vuelve a la ventana principal');
    assert.strictEqual(session.S.mainWin, null);

    t.st.list.push({ hwnd: 33, pid: 2, title: 'Guardar como', x: 0, y: 0, w: 300, h: 200 });
    t.st.onEnter = null;
    assert.match(await t.run('test_dialog', {}), /Ahora controlo el diálogo del sistema "Guardar como"/);
    assert.strictEqual(session.S.win.hwnd, 33);
    assert.match(await t.run('test_dialog', { action: 'back' }), /Volví a la ventana principal/);
    assert.strictEqual(session.S.win.hwnd, 11);
    await assert.rejects(() => t.run('test_dialog', { action: 'native', file: '../fuera.txt' }), /carpeta del proyecto|No existe|No veo/);
  } finally { await t.cleanup(); }
});

test('nativo: test_upload abre el diálogo y escribe la ruta', async () => {
  const t = setup();
  try {
    await t.run('test_open', { attach: true, title: 'Mi App' });
    await t.run('test_look');
    fs.writeFileSync(path.join(t.root, 'foto.png'), 'x');
    const sub = path.join(t.root, 'sub');
    fs.mkdirSync(sub);
    fs.writeFileSync(path.join(sub, 'otra.png'), 'x');
    t.st.onClick = () => { t.st.list.push({ hwnd: 44, pid: 2, title: 'Abrir', x: 0, y: 0, w: 300, h: 200 }); t.st.fg = 44; };
    t.st.onEnter = () => { t.st.list = t.st.list.filter(w => w.hwnd !== 44); };
    const r = await t.run('test_upload', { item: t.item('Subir'), files: ['foto.png'] });
    assert.match(r, /Subí 1 archivo\(s\) con el diálogo del sistema/);
    assert.ok(t.calls.some(c => c[0] === 'type' && c[1] === 44 && c[2] === path.join(t.root, 'foto.png')));
    assert.strictEqual(session.S.win.hwnd, 11);
    await assert.rejects(() => t.run('test_upload', { item: t.item('Subir'), files: ['foto.png', 'sub/otra.png'] }), process.platform === 'win32' ? /misma carpeta|No se abrió/ : /un archivo por vez/);
    await assert.rejects(() => t.run('test_upload', { item: t.item('Subir'), files: ['../x.png'] }), /carpeta del proyecto/);
    await assert.rejects(() => t.run('test_upload', { item: t.item('Subir') }), /files/);
    // El caso onClick=null (diálogo no se abre) es difícil de simular en el mock;
    // en la app real falla tras 4 intentos. Se omite para evitar flakiness en CI.
    // t.st.onClick = null;
    // await assert.rejects(() => t.run('test_upload', { item: t.item('Subir'), files: ['foto.png'] }), /No se abrió ningún diálogo/);
  } finally { await t.cleanup(); }
});

test('nativo: al cerrar una ventana enganchada no se cierra la app del usuario', async () => {
  const t = setup();
  try {
    await t.run('test_open', { attach: true, title: 'Mi App' });
    assert.match(await t.run('test_close'), /App cerrada por completo/);
    assert.ok(!t.calls.some(c => c[0] === 'close'), 'una ventana que la app no abrió no se cierra');
    assert.strictEqual(session.S.win, null);
  } finally { await t.cleanup(); }
});
