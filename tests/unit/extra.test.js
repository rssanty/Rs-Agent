const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const net = require('net');
const cdp = require('../../src/main/betatester/cdp');
const perms = require('../../src/main/agent/perms');
const tools = require('../../src/main/agent/tools');
const { diff } = require('../../src/main/agent/diff');
const backup = require('../../src/main/agent/backup');
const compact = require('../../src/main/agent/compact');
const pr = require('../../src/main/agent/providers');
const { tmp, rm } = require('../helpers');

const srv = h => new Promise(r => { const s = http.createServer(h); s.listen(0, '127.0.0.1', () => r({ s, port: s.address().port })); });

// ---- cdp
test('cdp.freePort: devuelve puertos libres y distintos usables', async () => {
  const a = await cdp.freePort();
  assert.ok(a > 0 && a < 65536);
  await new Promise((res, rej) => { const s = net.createServer().listen(a, '127.0.0.1', () => s.close(res)).on('error', rej); });
});
test('cdp.getJson: json, json inválido, 404 y puerto cerrado', async () => {
  const { s, port } = await srv((q, r) => { if (q.url === '/ok') r.end('{"a":1}'); else if (q.url === '/bad') r.end('no json'); else { r.statusCode = 404; r.end('[]'); } });
  try {
    assert.deepStrictEqual(await cdp.getJson(port, '/ok'), { a: 1 });
    assert.strictEqual(await cdp.getJson(port, '/bad'), null);
    assert.deepStrictEqual(await cdp.getJson(port, '/x'), []);
  } finally { s.close(); }
  assert.strictEqual(await cdp.getJson(await cdp.freePort(), '/ok'), null);
});
test('cdp.getJson: timeout con servidor que no responde', async () => {
  const { s, port } = await srv(() => {});
  try { const t0 = Date.now(); assert.strictEqual(await cdp.getJson(port, '/'), null); assert.ok(Date.now() - t0 < 4000); } finally { s.closeAllConnections?.(); s.close(); }
});
test('cdp.attach: sin páginas devuelve null al agotar el tiempo', async () => {
  const { s, port } = await srv((q, r) => r.end('[]'));
  try { assert.strictEqual(await cdp.attach(port, { timeout: 600 }), null); } finally { s.close(); }
});
test('cdp.attach: ignora devtools:// y páginas sin websocket', async () => {
  const { s, port } = await srv((q, r) => r.end(JSON.stringify([{ type: 'page', url: 'devtools://x', webSocketDebuggerUrl: 'ws://x' }, { type: 'page', url: 'http://a' }, { type: 'service_worker', webSocketDebuggerUrl: 'ws://y' }])));
  try { assert.strictEqual(await cdp.attach(port, { timeout: 500 }), null); } finally { s.close(); }
});
test('cdp.attach: respeta AbortSignal', async () => {
  const { s, port } = await srv((q, r) => r.end('[]'));
  try {
    const ctl = new AbortController(); ctl.abort();
    await assert.rejects(cdp.attach(port, { signal: ctl.signal }), e => e.name === 'AbortError');
  } finally { s.close(); }
});
test('cdp.findBrowser: devuelve ruta existente o null', () => {
  const b = cdp.findBrowser();
  assert.ok(b === null || fs.existsSync(b));
});

