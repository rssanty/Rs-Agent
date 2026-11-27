const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const dir = f => path.join(__dirname, '../../src/main/betatester', f);
const bt = require('../../src/main/betatester');
const cdp = require('../../src/main/betatester/cdp');
const overlay = require('../../src/main/betatester/overlay');
const df = require('../../src/main/betatester/diff');
const a11y = require('../../src/main/betatester/a11y');
const script = require('../../src/main/betatester/script');
const rep = require('../../src/main/betatester/report');
const session = require('../../src/main/betatester/session');
const linux = require('../../src/main/betatester/linux');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bt-extra-'));
const rm = d => fs.rmSync(d, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---- navegador falso (mismo protocolo que cdp.test.js)
function frame(t) {
  const p = Buffer.from(t);
  let h;
  if (p.length < 126) h = Buffer.from([0x81, p.length]);
  else if (p.length < 65536) { h = Buffer.alloc(4); h[0] = 0x81; h[1] = 126; h.writeUInt16BE(p.length, 2); }
  else { h = Buffer.alloc(10); h[0] = 0x81; h[1] = 127; h.writeBigUInt64BE(BigInt(p.length), 2); }
  return Buffer.concat([h, p]);
}
function fakeBrowser(onCommand) {
  const srv = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify([{ type: 'page', title: 'T', url: 'http://x', webSocketDebuggerUrl: `ws://127.0.0.1:${srv.address().port}/p` }]));
  });
  srv.on('upgrade', (req, socket) => {
    const acc = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n');
    let buf = Buffer.alloc(0);
    socket.on('data', d => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        if (buf.length < 2) return;
        let len = buf[1] & 0x7f, off = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
        if (buf.length < off + 4 + len) return;
        const m = buf.subarray(off, off + 4), pl = Buffer.alloc(len);
        for (let i = 0; i < len; i++) pl[i] = buf[off + 4 + i] ^ m[i & 3];
        buf = buf.subarray(off + 4 + len);
        const msg = JSON.parse(pl.toString());
        const { result, events } = onCommand(msg);
        socket.write(frame(JSON.stringify({ id: msg.id, result: result || {} })));
        for (const e of events || []) socket.write(frame(JSON.stringify(e)));
      }
    });
  });
  return new Promise(res => srv.listen(0, '127.0.0.1', () => res(srv)));
}
async function withBrowser(onCommand, fn) {
  const srv = await fakeBrowser(onCommand);
  const c = await cdp.attach(srv.address().port, { timeout: 3000 });
  try { await fn(c); } finally { c.close(); srv.close(); }
}

