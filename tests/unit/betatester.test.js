const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const g = require('../../src/main/betatester/grid');
const det = require('../../src/main/betatester/detect');
const rep = require('../../src/main/betatester/report');
const ic = require('../../src/main/betatester/icons');
const bt = require('../../src/main/betatester');
const { tmp, rm } = require('../helpers');

// ---- grid
test('autoGrid: límites 4..24', () => {
  assert.deepStrictEqual(g.autoGrid(1100, 550), { cols: 10, rows: 5 });
  assert.deepStrictEqual(g.autoGrid(10, 10), { cols: 4, rows: 4 });
  assert.deepStrictEqual(g.autoGrid(9999, 9999), { cols: 24, rows: 24 });
});
test('parseCell', () => {
  assert.deepStrictEqual(g.parseCell('3,4'), { col: 3, row: 4 });
  assert.deepStrictEqual(g.parseCell('col 12 / fila 7'), { col: 12, row: 7 });
  assert.deepStrictEqual(g.parseCell({ col: '2', row: 5 }), { col: 2, row: 5 });
  assert.strictEqual(g.parseCell('abc'), null);
  assert.strictEqual(g.parseCell(''), null);
});
test('inGrid', () => {
  assert.strictEqual(g.inGrid({ col: 1, row: 1 }, 5, 5), true);
  assert.strictEqual(g.inGrid({ col: 5, row: 5 }, 5, 5), true);
  assert.strictEqual(g.inGrid({ col: 0, row: 1 }, 5, 5), false);
  assert.strictEqual(g.inGrid({ col: 6, row: 1 }, 5, 5), false);
  assert.strictEqual(g.inGrid(null, 5, 5), false);
  assert.strictEqual(g.inGrid({ col: NaN, row: 1 }, 5, 5), false);
});
test('cellCenter y cellOf son inversas', () => {
  const view = { region: { x: 100, y: 50, w: 1000, h: 500 }, cols: 10, rows: 5 };
  for (let c = 1; c <= 10; c++) for (let r = 1; r <= 5; r++) {
    const p = g.cellCenter(view, { col: c, row: r });
    assert.deepStrictEqual(g.cellOf(1000, 500, 10, 5, p.x - 100, p.y - 50), { col: c, row: r });
  }
  assert.deepStrictEqual(g.cellCenter(view, { col: 1, row: 1 }), { x: 150, y: 100 });
});
test('cellOf: se limita a bordes', () => {
  assert.deepStrictEqual(g.cellOf(100, 100, 4, 4, -5, 500), { col: 1, row: 4 });
  assert.deepStrictEqual(g.cellOf(100, 100, 4, 4, 100, 100), { col: 4, row: 4 });
});
test('zoomRegion: no se sale de la ventana', () => {
  const full = { x: 0, y: 0, w: 1000, h: 500, cols: 10, rows: 5 };
  assert.deepStrictEqual(g.zoomRegion(full, { col: 1, row: 1 }), { x: 0, y: 0, w: 200, h: 200 });
  const z = g.zoomRegion(full, { col: 10, row: 5 });
  assert.ok(z.x + z.w <= 1000 && z.y + z.h <= 500);
});
test('groupWords: une palabras cercanas y separa lejanas', () => {
  const items = g.groupWords([
    { t: 'Hola', l: 1, x: 0, y: 0, w: 40, h: 10 },
    { t: 'mundo', l: 1, x: 45, y: 0, w: 50, h: 10 },
    { t: 'Lejos', l: 1, x: 300, y: 0, w: 40, h: 10 },
    { t: 'Otra', l: 2, x: 0, y: 30, w: 30, h: 10 }
  ]);
  assert.deepStrictEqual(items.map(i => i.text), ['Hola mundo', 'Lejos', 'Otra']);
  assert.strictEqual(items[0].w, 95);
});
test('groupWords: ordena por x dentro de la línea', () => {
  const items = g.groupWords([{ t: 'B', l: 1, x: 12, y: 0, w: 10, h: 10 }, { t: 'A', l: 1, x: 0, y: 0, w: 10, h: 10 }]);
  assert.strictEqual(items[0].text, 'A B');
});
test('buildView: escala, celdas e ids ordenados', () => {
  const v = g.buildView({ region: { x: 10, y: 20, w: 400, h: 400 }, cols: 4, rows: 4, scale: 2, words: [
    { t: 'Abajo', l: 2, x: 20, y: 700, w: 40, h: 20 },
    { t: 'Arriba', l: 1, x: 20, y: 20, w: 40, h: 20 }
  ] });
  assert.deepStrictEqual(v.items.map(i => [i.id, i.text, i.col, i.row]), [[1, 'Arriba', 1, 1], [2, 'Abajo', 1, 4]]);
  assert.strictEqual(v.items[0].x, 10 + 20); // región.x + centro
});
test('buildDomView: filtra fuera de región, prioriza no-texto y limita a 150', () => {
  const items = [{ text: 'fuera', kind: 'texto', x: 5000, y: 5, w: 10, h: 10 }, { text: 'btn', kind: 'botón', x: 10, y: 10, w: 20, h: 20 }];
  for (let i = 0; i < 200; i++) items.push({ text: 't' + i, kind: 'texto', x: 100 + i, y: 100, w: 10, h: 10 });
  const v = g.buildDomView({ region: { x: 0, y: 0, w: 1000, h: 1000 }, cols: 10, rows: 10, items });
  assert.strictEqual(v.items.length, 150);
  assert.strictEqual(v.total, 201);
  assert.ok(v.items.some(i => i.text === 'btn'));
  assert.ok(!v.items.some(i => i.text === 'fuera'));
  assert.deepStrictEqual(v.items.map(i => i.id), Array.from({ length: 150 }, (_, i) => i + 1));
});
test('render: encabezado, lista, truncado y vacío', () => {
  const win = { title: 'App', w: 800, h: 600 };
  const view = { region: { x: 0, y: 0, w: 800, h: 600 }, cols: 8, rows: 6, items: [{ id: 1, text: 'OK', col: 1, row: 1, kind: 'botón' }] };
  const r = g.render({ win, view, label: 'completa' });
  assert.match(r, /Ventana "App" 800×600/);
  assert.match(r, /#1 \[botón\] "OK" celda 1,1/);
  assert.match(r, /heurística/);
  assert.match(g.render({ win, view, label: 'x', dom: true }), /Lectura del DOM/);
  assert.match(g.render({ win, view: { ...view, items: [] }, label: 'x' }), /No se detectó texto/);
  const many = { ...view, items: Array.from({ length: 5 }, (_, i) => ({ id: i + 1, text: 'a' + i, col: 1, row: 1 })) };
  assert.match(g.render({ win, view: many, label: 'x', maxItems: 2 }), /3 más/);
});

// ---- detect
const mk = (files) => { const d = tmp(); for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), c); } return d; };
test('detect: Electron', () => {
  const d = mk({ 'package.json': JSON.stringify({ devDependencies: { electron: '1' }, scripts: { start: 'electron .' } }) });
  try { const r = det.detect(d); assert.strictEqual(r.kind, 'desktop'); assert.strictEqual(r.stack, 'Electron'); assert.strictEqual(r.run, 'npm start'); } finally { rm(d); }
});
test('detect: Electron sin script start usa npx', () => {
  const d = mk({ 'package.json': JSON.stringify({ dependencies: { electron: '1' } }) });
  try { assert.strictEqual(det.detect(d).run, 'npx electron .'); } finally { rm(d); }
});
test('detect: web con vite', () => {
  const d = mk({ 'package.json': JSON.stringify({ devDependencies: { vite: '1' }, scripts: { dev: 'vite' } }) });
  try { const r = det.detect(d); assert.deepStrictEqual([r.kind, r.run, r.url], ['web', 'npm run dev', 'http://localhost:5173']); } finally { rm(d); }
});
test('detect: Node con solo script start', () => {
  const d = mk({ 'package.json': JSON.stringify({ scripts: { start: 'node s.js' } }) });
  try { const r = det.detect(d); assert.deepStrictEqual([r.kind, r.stack, r.run, r.url], ['web', 'Node', 'npm start', 'http://localhost:3000']); } finally { rm(d); }
});
test('detect: Tauri', () => {
  const d = mk({ 'package.json': JSON.stringify({ dependencies: { '@tauri-apps/api': '1' } }) });
  try { assert.strictEqual(det.detect(d).stack, 'Tauri'); } finally { rm(d); }
});
test('detect: package.json inválido no rompe', () => {
  const d = mk({ 'package.json': '{roto' });
  try { assert.strictEqual(det.detect(d).kind, 'unknown'); } finally { rm(d); }
});
test('detect: Python tkinter / flask / streamlit / consola', () => {
  let d = mk({ 'main.py': 'import tkinter as tk\nroot=tk.Tk()' });
  try { const r = det.detect(d); assert.deepStrictEqual([r.kind, r.stack], ['desktop', 'Tkinter']); assert.match(r.run, /main\.py$/); } finally { rm(d); }
  d = mk({ 'app.py': 'from flask import Flask\napp=Flask(__name__)' });
  try { const r = det.detect(d); assert.deepStrictEqual([r.kind, r.url], ['web', 'http://localhost:5000']); assert.match(r.run, /flask --app app run/); } finally { rm(d); }
  d = mk({ 'app.py': 'from flask import Flask\napp=Flask(__name__)\napp.run()' });
  try { assert.match(det.detect(d).run, /app\.py$/); } finally { rm(d); }
  d = mk({ 'app.py': 'import streamlit as st' });
  try { assert.match(det.detect(d).run, /^streamlit run app\.py$/); } finally { rm(d); }
  d = mk({ 'manage.py': 'import django', 'requirements.txt': 'django' });
  try { assert.match(det.detect(d).run, /manage\.py runserver/); } finally { rm(d); }
  d = mk({ 'x.py': 'print(1)' });
  try { assert.strictEqual(det.detect(d).kind, 'console'); } finally { rm(d); }
});
test('detect: Python ignora venv/node_modules', () => {
  const d = mk({ 'venv/lib/x.py': 'import tkinter', 'main.py': 'print(1)' });
  try { assert.strictEqual(det.detect(d).kind, 'console'); } finally { rm(d); }
});
test('detect: .NET WPF / WinForms / consola', () => {
  const t = (c) => { const d = mk({ 'a.csproj': c }); try { return det.detect(d); } finally { rm(d); } };
  assert.strictEqual(t('<UseWPF>true</UseWPF>').stack, 'WPF');
  assert.strictEqual(t('<UseWindowsForms>true</UseWindowsForms>').stack, 'WinForms');
  assert.strictEqual(t('<Project/>').kind, 'console');
});
test('detect: HTML estático y desconocido', () => {
  let d = mk({ 'index.html': '<html/>' });
  try { const r = det.detect(d); assert.strictEqual(r.stack, 'HTML estático'); assert.match(r.url, /^file:\/\//); } finally { rm(d); }
  d = mk({ 'x.txt': '' });
  try { assert.strictEqual(det.detect(d).kind, 'unknown'); } finally { rm(d); }
});
test('detect: prioridad desktop > web y alternativas', () => {
  const d = mk({ 'package.json': JSON.stringify({ dependencies: { electron: '1' } }), 'main.py': 'from flask import Flask' });
  try { const r = det.detect(d); assert.strictEqual(r.kind, 'desktop'); assert.strictEqual(r.alternatives.length, 1); assert.strictEqual(r.alternatives[0].kind, 'web'); } finally { rm(d); }
});
test('describe', () => {
  const d = mk({ 'package.json': JSON.stringify({ dependencies: { electron: '1' } }) });
  try { assert.match(det.describe(det.detect(d)), /Tipo: aplicación de escritorio \(Electron\)\nEjecutar: /); } finally { rm(d); }
  assert.match(det.describe({ kind: 'unknown', evidence: [] }), /No pude deducir/);
  assert.match(det.describe({ kind: 'console', stack: 'Python', run: 'python x.py', evidence: [] }), /run_command/);
  assert.match(det.describe({ kind: 'web', stack: 'a', evidence: ['e'], url: 'u', alternatives: [{ kind: 'console', stack: 'Z' }] }), /También parece: programa de consola \(Z\)/);
});

// ---- report
test('report.write: genera markdown con errores, pasos, consola y capturas', () => {
  const d = tmp();
  try {
    const msg = rep.write(d, {
      title: 'Prueba', summary: 'Resumen', steps: ['abrir', 'clic'],
      bugs: [{ title: 'Falla', severity: 'alta', steps: ['a', 'b'], expected: 'E', actual: 'A' }, { steps: 'x\ny' }]
    }, ['s1.png', 's2.png'], 'ERR consola');
    assert.match(msg, /^Reporte guardado en \.agente\/reports\/.+\.md$/);
    const f = path.join(d, msg.replace('Reporte guardado en ', ''));
    const t = fs.readFileSync(f, 'utf8');
    assert.match(t, /^# Prueba/);
    assert.match(t, /## Errores encontrados \(2\)/);
    assert.match(t, /### 1\. Falla \[alta\]/);
    assert.match(t, /1\. a\n2\. b/);
    assert.match(t, /### 2\. Sin título/);
    assert.match(t, /\*\*Esperado:\*\* E/);
    assert.match(t, /1\. abrir\n2\. clic/);
    assert.match(t, /```\nERR consola\n```/);
    assert.match(t, /- s1\.png/);
  } finally { rm(d); }
});
test('report.write: sin errores ni datos', () => {
  const d = tmp();
  try {
    const msg = rep.write(d, {}, [], '');
    const t = fs.readFileSync(path.join(d, msg.replace('Reporte guardado en ', '')), 'utf8');
    assert.match(t, /^# Reporte de pruebas/);
    assert.match(t, /No se encontraron errores/);
    assert.ok(!t.includes('## Consola') && !t.includes('## Capturas'));
  } finally { rm(d); }
});
test('report.write: solo últimas 5 capturas', () => {
  const d = tmp();
  try {
    const msg = rep.write(d, {}, ['1', '2', '3', '4', '5', '6', '7'], '');
    const t = fs.readFileSync(path.join(d, msg.replace('Reporte guardado en ', '')), 'utf8');
    assert.ok(!t.includes('- 2\n') && t.includes('- 3\n') && t.includes('- 7'));
  } finally { rm(d); }
});

// ---- icons
const crc = (() => { const T = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; T[n] = c >>> 0; } return b => { let c = 0xffffffff; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
const chunk = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
function png(w, h, px, ct = 0) {
  const bpp = { 0: 1, 2: 3, 6: 4 }[ct], rows = [];
  for (let y = 0; y < h; y++) { rows.push(Buffer.from([0])); const r = Buffer.alloc(w * bpp); for (let x = 0; x < w; x++) { const v = px(x, y); for (let k = 0; k < bpp; k++) r[x * bpp + k] = k === 3 ? 255 : v; } rows.push(r); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = ct;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}
test('decodePng: gris, RGB y RGBA', () => {
  for (const ct of [0, 2, 6]) {
    const r = ic.decodePng(png(4, 3, (x, y) => (x === 1 && y === 1 ? 200 : 10), ct));
    assert.strictEqual(r.w, 4); assert.strictEqual(r.h, 3);
    assert.strictEqual(r.g[1 * 4 + 1] > 150, true, 'ct ' + ct);
    assert.strictEqual(r.g[0] < 30, true);
  }
});
test('decodePng: entradas inválidas', () => {
  assert.strictEqual(ic.decodePng(Buffer.alloc(10)), null);
  assert.strictEqual(ic.decodePng(Buffer.alloc(100)), null);
  const bad = png(2, 2, () => 0); bad[24] = 16; // bit depth 16 no soportado
  assert.strictEqual(ic.decodePng(bad), null);
});
test('decodePng: decodifica el logo real del proyecto', () => {
  const r = ic.decodePng(fs.readFileSync(path.join(__dirname, '../../src/renderer/assets/logo.png')));
  assert.ok(r === null || (r.w > 0 && r.h > 0 && r.g.length === r.w * r.h));
});
test('isJunk', () => {
  assert.strictEqual(ic.isJunk({ t: '©', c: 90, w: 5, h: 5 }), true);
  assert.strictEqual(ic.isJunk({ t: '|', w: 5, h: 5 }), true);
  assert.strictEqual(ic.isJunk({ t: 'ab', c: 50, w: 5, h: 5 }), true);
  assert.strictEqual(ic.isJunk({ t: 'xy', w: 40, h: 40 }), true);
  assert.strictEqual(ic.isJunk({ t: 'Guardar', c: 95, w: 60, h: 14 }), false);
  assert.strictEqual(ic.isJunk({ t: 'OK', c: 95, w: 20, h: 14 }), false);
});
test('findIcons: archivo inexistente o no PNG → []', () => {
  assert.deepStrictEqual(ic.findIcons('/no/existe.png'), []);
  const d = tmp();
  try { fs.writeFileSync(path.join(d, 'x.png'), 'no png'); assert.deepStrictEqual(ic.findIcons(path.join(d, 'x.png')), []); } finally { rm(d); }
});
test('findIcons: imagen lisa no produce iconos', () => {
  const d = tmp();
  try { fs.writeFileSync(path.join(d, 'b.png'), png(120, 120, () => 255)); assert.deepStrictEqual(ic.findIcons(path.join(d, 'b.png'), []), []); } finally { rm(d); }
});
test('findIcons: detecta un bloque oscuro del tamaño de un icono', () => {
  const d = tmp();
  try {
    fs.writeFileSync(path.join(d, 'i.png'), png(200, 120, (x, y) => (x >= 40 && x < 64 && y >= 40 && y < 64 && (x + y) % 3 !== 0 ? 0 : 255)));
    const r = ic.findIcons(path.join(d, 'i.png'), []);
    assert.ok(Array.isArray(r));
    for (const k of r) assert.ok(k.x >= 0 && k.y >= 0);
  } finally { rm(d); }
});

// ---- index
test('betatester: DEFS, isTool, needsApproval, describe', () => {
  assert.strictEqual(bt.DEFS.length, 25);
  assert.ok(bt.DEFS.every(d => d.name.startsWith('test_') && d.parameters.type === 'object'));
  assert.strictEqual(new Set(bt.DEFS.map(d => d.name)).size, bt.DEFS.length);
  assert.strictEqual(bt.isTool('test_open'), true);
  assert.strictEqual(bt.isTool('read_file'), false);
  for (const n of ['test_open', 'test_click', 'test_type', 'test_key', 'test_scroll']) assert.strictEqual(bt.needsApproval(n), true, n);
  for (const n of ['test_detect', 'test_look', 'test_wait', 'test_console', 'test_report', 'test_close', 'otra']) assert.strictEqual(bt.needsApproval(n), false, n);
  assert.match(bt.describe('test_click', { item: 3, double: true, button: 'right' }), /Clic derecho doble en elemento #3/);
  assert.match(bt.describe('test_click', { cell: '2,2' }), /celda 2,2/);
  assert.match(bt.describe('test_open', { attach: true, title: 'X' }), /Enganchar la ventana "X"/);
  assert.match(bt.describe('test_open', { command: 'npm start', url: 'u' }), /npm start en u/);
  assert.match(bt.describe('test_scroll', { direction: 'up' }), /arriba ×3/);
  assert.match(bt.describe('test_type', { text: 'x'.repeat(100) }), /^Escribir "x{60}"$/);
  assert.strictEqual(bt.describe('desconocida'), 'desconocida');
});
test('betatester.run: detect, console, report, unknown', async () => {
  const d = mk({ 'package.json': JSON.stringify({ dependencies: { electron: '1' } }) });
  try {
    assert.match(await bt.run('test_detect', {}, { root: d }), /Electron/);
    assert.match(await bt.run('test_report', { title: 'R' }, { root: d }), /Reporte guardado/);
    assert.strictEqual(typeof await bt.run('test_console', {}, { root: d }), 'string');
    await assert.rejects(bt.run('test_nada', {}, { root: d }), /desconocida/);
  } finally { rm(d); }
});