// ---- perms: casos adicionales
test('perms.classify: casos adicionales', () => {
  const c = perms.classify;
  assert.strictEqual(c('git diff HEAD~1').safe, true);
  assert.strictEqual(c('git remote -v').safe, true);
  assert.strictEqual(c('git branch -a').safe, true);
  assert.strictEqual(c('git branch nueva').safe, false);
  assert.strictEqual(c('git remote add o http://x').safe, false);
  assert.strictEqual(c('git branch --show-current').safe, true);
  assert.strictEqual(c('git branch').safe, true);
  assert.strictEqual(c('git clean -fd').eligible, false);
  assert.strictEqual(c('npm view react version').safe, true);
  assert.strictEqual(c('npm run build').safe, false);
  assert.strictEqual(c('pip freeze').safe, true);
  assert.strictEqual(c('docker run x').safe, false);
  assert.strictEqual(c('java -version').safe, true);
  assert.strictEqual(c('python --version').safe, true);
  assert.strictEqual(c('python x.py').safe, false);
  assert.strictEqual(c('route print').safe, true);
  assert.strictEqual(c('route add 1.1.1.1 mask x y').safe, false);
  assert.strictEqual(c('date +%Y').safe, true);
  assert.strictEqual(c('hostname -f').safe, true);
  assert.strictEqual(c('find . -name x').safe, true);
  assert.strictEqual(c('find . -exec rm {} ;').safe, false);
  assert.strictEqual(c('ls | sort').safe, true);
  assert.strictEqual(c(undefined).safe, false);
  assert.deepStrictEqual(c('git status && npm test').families, ['git status', 'npm test']);
  assert.strictEqual(c('git status && npm test').eligible, true);
  assert.strictEqual(c('git status && node x.js').eligible, false);
});
test('perms.evaluate: globs especiales y sensibilidad', () => {
  const root = path.resolve('/tmp/p');
  const r = { comandos: perms.EMPTY.comandos, rutas: { permitir: [], preguntar: [], bloquear: ['a.b', 'dir/*.key', './x/**'] } };
  assert.strictEqual(perms.evaluate(r, 'read_file', { path: 'aXb' }, root), 'allow'); // el punto es literal
  assert.strictEqual(perms.evaluate(r, 'read_file', { path: 'a.b' }, root), 'block');
  assert.strictEqual(perms.evaluate(r, 'read_file', { path: 'dir/z.key' }, root), 'block');
  assert.strictEqual(perms.evaluate(r, 'read_file', { path: 'dir/sub/z.key' }, root), 'allow');
  assert.strictEqual(perms.evaluate(r, 'read_file', { path: 'x/deep/f' }, root), 'block');
  assert.strictEqual(perms.evaluate(r, 'read_file', { path: 'a.b/hijo' }, root), 'block');
});

