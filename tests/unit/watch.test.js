'use strict';
const test = require('node:test');
const assert = require('node:assert');
const w = require('../../src/main/betatester/watch');

const snap = (cpu, n = 1, listen = []) => ({ procs: Array.from({ length: n }, (_, i) => ({ pid: i + 1, name: 'app', cpu: i ? 0 : cpu, mb: 50 })), listen, conns: [] });
const mk = (t0, rows) => rows.map(([dt, cpu, log, n, listen]) => ({ t: t0 + dt, log, snap: snap(cpu, n || 1, listen) }));

test('judge: no decide antes de 10 s', () => {
  const t0 = 1000;
  assert.strictEqual(w.judge(mk(t0, [[0, 1, 0], [2000, 1, 0], [4000, 1, 0], [6000, 1, 0]]), t0, t0 + 6000), null);
});
test('judge: inactivo = sin log, sin CPU y sin procesos nuevos', () => {
  const t0 = 0, rows = mk(t0, [[3000, 1, 0], [5000, 1, 0], [7000, 1, 0], [9000, 1, 0], [11000, 1, 0]]);
  assert.deepStrictEqual(w.judge(rows, t0, 11500), { kind: 'idle', background: false });
});
test('judge: con puertos escuchando es app en segundo plano', () => {
  const t0 = 0, rows = mk(t0, [[3000, 1, 0, 1, [3000]], [5000, 1, 0, 1, [3000]], [7000, 1, 0, 1, [3000]], [11000, 1, 0, 1, [3000]]]);
  assert.strictEqual(w.judge(rows, t0, 11500).background, true);
});
test('judge: la CPU, el log o los procesos nuevos cuentan como actividad', () => {
  const t0 = 0;
  assert.strictEqual(w.judge(mk(t0, [[4000, 1, 0], [7000, 2.5, 0], [11000, 4, 0]]), t0, 11500), null);
  assert.strictEqual(w.judge(mk(t0, [[4000, 1, 0], [7000, 1, 5], [11000, 1, 9]]), t0, 11500), null);
  assert.strictEqual(w.judge(mk(t0, [[4000, 1, 0, 1], [7000, 1, 0, 2], [11000, 1, 0, 3]]), t0, 11500), null);
});
test('parsePsLinux y descendants', () => {
  const rows = w.parsePsLinux('  10     1     0  1000 bash\n  11    10     3  20480 node\n  12    11     1   2048 sh\n  99     1     0   100 other\n');
  assert.strictEqual(rows.length, 4);
  assert.deepStrictEqual([...w.descendants(rows, 10)].sort(), [10, 11, 12]);
  assert.strictEqual(rows[1].mb, 20);
});
test('parseSs: puertos y conexiones solo del árbol', () => {
  const out = 'LISTEN 0 511 0.0.0.0:3000 0.0.0.0:* users:((\"node\",pid=11,fd=19))\nESTAB 0 0 10.0.0.2:5555 1.2.3.4:443 users:((\"node\",pid=12,fd=20))\nLISTEN 0 5 0.0.0.0:22 0.0.0.0:* users:((\"sshd\",pid=500,fd=3))\n';
  const r = w.parseSs(out, new Set([10, 11, 12]));
  assert.deepStrictEqual(r.listen, [3000]);
  assert.deepStrictEqual(r.conns, ['1.2.3.4:443']);
});
test('fromWin acepta objetos sueltos y listas', () => {
  const r = w.fromWin(JSON.stringify({ procs: { pid: 5, name: 'a.exe', cpu: 1.5, mb: 30 }, conns: [{ s: 'Listen', LocalPort: 8080 }, { s: 'Established', RemoteAddress: '9.9.9.9', RemotePort: 443 }, { s: 'TimeWait', RemoteAddress: '1.1.1.1', RemotePort: 1 }] }));
  assert.strictEqual(r.procs.length, 1);
  assert.deepStrictEqual(r.listen, [8080]);
  assert.deepStrictEqual(r.conns, ['9.9.9.9:443']);
});
test('describeRun: diagnóstico según el veredicto', () => {
  const last = snap(2, 2, [3000]);
  const base = { last, files: ['a.log'], windows: 0, seconds: 12, limit: 40, log: '' };
  assert.match(w.describeRun({ ...base, verdict: { kind: 'exited', code: 1 } }), /terminó \(código 1\)/);
  assert.match(w.describeRun({ ...base, verdict: { kind: 'idle', background: true } }), /segundo plano/);
  assert.match(w.describeRun({ ...base, verdict: { kind: 'idle', background: false } }), /colgada/);
  const t = w.describeRun({ ...base, verdict: null });
  assert.match(t, /en 40 s; el proceso sigue activo/);
  assert.match(t, /Puertos en escucha: 3000/);
  assert.match(t, /Ventanas nuevas: ninguna/);
});
test('start: si hay una ventana nueva no da el proceso por muerto (diálogo de error)', async () => {
  let verdict = null, win = false;
  const base = { child: {}, root: process.cwd(), logSize: () => 0, isExited: () => true, exitCode: () => 1, onVerdict: v => { verdict = v; }, onWindow: () => { win = true; } };
  const a = w.start({ ...base, fresh: async () => 1 });
  await new Promise(r => setTimeout(r, 50));
  await a.report();
  assert.strictEqual(verdict, null);
  assert.strictEqual(win, true);
  assert.strictEqual(a.windowSeen(), true);
  const b = w.start({ ...base, fresh: async () => 0 });
  await new Promise(r => setTimeout(r, 50));
  await b.report();
  assert.strictEqual(verdict.kind, 'exited');
  assert.strictEqual(b.windowSeen(), false);
});
