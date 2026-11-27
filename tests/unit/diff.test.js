const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { diff, added, listing } = require('../../src/main/agent/diff');
const { tmp, rm } = require('../helpers');

test('diff: sin cambios', () => { assert.deepStrictEqual(diff('a\nb', 'a\nb'), [{ t: '!', s: 'Sin cambios.' }]); });
test('diff: línea añadida', () => {
  const d = diff('a\nb', 'a\nx\nb');
  assert.deepStrictEqual(d.filter(o => o.t === '+').map(o => o.s), ['x']);
  assert.strictEqual(d.filter(o => o.t === '-').length, 0);
});
test('diff: línea eliminada', () => {
  const d = diff('a\nx\nb', 'a\nb');
  assert.deepStrictEqual(d.filter(o => o.t === '-').map(o => o.s), ['x']);
});
test('diff: línea modificada', () => {
  const d = diff('a\nold\nb', 'a\nnew\nb');
  assert.deepStrictEqual(d.filter(o => o.t !== ' ').map(o => o.t + o.s).sort(), ['+new', '-old']);
});
test('diff: contexto limitado con separador', () => {
  const a = Array.from({ length: 40 }, (_, i) => 'l' + i), b = [...a]; b[0] = 'X'; b[39] = 'Y';
  const d = diff(a.join('\n'), b.join('\n'), 1);
  assert.ok(d.some(o => o.t === '.'));
  assert.ok(d.length < 15);
});
test('diff: vacío a texto', () => { assert.ok(diff('', 'hola').some(o => o.t === '+' && o.s === 'hola')); });
test('diff: acepta no-strings', () => { assert.ok(diff(1, 2).some(o => o.t === '+' && o.s === '2')); });
test('diff: recorta vista a 400 líneas', () => {
  const a = Array.from({ length: 1000 }, (_, i) => 'a' + i).join('\n'), b = Array.from({ length: 1000 }, (_, i) => 'b' + i).join('\n');
  const d = diff(a, b);
  assert.strictEqual(d.length, 401);
  assert.strictEqual(d.at(-1).s, 'Vista recortada.');
});
test('diff: archivos enormes caen a reemplazo total', () => {
  const a = Array.from({ length: 2500 }, (_, i) => 'a' + i).join('\n'), b = Array.from({ length: 2500 }, (_, i) => 'b' + i).join('\n');
  const d = diff(a, b);
  assert.strictEqual(d[0].t, '-');
});
test('added: marca + y recorta a 200', () => {
  assert.deepStrictEqual(added('a\nb'), [{ t: '+', s: 'a' }, { t: '+', s: 'b' }]);
  const r = added(Array.from({ length: 250 }, (_, i) => i).join('\n'));
  assert.strictEqual(r.length, 201);
  assert.match(r.at(-1).s, /50 líneas más/);
});
test('listing: no existe', () => {
  const d = tmp();
  try { assert.strictEqual(listing(path.join(d, 'nada'), d)[0].s, 'No existe.'); } finally { rm(d); }
});
test('listing: archivo', () => {
  const d = tmp();
  try {
    fs.writeFileSync(path.join(d, 'f.txt'), 'abc');
    assert.strictEqual(listing(path.join(d, 'f.txt'), d)[0].s, 'f.txt (3 bytes)');
  } finally { rm(d); }
});
test('listing: carpeta recursiva', () => {
  const d = tmp();
  try {
    fs.mkdirSync(path.join(d, 'sub/x'), { recursive: true });
    fs.writeFileSync(path.join(d, 'sub/x/a.txt'), '1');
    const l = listing(path.join(d, 'sub'), d).map(o => o.s);
    assert.deepStrictEqual(l, ['sub/', 'sub/x/', 'sub/x/a.txt']);
  } finally { rm(d); }
});
test('listing: recorta a 60', () => {
  const d = tmp();
  try {
    for (let i = 0; i < 80; i++) fs.writeFileSync(path.join(d, 'f' + i), '');
    const l = listing(d, d);
    assert.strictEqual(l.at(-1).s, 'Lista recortada.');
  } finally { rm(d); }
});