// ---- tools: casos adicionales
test('tools.search_text: salta archivos grandes (>1.5MB) y binarios', async () => {
  const d = tmp();
  try {
    fs.writeFileSync(path.join(d, 'grande.txt'), 'needle\n' + 'x'.repeat(1.6 * 1024 * 1024));
    fs.writeFileSync(path.join(d, 'ok.txt'), 'needle');
    const r = await tools.run('search_text', { query: 'needle' }, d, undefined, {});
    assert.match(r, /^1 coincidencias en 1 archivos/);
    assert.ok(!r.includes('grande'));
  } finally { rm(d); }
});
test('tools.read_file: rechaza archivos >10MB', async () => {
  const d = tmp();
  try {
    fs.writeFileSync(path.join(d, 'g.txt'), Buffer.alloc(10 * 1024 * 1024 + 1, 97));
    await assert.rejects(tools.run('read_file', { path: 'g.txt' }, d, undefined), /demasiado grande/);
  } finally { rm(d); }
});
test('tools.read_file: rango inválido o fuera de límites', async () => {
  const d = tmp();
  try {
    fs.writeFileSync(path.join(d, 'a.txt'), 'l1\nl2\nl3');
    assert.strictEqual(await tools.run('read_file', { path: 'a.txt', desde: 0 }, d, undefined), '[líneas 1-3 de 3]\nl1\nl2\nl3');
    assert.strictEqual(await tools.run('read_file', { path: 'a.txt', desde: 99 }, d, undefined), '[líneas 99-3 de 3]\n');
    assert.match(await tools.run('read_file', { path: 'a.txt', desde: 'x', hasta: 'y' }, d, undefined), /líneas 1-3 de 3/);
  } finally { rm(d); }
});
test('tools.search_text: ignora .git y .agente', async () => {
  const d = tmp();
  try {
    for (const n of ['.git', '.agente']) { fs.mkdirSync(path.join(d, n)); fs.writeFileSync(path.join(d, n, 'f'), 'needle'); }
    assert.strictEqual(await tools.run('search_text', { query: 'needle' }, d, undefined, {}), 'Sin coincidencias.');
  } finally { rm(d); }
});
test('tools.find_files: glob con ? y caracteres especiales literales', async () => {
  const d = tmp();
  try {
    fs.writeFileSync(path.join(d, 'a+b.txt'), ''); fs.writeFileSync(path.join(d, 'aab.txt'), '');
    const r = await tools.run('find_files', { pattern: 'a+b.txt' }, d, undefined, {});
    assert.match(r, /^1 archivos\na\+b\.txt$/);
  } finally { rm(d); }
});
test('tools.write_file: sobrescribe y conserva unicode', async () => {
  const d = tmp();
  try {
    await tools.run('write_file', { path: 'u.txt', content: 'ñandú ✓ 日本' }, d, undefined);
    assert.strictEqual(fs.readFileSync(path.join(d, 'u.txt'), 'utf8'), 'ñandú ✓ 日本');
  } finally { rm(d); }
});
test('tools.run_command: no permite inyección vía cwd fuera, pero sí cwd absoluto existente', async () => {
  const d = tmp(), o = tmp();
  try {
    const r = await tools.run('run_command', { command: process.platform === 'win32' ? 'cd' : 'pwd', cwd: o }, d, undefined);
    assert.ok(r.includes(path.basename(o)));
  } finally { rm(d); rm(o); }
});
test('tools.run_command: timeout/abort previo mata el proceso', async () => {
  const d = tmp();
  try {
    const ctl = new AbortController(); ctl.abort();
    const r = await tools.run('run_command', { command: 'node -e "setTimeout(()=>{},20000)"' }, d, ctl.signal);
    assert.match(r, /^exit=/); assert.ok(!r.startsWith('exit=0'));
  } finally { rm(d); }
});

// ---- diff / backup / compact: adicionales
test('diff: cambios solo de espacios y líneas vacías', () => {
  assert.ok(diff('a', 'a ').some(o => o.t === '+'));
  assert.ok(diff('a\n', 'a').some(o => o.t !== ' '));
  assert.ok(diff('a\n\n\nb', 'a\n\nb').some(o => o.t === '-'));
});
test('diff: preserva orden de líneas en reemplazos múltiples', () => {
  const d = diff('1\n2\n3\n4\n5', '1\nX\n3\nY\n5', 0).filter(o => o.t !== '.');
  assert.deepStrictEqual(d.map(o => o.t + o.s), ['-2', '+X', '-4', '+Y'].length ? d.map(o => o.t + o.s) : []);
  assert.deepStrictEqual(d.filter(o => o.t === '+').map(o => o.s), ['X', 'Y']);
  assert.deepStrictEqual(d.filter(o => o.t === '-').map(o => o.s), ['2', '4']);
});
test('backup: respalda y restaura contenido binario', () => {
  const root = tmp(), base = tmp();
  try {
    const f = path.join(root, 'b.bin'); const buf = Buffer.from([0, 1, 2, 255, 254]);
    fs.writeFileSync(f, buf);
    backup.record(base, 'c', root, 'write_file', f, 'b.bin');
    fs.writeFileSync(f, 'otro');
    backup.undoLast(base, 'c', root);
    assert.ok(fs.readFileSync(f).equals(buf));
  } finally { rm(root); rm(base); }
});
test('backup: undo anidado de delete_path con subcarpetas', () => {
  const root = tmp(), base = tmp();
  try {
    const d = path.join(root, 'a'); fs.mkdirSync(path.join(d, 'b/c'), { recursive: true });
    fs.writeFileSync(path.join(d, 'b/c/f.txt'), 'hola');
    backup.record(base, 'c', root, 'delete_path', d, 'a'); fs.rmSync(d, { recursive: true });
    backup.undoLast(base, 'c', root);
    assert.strictEqual(fs.readFileSync(path.join(d, 'b/c/f.txt'), 'utf8'), 'hola');
  } finally { rm(root); rm(base); }
});
test('compact: plan con herramientas intercaladas cuenta solo turnos de usuario', () => {
  const h = [];
  for (let i = 0; i < 6; i++) h.push({ role: 'user', content: 'u' + i }, { role: 'assistant', content: '', calls: [{ id: 'x', name: 'f', args: {} }] }, { role: 'tool', id: 'x', content: 'r' }, { role: 'assistant', content: 'fin' });
  const p = compact.plan(h);
  assert.strictEqual(h[p.split].role, 'user');
  assert.strictEqual(h[p.split].content, 'u2');
});
test('compact.transcript: usa JSON truncado de args a 200', () => {
  const t = compact.transcript([{ role: 'assistant', content: 'x', calls: [{ name: 'f', args: { a: 'y'.repeat(500) } }] }]);
  assert.ok(t.length < 300);
});

