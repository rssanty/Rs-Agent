// Recorrido completo del Betatester (index + session + cdp) contra un navegador falso.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bt = require('../../src/main/betatester');
const session = require('../../src/main/betatester/session');
const scan = require('../../src/main/betatester/scan');
const df = require('../../src/main/betatester/diff');
const { fakeBrowser } = require('../fake-browser');

const gray = v => { const w = 200, h = 120, rgb = Buffer.alloc(w * h * 3, v); return df.encodeRgb(w, h, rgb).toString('base64'); };
const ITEMS = [
  { x: 100, y: 50, w: 80, h: 30, text: 'Guardar', kind: 'botón' },
  { x: 100, y: 120, w: 120, h: 30, text: 'Nombre', kind: 'campo' },
  { x: 300, y: 120, w: 100, h: 30, text: 'Color', kind: 'lista' },
  { x: 300, y: 220, w: 100, h: 30, text: 'Subir', kind: 'botón' }
];

async function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bt-sess-'));
  const st = { cmds: [], pngLevel: 200, text: 'Pantalla de inicio', active: 0, openDialog: false, chooser: false };
  const srv = await fakeBrowser(msg => {
    st.cmds.push(msg);
    const p = msg.params || {};
    if (msg.method === 'Runtime.evaluate') {
      const e = p.expression || '';
      let value;
      if (e === scan.source) value = { title: 'Demo', url: 'http://demo/', vw: 800, vh: 600, items: ITEMS, scrollY: 0, scrollMax: 0 };
      else if (e.includes('document.body.innerText')) value = st.text;
      else if (e.includes("closest('select')")) value = { ok: true, label: 'Naranja' };
      else if (e.includes('input[type=file]')) return { result: { result: { type: 'object', objectId: 'o1' } } };
      else if (e.includes('activeElement && e.blur')) value = 1;
      else if (e.includes('querySelectorAll(\'a[href],button')) value = 3;
      else if (e.includes('document.activeElement') && e.includes('focusRing')) { st.active++; value = st.active > 2 ? null : { name: 'button#b' + st.active, focusRing: st.active === 1, inView: true }; }
      else if (e.includes('issues') && e.includes('checked')) value = { issues: [{ type: 'imagen sin alt', el: 'img', msg: 'Falta alt' }], checked: 4, low: 0, total: 1 };
      else if (e.includes("getEntriesByType('navigation')")) value = { ttfb: 12, dcl: 120, load: 240, fcp: 90, resources: 4, kb: 33 };
      return { result: { result: { type: 'undefined', value } } };
    }
    if (msg.method === 'Page.captureScreenshot') return { result: { data: gray(st.pngLevel) } };
    if (msg.method === 'Page.getFrameTree') return { result: { frameTree: { frame: { id: 'f1' } } } };
    if (msg.method === 'Performance.getMetrics') return { result: { metrics: [{ name: 'JSHeapUsedSize', value: 5242880 }, { name: 'Nodes', value: 99 }, { name: 'TaskDuration', value: 2 }, { name: 'ScriptDuration', value: 1 }, { name: 'LayoutDuration', value: 0.5 }] } };
    if (msg.method === 'Page.addScriptToEvaluateOnNewDocument') return { result: { identifier: 'ov' } };
    if (msg.method === 'Input.dispatchMouseEvent' && p.type === 'mouseReleased' && st.chooser) return { events: [{ method: 'Page.fileChooserOpened', params: { backendNodeId: 5 } }] };
    return {};
  });
  const port = srv.address().port;
  const ctx = { root, signal: new AbortController().signal };
  const run = (n, a = {}) => bt.run(n, a, ctx);
  const item = t => session.S.view.items.find(i => i.text === t).id;
  const cleanup = async () => { await session.closeAll(ctx); await session.useSession({ name: 'principal' }, ctx); srv.close(); fs.rmSync(root, { recursive: true, force: true }); };
  return { root, st, port, ctx, run, item, cleanup };
}