// ---- overlay
test('overlay: sin Electron no hace nada y no falla', async () => {
  assert.strictEqual(overlay.show('x', async () => null), false);
  await overlay.suspend();
  overlay.resume();
  overlay.hide('x');
  overlay.destroy();
  assert.match(overlay.HTML, /Rs Studios AI/);
  assert.match(overlay.HTML, /#1e90ff/);
});

// ---- cdp: marco azul
test('cdp.overlay: inyecta y quita el marco azul con la etiqueta', async () => {
  const seen = [];
  await withBrowser(msg => { seen.push(msg); return { result: msg.method === 'Page.addScriptToEvaluateOnNewDocument' ? { identifier: 'id1' } : {} }; }, async c => {
    await c.overlay(true);
    assert.ok(seen.some(m => m.method === 'Page.addScriptToEvaluateOnNewDocument' && /__rs_overlay/.test(m.params.source) && /Rs Studios AI/.test(m.params.source)));
    assert.ok(seen.some(m => m.method === 'Runtime.evaluate' && /1e90ff/.test(m.params.expression)));
    await c.overlay(true);
    assert.strictEqual(seen.filter(m => m.method === 'Page.addScriptToEvaluateOnNewDocument').length, 1);
    await c.overlay(false);
    assert.ok(seen.some(m => m.method === 'Page.removeScriptToEvaluateOnNewDocument' && m.params.identifier === 'id1'));
  });
});

// ---- cdp: hover, arrastrar, tamaño
test('cdp.hover mueve el mouse hasta el punto', async () => {
  const ev = [];
  await withBrowser(msg => { if (msg.method === 'Input.dispatchMouseEvent') ev.push(msg.params); return {}; }, async c => {
    await c.hover(100, 50);
    assert.ok(ev.length >= 2 && ev.every(e => e.type === 'mouseMoved'));
    assert.deepStrictEqual([ev[ev.length - 1].x, ev[ev.length - 1].y], [100, 50]);
  });
});

test('cdp.drag: arrastre normal con mouse', async () => {
  const ev = [];
  await withBrowser(msg => { if (msg.method.startsWith('Input.')) ev.push(msg); return {}; }, async c => {
    const html5 = await c.drag(10, 10, 110, 10, 4);
    assert.strictEqual(html5, false);
    const types = ev.filter(e => e.method === 'Input.dispatchMouseEvent').map(e => e.params.type);
    assert.strictEqual(types[0], 'mouseMoved');
    assert.ok(types.includes('mousePressed'));
    assert.strictEqual(types[types.length - 1], 'mouseReleased');
    assert.ok(!ev.some(e => e.method === 'Input.dispatchDragEvent'));
  });
});

test('cdp.drag: arrastrar y soltar HTML5', async () => {
  const ev = [];
  let pressed = false;
  await withBrowser(msg => {
    ev.push(msg);
    if (msg.method === 'Input.dispatchMouseEvent' && msg.params.type === 'mousePressed') pressed = true;
    if (msg.method === 'Input.dispatchMouseEvent' && msg.params.type === 'mouseMoved' && pressed) return { events: [{ method: 'Input.dragIntercepted', params: { data: { items: [{ mimeType: 'text/plain', data: 'x' }] } } }] };
    return {};
  }, async c => {
    const html5 = await c.drag(10, 10, 200, 90, 4);
    assert.strictEqual(html5, true);
    const drops = ev.filter(e => e.method === 'Input.dispatchDragEvent').map(e => e.params.type);
    assert.deepStrictEqual(drops, ['dragEnter', 'dragOver', 'drop']);
    assert.ok(ev.filter(e => e.method === 'Input.dispatchDragEvent').every(e => e.params.x === 200 && e.params.y === 90));
  });
});

test('cdp.resize: emula un tamaño y lo restaura', async () => {
  const ev = [];
  await withBrowser(msg => { ev.push(msg); return {}; }, async c => {
    await c.resize(375, 667, true);
    const set = ev.find(m => m.method === 'Emulation.setDeviceMetricsOverride');
    assert.deepStrictEqual([set.params.width, set.params.height, set.params.mobile], [375, 667, true]);
    await c.resize(0);
    assert.ok(ev.some(m => m.method === 'Emulation.clearDeviceMetricsOverride'));
  });
});

// ---- cdp: diálogos y archivos
test('cdp: detecta diálogos de JavaScript y los responde', async () => {
  const ev = [];
  await withBrowser(msg => {
    ev.push(msg);
    return { events: msg.method === 'DOM.enable' ? [{ method: 'Page.javascriptDialogOpening', params: { type: 'confirm', message: '¿Borrar?', defaultPrompt: '' } }] : [] };
  }, async c => {
    await sleep(80);
    assert.deepStrictEqual(c.dialog, { type: 'confirm', message: '¿Borrar?', def: '' });
    assert.ok(c.fresh().some(e => e.kind === 'diálogo' && /Borrar/.test(e.text)));
    await c.handleDialog(true, 'hola');
    const h = ev.find(m => m.method === 'Page.handleJavaScriptDialog');
    assert.deepStrictEqual(h.params, { accept: true, promptText: 'hola' });
    c.onMsg(JSON.stringify({ method: 'Page.javascriptDialogClosed', params: {} }));
    assert.strictEqual(c.dialog, null);
  });
});

test('cdp.upload: usa el campo de archivo bajo el punto', async () => {
  const ev = [];
  await withBrowser(msg => {
    ev.push(msg);
    if (msg.method === 'Runtime.evaluate' && /input\[type=file\]/.test(msg.params.expression)) return { result: { result: { type: 'object', objectId: 'o1' } } };
    return {};
  }, async c => {
    assert.strictEqual(await c.upload(5, 5, ['/p/a.png']), 'campo de archivo');
    const s = ev.find(m => m.method === 'DOM.setFileInputFiles');
    assert.deepStrictEqual(s.params, { files: ['/p/a.png'], objectId: 'o1' });
  });
});

test('cdp.upload: intercepta el selector de archivos si no hay campo', async () => {
  const ev = [];
  await withBrowser(msg => {
    ev.push(msg);
    if (msg.method === 'Runtime.evaluate') return { result: { result: { type: 'object', subtype: 'null' } } };
    if (msg.method === 'Input.dispatchMouseEvent' && msg.params.type === 'mouseReleased') return { events: [{ method: 'Page.fileChooserOpened', params: { backendNodeId: 7, mode: 'selectSingle' } }] };
    return {};
  }, async c => {
    assert.strictEqual(await c.upload(5, 5, ['/p/a.png']), 'selector de archivos');
    assert.deepStrictEqual(ev.find(m => m.method === 'DOM.setFileInputFiles').params, { files: ['/p/a.png'], backendNodeId: 7 });
    assert.ok(ev.filter(m => m.method === 'Page.setInterceptFileChooserDialog').map(m => m.params.enabled).join() === 'true,false');
  });
});

test('cdp.upload: un selector que no existe da error claro', async () => {
  await withBrowser(msg => ({ result: msg.method === 'Runtime.evaluate' ? { result: { type: 'object', subtype: 'null' } } : {} }), async c => {
    await assert.rejects(() => c.upload(0, 0, ['/p/a.png'], '#nada'), /no encontró/);
  });
});

test('cdp.selectAt: envía la opción y devuelve el resultado', async () => {
  let expr = '';
  await withBrowser(msg => { if (msg.method === 'Runtime.evaluate') expr = msg.params.expression; return { result: msg.method === 'Runtime.evaluate' ? { result: { value: { ok: true, label: 'Naranja' } } } : {} }; }, async c => {
    const r = await c.selectAt(10, 20, 'naranja');
    assert.deepStrictEqual(r, { ok: true, label: 'Naranja' });
    assert.match(expr, /"opt":"naranja"/);
    assert.match(expr, /"x":10/);
  });
});

test('cdp.perf: junta métricas de la página', async () => {
  await withBrowser(msg => {
    if (msg.method === 'Performance.getMetrics') return { result: { metrics: [{ name: 'JSHeapUsedSize', value: 2097152 }, { name: 'Nodes', value: 50 }, { name: 'TaskDuration', value: 1.5 }] } };
    if (msg.method === 'Runtime.evaluate') return { result: { result: { value: { ttfb: 10, dcl: 100, load: 200, fcp: 90, resources: 3, kb: 12 } } } };
    return {};
  }, async c => {
    const p = await c.perf();
    assert.strictEqual(p.heapMb, 2);
    assert.strictEqual(p.nodes, 50);
    assert.strictEqual(p.taskS, 1.5);
    assert.strictEqual(p.nav.load, 200);
  });
});

// ---- diff
const gray = (w, h, fn) => { const rgb = Buffer.alloc(w * h * 3); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = fn(x, y), i = (y * w + x) * 3; rgb[i] = rgb[i + 1] = rgb[i + 2] = v; } return df.encodeRgb(w, h, rgb); };

