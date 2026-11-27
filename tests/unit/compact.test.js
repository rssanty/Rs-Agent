const test = require('node:test');
const assert = require('node:assert');
const c = require('../../src/main/agent/compact');

const conv = n => { const h = []; for (let i = 0; i < n; i++) { h.push({ role: 'user', content: 'u' + i }); h.push({ role: 'assistant', content: 'a' + i }); } return h; };

test('plan: null si hay pocos turnos', () => { assert.strictEqual(c.plan(conv(4)), null); });
test('plan: divide conservando KEEP turnos', () => {
  const h = conv(6), p = c.plan(h);
  assert.strictEqual(p.split, 4);
  assert.strictEqual(p.old.length, 4);
});
test('plan: keep personalizado', () => { assert.strictEqual(c.plan(conv(6), 2).split, 8); });
test('plan: ignora resúmenes como inicio de turno', () => {
  const h = [{ role: 'user', content: 's', summary: true }, ...conv(4)];
  assert.strictEqual(c.plan(h), null);
});
test('transcript: formatea roles y herramientas', () => {
  const t = c.transcript([
    { role: 'user', content: 'hola' },
    { role: 'user', content: 'res', summary: true },
    { role: 'assistant', content: 'ok', calls: [{ name: 'read_file', args: { path: 'a' } }] },
    { role: 'tool', content: 'x'.repeat(900) }
  ]);
  assert.match(t, /Usuario: hola/);
  assert.match(t, /RESUMEN PREVIO: res/);
  assert.match(t, /\[herramientas: read_file/);
  assert.ok(t.split('\n')[3].length <= 'Resultado: '.length + 500);
});
test('transcript: asistente sin contenido', () => { assert.match(c.transcript([{ role: 'assistant' }]), /^Asistente: $/); });
test('transcript: limita a 60000 caracteres', () => {
  assert.strictEqual(c.transcript([{ role: 'user', content: 'x'.repeat(100000) }]).length, 60000);
});
test('apply: reemplaza lo antiguo por resumen + ack', () => {
  const h = conv(6), p = c.plan(h);
  c.apply(h, p.split, 'RESUMEN');
  assert.strictEqual(h[0].summary, true);
  assert.match(h[0].content, /RESUMEN/);
  assert.strictEqual(h[1].ack, true);
  assert.strictEqual(h.length, 12 - 4 + 2);
});
test('apply: tras compactar, plan ya no compacta', () => {
  const h = conv(6); c.apply(h, c.plan(h).split, 's');
  assert.strictEqual(c.plan(h), null);
});
test('estimate: crece con el contenido', () => {
  assert.ok(c.estimate(conv(10)) > c.estimate(conv(2)));
  assert.strictEqual(c.estimate([]), 1);
});