test('betatester: recorrido completo por todas las herramientas', async () => {
  const t = await setup();
  try {
    const open = await t.run('test_open', { attach: true, port: t.port });
    assert.match(open, /Arranque: \d+\.\d s/);
    assert.match(open, /Guardar/);
    assert.ok(t.st.cmds.some(m => m.method === 'Page.addScriptToEvaluateOnNewDocument' && /Rs Studios AI/.test(m.params.source)), 'marco azul');

    const look = await t.run('test_look');
    assert.match(look, /Captura #\d+ \(\.agente\/screens\/\d{3}\.png\)/);
    assert.ok(fs.readdirSync(path.join(t.root, '.agente/screens')).length >= 1);

    // clic, hover, arrastrar
    await t.run('test_click', { item: t.item('Guardar') });
    assert.ok(t.st.cmds.some(m => m.method === 'Input.dispatchMouseEvent' && m.params.type === 'mousePressed' && m.params.x === 140 && m.params.y === 65));
    const hv = await t.run('test_hover', { item: t.item('Guardar') });
    assert.match(hv, /Mouse sobre/);
    const dr = await t.run('test_drag', { item: t.item('Guardar'), dx: 60, dy: 0 });
    assert.match(dr, /Arrastrado de .* a desplazamiento 60,0 px/);
    const dr2 = await t.run('test_drag', { item: t.item('Guardar'), to_item: t.item('Subir') });
    assert.match(dr2, /Arrastrado de/);
    await assert.rejects(() => t.run('test_drag', { item: t.item('Guardar') }), /destino/);

    // rellenar y seleccionar
    const fl = await t.run('test_fill', { item: t.item('Nombre'), text: 'Ana', submit: true });
    assert.match(fl, /rellenado \(3 caracteres\) y enviado con Enter/);
    assert.ok(t.st.cmds.some(m => m.method === 'Input.insertText' || (m.method === 'Input.dispatchKeyEvent' && m.params.key === 'Enter')));
    assert.match(await t.run('test_fill', { item: t.item('Nombre'), text: '' }), /vaciado/);
    assert.match(await t.run('test_select', { item: t.item('Color'), option: 'naranja' }), /Seleccionado "Naranja"/);
    await assert.rejects(() => t.run('test_select', { item: t.item('Color') }), /option/);

    // subir archivos (solo dentro del proyecto)
    fs.writeFileSync(path.join(t.root, 'foto.png'), 'x');
    assert.match(await t.run('test_upload', { item: t.item('Subir'), files: ['foto.png'] }), /Subí 1 archivo\(s\) por campo de archivo/);
    assert.ok(t.st.cmds.some(m => m.method === 'DOM.setFileInputFiles' && m.params.files[0] === path.join(t.root, 'foto.png')));
    await assert.rejects(() => t.run('test_upload', { item: t.item('Subir'), files: ['../fuera.png'] }), /carpeta del proyecto/);
    await assert.rejects(() => t.run('test_upload', { item: t.item('Subir'), files: ['no-existe.png'] }), /No existe/);
    await assert.rejects(() => t.run('test_upload', { item: t.item('Subir') }), /files/);

    // diálogo de JavaScript
    await assert.rejects(() => t.run('test_dialog', { action: 'accept' }), /No hay ningún diálogo/);
    session.S.cdp.onMsg(JSON.stringify({ method: 'Page.javascriptDialogOpening', params: { type: 'alert', message: 'Hola' } }));
    assert.match(await t.run('test_look'), /diálogo de JavaScript abierto \(alert\)/);
    await assert.rejects(() => t.run('test_click', { item: 1 }), /diálogo de JavaScript/);
    session.S.cdp.dialog = null;
    session.S.cdp.dialog = { type: 'confirm', message: 'ok?', def: '' };
    assert.match(await t.run('test_dialog', { action: 'dismiss' }), /cancelado/);
    assert.ok(t.st.cmds.some(m => m.method === 'Page.handleJavaScriptDialog' && m.params.accept === false));
    session.S.cdp.dialog = null;

    // tamaño, rendimiento, accesibilidad, esperas
    assert.match(await t.run('test_resize', { preset: 'mobile' }), /375×667/);
    assert.ok(t.st.cmds.some(m => m.method === 'Emulation.setDeviceMetricsOverride' && m.params.width === 375 && m.params.mobile === true));
    assert.match(await t.run('test_resize', { preset: 'reset' }), /restaurado/);
    await assert.rejects(() => t.run('test_resize', { width: 50, height: 50 }), /preset/);
    const perf = await t.run('test_perf');
    assert.match(perf, /Arranque/);
    assert.match(perf, /carga completa 240 ms/);
    assert.match(perf, /5\.0 MB de memoria JS · 99 nodos DOM · 4 recursos \(33 KB\)/);
    assert.match(perf, /Trabajo de la página: 2\.00 s/);
    const a11 = await t.run('test_a11y');
    assert.match(a11, /imagen sin alt: 1/);
    assert.match(a11, /Navegación con teclado/);
    assert.match(await t.run('test_a11y', { keyboard: false }), /^Accesibilidad:/);
    t.st.text = 'Pantalla lista';
    assert.match(await t.run('test_wait', { text: 'lista', seconds: 3 }), /^Apareció "lista"/);
    assert.match(await t.run('test_wait', { gone: 'inexistente', seconds: 2 }), /^Desapareció/);
    assert.match(await t.run('test_wait', { text: 'nunca', seconds: 1 }), /^Tiempo agotado/);
    assert.match(await t.run('test_wait', { seconds: 1 }), /^Esperé 1 s/);

    // comparar pantallas
    assert.match(await t.run('test_diff', { mark: true }), /Referencia guardada/);
    assert.match(await t.run('test_diff'), /Sin cambios visibles/);
    t.st.pngLevel = 40;
    const diff = await t.run('test_diff');
    assert.match(diff, /Cambió el 100\.00% de la pantalla/);
    assert.match(diff, /Imagen de diferencias \(rojo = cambió\): \.agente\/screens\/diff-\d{3}\.png/);
    assert.ok(fs.readdirSync(path.join(t.root, '.agente/screens')).some(f => f.startsWith('diff-')));
    t.st.pngLevel = 200;

    // errores de uso
    await assert.rejects(() => t.run('test_hover', {}), /item o cell/);
    await assert.rejects(() => t.run('test_fill', {}), /item o cell/);
    await assert.rejects(() => t.run('test_click', { item: 99 }), /No existe|elemento/);
  } finally { await t.cleanup(); }
});

test('betatester: guion grabado y reproducido', async () => {
  const t = await setup();
  try {
    await t.run('test_open', { attach: true, port: t.port });
    await t.run('test_look');
    assert.match(await t.run('test_record', { action: 'start', name: 'flujo' }), /Grabando "flujo"/);
    await assert.rejects(() => t.run('test_replay', { name: 'flujo' }), /Detén la grabación/);
    await t.run('test_click', { item: t.item('Guardar') });
    await t.run('test_fill', { item: t.item('Nombre'), text: 'Ana' });
    t.st.text = 'Guardado';
    await t.run('test_wait', { text: 'Guardado', seconds: 2 });
    assert.match(await t.run('test_record', { action: 'status' }), /3 pasos/);
    assert.match(await t.run('test_record', { action: 'stop' }), /flujo\.json \(3 pasos\)/);
    assert.match(await t.run('test_record', { action: 'list' }), /flujo/);
    const saved = JSON.parse(fs.readFileSync(path.join(t.root, '.agente/scripts/flujo.json'), 'utf8'));
    assert.strictEqual(saved.steps[0].text, 'Guardar');
    assert.strictEqual(saved.steps[1].text, 'Nombre');

    const ok = await t.run('test_replay', { name: 'flujo' });
    assert.match(ok, /todos los pasos pasaron \(3 de 3/);
    assert.match(ok, /✓ 1\. Clic en elemento #\d/);

    t.st.text = 'Otra cosa';
    const bad = await t.run('test_replay', { name: 'flujo' });
    assert.match(bad, /1 paso\(s\) fallaron/);
    assert.match(bad, /✗ 3\. Esperar a que aparezca "Guardado"/);
    assert.match(bad, /test_report/);

    // un elemento que ya no existe en pantalla
    const f = path.join(t.root, '.agente/scripts/roto.json');
    fs.writeFileSync(f, JSON.stringify({ steps: [{ tool: 'test_click', args: { item: 1 }, text: 'Botón fantasma' }, { tool: 'test_key', args: { keys: 'tab' } }] }));
    const r1 = await t.run('test_replay', { name: 'roto' });
    assert.match(r1, /no encontré "Botón fantasma"/);
    assert.match(r1, /\(1 de 2 ejecutados\)/);
    assert.match(await t.run('test_replay', { name: 'roto', continue: true }), /\(2 de 2 ejecutados\)/);
    await assert.rejects(() => t.run('test_replay', { name: 'nada' }), /No existe el guion/);
  } finally { await t.cleanup(); }
});

test('betatester: cambio de código reabre la app; varias sesiones', async () => {
  const t = await setup();
  try {
    await t.run('test_open', { attach: true, port: t.port });
    await t.run('test_look');
    const attaches = () => t.st.cmds.filter(m => m.method === 'Page.addScriptToEvaluateOnNewDocument').length;
    assert.strictEqual(attaches(), 1);

    bt.codeChanged('.agente/screens/001.png');
    assert.doesNotMatch(await t.run('test_look'), /Cambiaste el código/);
    bt.codeChanged('src/app.js');
    const fresh = await t.run('test_click', { item: 1 });
    assert.match(fresh, /Cambiaste el código: cerré la app por completo/);
    assert.match(fresh, /Guardar/);
    assert.strictEqual(attaches(), 2);
    assert.ok(t.st.cmds.some(m => m.method === 'Emulation.clearDeviceMetricsOverride'), 'al cerrar se limpia lo que se enganchó');
    assert.doesNotMatch(await t.run('test_look'), /Cambiaste el código/);

    assert.match(await t.run('test_restart'), /cerrada por completo y abierta de nuevo/);
    assert.strictEqual(attaches(), 3);

    // segunda app en otra sesión sin cerrar la primera
    const second = await t.run('test_open', { attach: true, port: t.port, session: 'otra' });
    assert.match(second, /Guardar/);
    const list = await t.run('test_use');
    assert.match(list, /→ otra: DOM/);
    assert.match(list, /principal: DOM/);
    assert.match(await t.run('test_use', { name: 'principal' }), /Sesión activa: "principal"/);
    assert.match(await t.run('test_close', { all: true }), /Todas las apps/);
    assert.match(await t.run('test_use'), /principal: sin app/);
    assert.match(await t.run('test_close'), /No había ninguna app/);
  } finally { await t.cleanup(); }
});