test('diff.compare: detecta la zona que cambió y guarda la imagen', () => {
  const d = tmp();
  try {
    fs.writeFileSync(path.join(d, 'a.png'), gray(200, 120, () => 240));
    fs.writeFileSync(path.join(d, 'b.png'), gray(200, 120, (x, y) => (x > 100 && y < 40 ? 20 : 240)));
    const r = df.compare(path.join(d, 'a.png'), path.join(d, 'b.png'), path.join(d, 'out', 'd.png'));
    assert.strictEqual(r.count, 99 * 40);
    assert.deepStrictEqual(r.bbox, { x0: 101, y0: 0, x1: 199, y1: 39 });
    assert.ok(r.cells.length > 0);
    assert.ok(fs.existsSync(path.join(d, 'out', 'd.png')));
    const txt = df.describe(r, 'a.png', 'b.png');
    assert.match(txt, /Cambió el 16\.50%/);
    assert.match(txt, /Zona que cambió: \(101,0\) a \(199,39\)/);
  } finally { rm(d); }
});

test('diff.compare: sin cambios, otro tamaño y archivo ilegible', () => {
  const d = tmp();
  try {
    fs.writeFileSync(path.join(d, 'a.png'), gray(50, 50, () => 100));
    fs.writeFileSync(path.join(d, 'same.png'), gray(50, 50, () => 100));
    fs.writeFileSync(path.join(d, 'big.png'), gray(60, 50, () => 100));
    fs.writeFileSync(path.join(d, 'bad.png'), 'no soy un png');
    const same = df.compare(path.join(d, 'a.png'), path.join(d, 'same.png'), path.join(d, 'o.png'));
    assert.strictEqual(same.count, 0);
    assert.ok(!fs.existsSync(path.join(d, 'o.png')));
    assert.match(df.describe(same, 'a', 'b'), /Sin cambios visibles/);
    const big = df.compare(path.join(d, 'a.png'), path.join(d, 'big.png'));
    assert.match(df.describe(big, 'a', 'b'), /50×50 → 60×50/);
    assert.match(df.describe(df.compare(path.join(d, 'a.png'), path.join(d, 'bad.png')), 'a', 'b'), /No pude leer|no soportado/);
  } finally { rm(d); }
});

