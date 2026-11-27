const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const b = require('../../src/main/agent/backup');
const { tmp, rm } = require('../helpers');

function setup() { const root = tmp(), base = tmp(); return { root, base, done: () => { rm(root); rm(base); } }; }

test('undo: restaura archivo sobrescrito', () => {
  const s = setup();
  try {
    const f = path.join(s.root, 'a.txt'); fs.writeFileSync(f, 'v1');
    b.record(s.base, 'c1', s.root, 'write_file', f, 'a.txt');
    fs.writeFileSync(f, 'v2');
    const m = b.undoLast(s.base, 'c1', s.root);
    assert.strictEqual(fs.readFileSync(f, 'utf8'), 'v1');
    assert.strictEqual(m.undone, true);
  } finally { s.done(); }
});
test('undo: borra archivo que no existía', () => {
  const s = setup();
  try {
    const f = path.join(s.root, 'n.txt');
    b.record(s.base, 'c1', s.root, 'write_file', f, 'n.txt');
    fs.writeFileSync(f, 'nuevo');
    b.undoLast(s.base, 'c1', s.root);
    assert.ok(!fs.existsSync(f));
  } finally { s.done(); }
});
test('undo: restaura carpeta eliminada', () => {
  const s = setup();
  try {
    const d = path.join(s.root, 'dir'); fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'x'), 'x');
    b.record(s.base, 'c1', s.root, 'delete_path', d, 'dir');
    fs.rmSync(d, { recursive: true });
    b.undoLast(s.base, 'c1', s.root);
    assert.strictEqual(fs.readFileSync(path.join(d, 'x'), 'utf8'), 'x');
  } finally { s.done(); }
});
test('undo: make_dir elimina solo lo creado', () => {
  const s = setup();
  try {
    const t = path.join(s.root, 'a/b/c');
    b.record(s.base, 'c1', s.root, 'make_dir', t, 'a/b/c');
    fs.mkdirSync(t, { recursive: true });
    b.undoLast(s.base, 'c1', s.root);
    assert.ok(!fs.existsSync(path.join(s.root, 'a')));
    assert.ok(fs.existsSync(s.root));
  } finally { s.done(); }
});
test('undo: make_dir sobre carpeta existente no borra nada', () => {
  const s = setup();
  try {
    const t = path.join(s.root, 'ya'); fs.mkdirSync(t);
    b.record(s.base, 'c1', s.root, 'make_dir', t, 'ya');
    b.undoLast(s.base, 'c1', s.root);
    assert.ok(fs.existsSync(t));
  } finally { s.done(); }
});
test('undo: orden LIFO y marca undone', () => {
  const s = setup();
  try {
    const f = path.join(s.root, 'a.txt'); fs.writeFileSync(f, '0');
    b.record(s.base, 'c', s.root, 'write_file', f, 'a.txt'); fs.writeFileSync(f, '1');
    b.record(s.base, 'c', s.root, 'write_file', f, 'a.txt'); fs.writeFileSync(f, '2');
    assert.strictEqual(b.undoLast(s.base, 'c', s.root).n, 2);
    assert.strictEqual(fs.readFileSync(f, 'utf8'), '1');
    assert.strictEqual(b.undoLast(s.base, 'c', s.root).n, 1);
    assert.strictEqual(fs.readFileSync(f, 'utf8'), '0');
    assert.strictEqual(b.undoLast(s.base, 'c', s.root), null);
  } finally { s.done(); }
});
test('undo: sin historial devuelve null', () => {
  const s = setup();
  try { assert.strictEqual(b.undoLast(s.base, 'nada', s.root), null); } finally { s.done(); }
});
test('undo: rechaza carpeta de trabajo distinta', () => {
  const s = setup();
  try {
    const f = path.join(s.root, 'a'); fs.writeFileSync(f, '1');
    b.record(s.base, 'c', s.root, 'write_file', f, 'a');
    assert.throws(() => b.undoLast(s.base, 'c', s.root + '-otra'), /otra carpeta/);
  } finally { s.done(); }
});
test('undo: rechaza ruta que escapa (manifest manipulado)', () => {
  const s = setup();
  try {
    const f = path.join(s.root, 'a'); fs.writeFileSync(f, '1');
    const n = b.record(s.base, 'c', s.root, 'write_file', f, 'a');
    const mf = path.join(s.base, 'c', String(n), 'manifest.json');
    const m = JSON.parse(fs.readFileSync(mf, 'utf8')); m.rel = '../fuera'; fs.writeFileSync(mf, JSON.stringify(m));
    assert.throws(() => b.undoLast(s.base, 'c', s.root), /Ruta inválida/);
  } finally { s.done(); }
});
test('undo: salta manifests corruptos', () => {
  const s = setup();
  try {
    const f = path.join(s.root, 'a'); fs.writeFileSync(f, '1');
    b.record(s.base, 'c', s.root, 'write_file', f, 'a'); fs.writeFileSync(f, '2');
    const n = b.record(s.base, 'c', s.root, 'write_file', f, 'a');
    fs.writeFileSync(path.join(s.base, 'c', String(n), 'manifest.json'), '{roto');
    assert.strictEqual(b.undoLast(s.base, 'c', s.root).n, 1);
  } finally { s.done(); }
});
test('discard: elimina el respaldo', () => {
  const s = setup();
  try {
    const f = path.join(s.root, 'a'); fs.writeFileSync(f, '1');
    const n = b.record(s.base, 'c', s.root, 'write_file', f, 'a');
    b.discard(s.base, 'c', n);
    assert.strictEqual(b.undoLast(s.base, 'c', s.root), null);
  } finally { s.done(); }
});
test('record: numeración incremental y chats aislados', () => {
  const s = setup();
  try {
    const f = path.join(s.root, 'a'); fs.writeFileSync(f, '1');
    assert.strictEqual(b.record(s.base, 'x', s.root, 'write_file', f, 'a'), 1);
    assert.strictEqual(b.record(s.base, 'x', s.root, 'write_file', f, 'a'), 2);
    assert.strictEqual(b.record(s.base, 'y', s.root, 'write_file', f, 'a'), 1);
  } finally { s.done(); }
});