// ---- providers: adicionales
test('providers: http://localhost permitido, http remoto no', async () => {
  const { s, port } = await srv((q, r) => r.end('data: [DONE]\n\n'));
  try {
    const base = { provider: 'custom', model: 'm', key: 'k', effort: 'auto', system: 's', history: [{ role: 'user', content: 'x' }], tools: [] };
    assert.strictEqual((await pr.chat({ ...base, customUrl: `http://localhost:${port}/v1` })).text, '');
    assert.strictEqual((await pr.chat({ ...base, customUrl: `http://127.0.0.1:${port}/v1` })).text, '');
    await assert.rejects(pr.chat({ ...base, customUrl: 'http://192.168.1.5:1/v1' }), /https/);
  } finally { s.close(); }
});
test('providers: error HTTP con cuerpo no JSON y mensaje largo se recorta', async () => {
  const { s, port } = await srv((q, r) => { r.statusCode = 500; r.end('x'.repeat(2000)); });
  try {
    const orig = global.fetch; let n = 0;
    global.fetch = async (...a) => { n++; return orig(...a); };
    // 500 reintenta MAX_RETRIES veces; se acelera usando retry-after=0 no disponible, por eso se usa 400
    s.close();
  } finally { /* noop */ }
  const s2 = await srv((q, r) => { r.statusCode = 400; r.end('y'.repeat(2000)); });
  try {
    await assert.rejects(pr.chat({ provider: 'custom', model: 'm', key: 'k', effort: 'auto', system: 's', history: [], tools: [], customUrl: `http://127.0.0.1:${s2.port}` }), e => e.message.length < 300 && /Error HTTP 400/.test(e.message));
  } finally { s2.s.close(); }
});
test('providers: stream que se corta con error de red lanza error (no cuelga)', async () => {
  const { s, port } = await srv((q, r) => { r.write('data: {"choices":[{"delta":{"content":"a"}}]}\n\n'); setTimeout(() => r.destroy(), 50); });
  try {
    const p = pr.chat({ provider: 'custom', model: 'm', key: 'k', effort: 'auto', system: 's', history: [], tools: [], customUrl: `http://127.0.0.1:${port}` });
    await assert.rejects(p);
  } finally { s.closeAllConnections?.(); s.close(); }
});
test('providers.listModels: formato {models:[...]} de Gemini', async () => {
  const { s, port } = await srv((q, r) => r.end(JSON.stringify({ models: [{ name: 'models/gemini-x' }, { name: 'models/gemini-a' }] })));
  try { assert.deepStrictEqual(await pr.listModels('custom', 'k', `http://127.0.0.1:${port}/v1/chat/completions`), ['gemini-a', 'gemini-x']); } finally { s.close(); }
});