test('diff.encodeRgb: genera un PNG válido que se vuelve a leer', () => {
  const { decodePng } = require('../../src/main/betatester/icons');
  const img = decodePng(gray(8, 4, x => x * 30));
  assert.deepStrictEqual([img.w, img.h], [8, 4]);
  assert.strictEqual(img.g[0], 0);
  assert.ok(img.g[7] > 150);
});

// ---- accesibilidad
test('a11y: las funciones de página son autocontenidas', () => {
  for (const f of [a11y.audit, a11y.active, a11y.countFocusable]) {
    assert.strictEqual(typeof new Function('return (' + f.toString() + ')')(), 'function');
  }
});

test('a11y.format: sin problemas, con problemas y con teclado', () => {
  assert.match(a11y.format({ issues: [], checked: 12 }, null), /Sin problemas detectados \(12/);
  const t = a11y.format({ issues: [{ type: 'contraste bajo', el: 'p', msg: 'Contraste 2:1' }, { type: 'contraste bajo', el: 'span', msg: 'Contraste 3:1' }, { type: 'imagen sin alt', el: 'img', msg: 'Falta alt' }], checked: 9 }, { total: 5, seq: [{ name: 'a', focusRing: true, inView: true }, { name: 'b', focusRing: false, inView: false }], trap: 'input#x' });
  assert.match(t, /3 problema\(s\) en 2 categoría/);
  assert.match(t, /contraste bajo: 2/);
  assert.match(t, /alcanzados con Tab: 2 \(hay elementos a los que no se llega/);
  assert.match(t, /trampa de foco en input#x/);
  assert.match(t, /Sin indicador de foco visible \(1\): b/);
  assert.match(t, /Foco fuera de la pantalla \(1\)/);
});

// ---- guiones
test('script: graba, guarda, lista y carga', () => {
  const d = tmp();
  try {
    assert.match(script.control({}, d), /No hay grabación activa/);
    assert.throws(() => script.control({ action: 'stop' }, d), /No hay ninguna grabación/);
    assert.match(script.control({ action: 'start', name: 'mi flujo/../x' }, d), /Grabando "mi_flujo_.._x"/);
    assert.strictEqual(script.recording(), true);
    script.add({ tool: 'test_click', args: { item: 2 }, text: 'Guardar' });
    script.add({ tool: 'test_wait', args: { text: 'Listo' } });
    assert.match(script.control({}, d), /2 pasos/);
    const msg = script.control({ action: 'stop' }, d);
    assert.match(msg, /\.agente\/scripts\/mi_flujo_\.\._x\.json \(2 pasos\)/);
    assert.strictEqual(script.recording(), false);
    script.add({ tool: 'ignorado', args: {} });
    assert.deepStrictEqual(script.list(d), ['mi_flujo_.._x']);
    assert.match(script.control({ action: 'list' }, d), /mi_flujo_\.\._x/);
    const steps = script.load(d, 'mi flujo/../x');
    assert.strictEqual(steps.length, 2);
    assert.strictEqual(steps[0].text, 'Guardar');
    assert.throws(() => script.load(d, 'nada'), /No existe el guion "nada"\. Disponibles: mi_flujo/);
  } finally { rm(d); }
});

test('script.load: guion inválido', () => {
  const d = tmp();
  try {
    fs.mkdirSync(path.join(d, '.agente', 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(d, '.agente', 'scripts', 'roto.json'), '{"steps":5}');
    assert.throws(() => script.load(d, 'roto'), /Guion inválido/);
  } finally { rm(d); }
});

// ---- reporte con capturas por error
test('report: cada error incrusta su captura', () => {
  const d = tmp();
  try {
    const shots = ['.agente/screens/001.png', '.agente/screens/002.png', '.agente/screens/003.png'];
    const msg = rep.write(d, { bugs: [{ title: 'A', screenshot: '2' }, { title: 'B', screenshot: '#1' }, { title: 'C' }, { title: 'D', screenshot: '9' }] }, shots, '');
    const t = fs.readFileSync(path.join(d, msg.replace('Reporte guardado en ', '')), 'utf8');
    assert.match(t, /### 1\. A[\s\S]*\*\*Captura:\*\* \.agente\/screens\/002\.png[\s\S]*!\[Captura del error 1\]\(\.\.\/screens\/002\.png\)/);
    assert.match(t, /### 2\. B[\s\S]*\(\.\.\/screens\/001\.png\)/);
    assert.match(t, /### 3\. C[\s\S]*\(\.\.\/screens\/003\.png\)/);
    const d4 = t.slice(t.indexOf('### 4. D'), t.indexOf('## Capturas'));
    assert.ok(!d4.includes('!['));
  } finally { rm(d); }
});

test('report: sin capturas no incrusta imágenes', () => {
  const d = tmp();
  try {
    const msg = rep.write(d, { bugs: [{ title: 'A', screenshot: '1' }] }, [], '');
    assert.ok(!fs.readFileSync(path.join(d, msg.replace('Reporte guardado en ', '')), 'utf8').includes('!['));
  } finally { rm(d); }
});

// ---- herramientas
test('index: 25 herramientas únicas, descritas y clasificadas', () => {
  const names = bt.DEFS.map(d => d.name);
  assert.strictEqual(new Set(names).size, names.length);
  assert.ok(names.every(n => /^test_[a-z0-9]+$/.test(n)));
  for (const n of ['test_wait', 'test_hover', 'test_drag', 'test_fill', 'test_select', 'test_upload', 'test_dialog', 'test_diff', 'test_resize', 'test_perf', 'test_a11y', 'test_use', 'test_restart', 'test_record', 'test_replay']) assert.ok(names.includes(n), n);
  for (const d of bt.DEFS) {
    assert.ok(d.description.length > 20, d.name);
    assert.strictEqual(d.parameters.type, 'object');
    assert.notStrictEqual(bt.describe(d.name, {}), d.name, d.name);
  }
  for (const n of ['test_look', 'test_wait', 'test_diff', 'test_perf', 'test_a11y', 'test_use', 'test_record']) assert.strictEqual(bt.needsApproval(n), false, n);
  for (const n of ['test_click', 'test_hover', 'test_drag', 'test_fill', 'test_select', 'test_upload', 'test_dialog', 'test_resize', 'test_restart', 'test_replay', 'test_open']) assert.strictEqual(bt.needsApproval(n), true, n);
  for (const n of ['test_open', 'test_restart', 'test_replay']) assert.strictEqual(bt.alwaysAsk(n), true, n);
  assert.strictEqual(bt.alwaysAsk('test_click'), false);
});

test('index.describe: textos de las herramientas nuevas', () => {
  assert.match(bt.describe('test_hover', { item: 3 }), /elemento #3/);
  assert.match(bt.describe('test_drag', { cell: '2,3', dx: 40, dy: 0 }), /celda 2,3 hasta \(40, 0\) px/);
  assert.match(bt.describe('test_fill', { item: 1, text: 'hola' }), /"hola"/);
  assert.match(bt.describe('test_dialog', { action: 'accept' }), /Aceptar/);
  assert.match(bt.describe('test_dialog', { action: 'native', file: 'a.png' }), /diálogo del sistema/);
  assert.match(bt.describe('test_resize', { preset: 'mobile' }), /mobile/);
  assert.match(bt.describe('test_close', { all: true }), /todas/);
});

test('index.codeChanged: marca la app como desactualizada salvo cambios en .agente', () => {
  const S = session.S;
  const saved = { cdp: S.cdp, lastOpen: S.lastOpen, dirty: S.dirty };
  try {
    S.cdp = {}; S.lastOpen = { command: 'x' }; S.dirty = false;
    bt.codeChanged('.agente/screens/001.png');
    assert.strictEqual(S.dirty, false);
    bt.codeChanged('src/app.js');
    assert.strictEqual(S.dirty, true);
    S.dirty = false; S.cdp = null;
    bt.codeChanged('src/app.js');
    assert.strictEqual(S.dirty, false, 'sin app abierta no se marca');
  } finally { Object.assign(S, saved); }
});

// ---- sesiones
test('session: varias sesiones, listado y cambio', async () => {
  const first = session.S.name;
  try {
    assert.match(await session.useSession({}, {}), /→ principal/);
    const r = await session.useSession({ name: 'segunda' }, {});
    assert.match(r, /Sesión activa: "segunda"/);
    assert.match(r, /sin app/);
    assert.strictEqual(session.S.name, 'segunda');
    assert.match(await session.useSession({}, {}), /→ segunda/);
  } finally { await session.useSession({ name: first }, {}); }
  assert.strictEqual(session.S.name, first);
  assert.match(await session.closeAll({}), /Todas las apps/);
  assert.strictEqual(session.S.name, first);
});

test('session.nextShot: nunca pisa capturas anteriores', () => {
  const d = tmp();
  const S = session.S, n0 = S.n;
  try {
    fs.mkdirSync(path.join(d, '.agente', 'screens'), { recursive: true });
    for (const f of ['001.png', '002.png']) fs.writeFileSync(path.join(d, '.agente', 'screens', f), 'x');
    S.n = 0;
    assert.strictEqual(session.nextShot(d), path.join('.agente', 'screens', '003.png'));
    assert.strictEqual(S.n, 3);
    assert.strictEqual(session.nextShot(d), path.join('.agente', 'screens', '004.png'));
  } finally { S.n = n0; rm(d); }
});

// ---- Linux
test('linux: nuevas funciones y lectura por accesibilidad', () => {
  for (const f of ['move', 'drag', 'resize']) assert.strictEqual(typeof linux[f], 'function', f);
  assert.strictEqual(typeof linux.uia, linux.hasAtspi ? 'function' : 'object');
  if (!linux.hasAtspi) assert.strictEqual(linux.uia, null);
  assert.match(linux.UIA_PY, /Atspi\.get_desktop/);
  const py = spawnSync('python3', ['-c', 'import ast,sys; ast.parse(sys.stdin.read())'], { input: linux.UIA_PY });
  if (py.error) return;
  assert.strictEqual(py.status, 0, String(py.stderr));
});

// ---- Windows (se comprueba el código fuente: aquí no se puede ejecutar)
test('win.js: mouse, arrastre, tamaño, accesibilidad y capturas fuera de carpetas protegidas', () => {
  const src = fs.readFileSync(dir('win.js'), 'utf8');
  for (const s of ['public static void Move', 'public static void Drag', 'public static void Resize', 'SetWindowPos', 'UIAutomationClient']) assert.ok(src.includes(s), s);
  assert.match(src, /move, drag, resize, uia/);
  assert.match(src, /file: tmp/);
  assert.match(src, /fs\.copyFileSync\(tmp, file\)/);
  assert.ok(!/file, lang: lang \|\| null/.test(src), 'PowerShell no debe escribir en la carpeta del proyecto');
});

// ---- documentación
test('docs: README y betatester.md mencionan todas las herramientas', () => {
  const readme = fs.readFileSync(path.join(__dirname, '../../README.md'), 'utf8');
  const docs = fs.readFileSync(path.join(__dirname, '../../docs/betatester.md'), 'utf8');
  for (const d of bt.DEFS) {
    assert.ok(readme.includes(d.name), 'README: ' + d.name);
    assert.ok(docs.includes(d.name), 'docs: ' + d.name);
  }
  assert.match(readme, /Rs Studios AI/);
  for (const f of ['overlay.js', 'diff.js', 'a11y.js', 'script.js', 'cdp.js', 'linux.js']) assert.ok(docs.includes(f), f);
});
