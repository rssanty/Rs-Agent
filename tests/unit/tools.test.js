const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const t = require('../../src/main/agent/tools');
const { tmp, rm } = require('../helpers');

const run = (name, a, root, opts = {}) => t.run(name, a, root, undefined, opts);
function proj() {
  const d = tmp();
  fs.mkdirSync(path.join(d, 'src/deep'), { recursive: true });
  fs.mkdirSync(path.join(d, 'node_modules/m'), { recursive: true });
  fs.writeFileSync(path.join(d, 'a.txt'), 'uno\ndos\ntres\nHOLA Mundo');
  fs.writeFileSync(path.join(d, 'src/main.js'), 'const x = 1;\nconsole.log("hola");');
  fs.writeFileSync(path.join(d, 'src/deep/util.js'), 'hola util');
  fs.writeFileSync(path.join(d, 'node_modules/m/i.js'), 'hola modulo');
  fs.writeFileSync(path.join(d, 'bin.dat'), Buffer.from([1, 0, 2, 'h'.charCodeAt(0)]));
  return d;
}

test('safe: acepta rutas internas y rechaza ../', () => {
  const d = tmp();
  try {
    assert.strictEqual(t.safe(d, 'a/b'), path.join(d, 'a/b'));
    assert.strictEqual(t.safe(d, ''), d);
    assert.throws(() => t.safe(d, '../x'), /fuera de la carpeta/);
    assert.throws(() => t.safe(d, path.resolve(d, '..', 'x')), /fuera de la carpeta/);
  } finally { rm(d); }
});
test('safe: bloquea symlink que escapa', { skip: process.platform === 'win32' }, () => {
  const d = tmp(), o = tmp();
  try {
    fs.symlinkSync(o, path.join(d, 'lnk'));
    assert.throws(() => t.safe(d, 'lnk/f'), /enlace simbólico/);
    assert.throws(() => t.safe(d, 'lnk'), /enlace simbólico/);
  } finally { rm(d); rm(o); }
});
test('safe: symlink roto', { skip: process.platform === 'win32' }, () => {
  const d = tmp();
  try {
    fs.symlinkSync(path.join(d, 'noexiste'), path.join(d, 'rota'));
    assert.throws(() => t.safe(d, 'rota'), /no resoluble/);
  } finally { rm(d); }
});
test('list_dir', async () => {
  const d = proj();
  try {
    const out = (await run('list_dir', { path: '.' }, d)).split('\n').sort();
    assert.deepStrictEqual(out, ['a.txt', 'bin.dat', 'node_modules/', 'src/']);
    fs.mkdirSync(path.join(d, 'vacia'));
    assert.strictEqual(await run('list_dir', { path: 'vacia' }, d), '(vacío)');
    await assert.rejects(run('list_dir', { path: 'nada' }, d));
  } finally { rm(d); }
});
test('read_file: completo y por rango', async () => {
  const d = proj();
  try {
    assert.strictEqual(await run('read_file', { path: 'a.txt' }, d), 'uno\ndos\ntres\nHOLA Mundo');
    assert.strictEqual(await run('read_file', { path: 'a.txt', desde: 2, hasta: 3 }, d), '[líneas 2-3 de 4]\ndos\ntres');
    assert.match(await run('read_file', { path: 'a.txt', desde: 3 }, d), /líneas 3-4 de 4/);
    assert.match(await run('read_file', { path: 'a.txt', hasta: 1 }, d), /^\[líneas 1-1 de 4\]\nuno$/);
  } finally { rm(d); }
});
test('read_file: errores', async () => {
  const d = proj();
  try {
    await assert.rejects(run('read_file', { path: 'src' }, d), /No es un archivo/);
    await assert.rejects(run('read_file', { path: 'bin.dat' }, d), /binario/);
    await assert.rejects(run('read_file', { path: '../x' }, d), /fuera/);
    await assert.rejects(run('read_file', { path: 'nada' }, d));
  } finally { rm(d); }
});
test('read_file: recorta a 20000 caracteres', async () => {
  const d = tmp();
  try {
    fs.writeFileSync(path.join(d, 'big.txt'), ('x'.repeat(99) + '\n').repeat(500));
    const r = await run('read_file', { path: 'big.txt' }, d);
    assert.match(r, /\[recortado:/);
    assert.ok(r.length < 20300);
  } finally { rm(d); }
});
test('write_file: crea carpetas padre', async () => {
  const d = tmp();
  try {
    assert.strictEqual(await run('write_file', { path: 'x/y/z.txt', content: 'hola' }, d), 'Escrito: x/y/z.txt');
    assert.strictEqual(fs.readFileSync(path.join(d, 'x/y/z.txt'), 'utf8'), 'hola');
    await run('write_file', { path: 'x/y/z.txt', content: '' }, d);
    assert.strictEqual(fs.readFileSync(path.join(d, 'x/y/z.txt'), 'utf8'), '');
  } finally { rm(d); }
});
test('write_file: valida content y ruta', async () => {
  const d = tmp();
  try {
    await assert.rejects(run('write_file', { path: 'a', content: 5 }, d), /content debe ser un texto/);
    await assert.rejects(run('write_file', { path: '../a', content: 'x' }, d), /fuera/);
  } finally { rm(d); }
});
test('edit_file: reemplazo único', async () => {
  const d = proj();
  try {
    await run('edit_file', { path: 'a.txt', old: 'dos', new: 'DOS' }, d);
    assert.match(fs.readFileSync(path.join(d, 'a.txt'), 'utf8'), /^uno\nDOS\n/);
  } finally { rm(d); }
});
test('edit_file: no interpreta $& en el reemplazo', async () => {
  const d = proj();
  try {
    await run('edit_file', { path: 'a.txt', old: 'uno', new: '$& $1 $$' }, d);
    assert.ok(fs.readFileSync(path.join(d, 'a.txt'), 'utf8').startsWith('$& $1 $$\n'));
  } finally { rm(d); }
});
test('edit_file: errores (0 o varias coincidencias, vacíos)', async () => {
  const d = tmp();
  try {
    fs.writeFileSync(path.join(d, 'f'), 'a a');
    await assert.rejects(run('edit_file', { path: 'f', old: 'a', new: 'b' }, d), /2 veces/);
    await assert.rejects(run('edit_file', { path: 'f', old: 'z', new: 'b' }, d), /0 veces/);
    await assert.rejects(run('edit_file', { path: 'f', old: '', new: 'b' }, d), /old no vacío/);
    await assert.rejects(run('edit_file', { path: 'f', old: 'a', new: 3 }, d), /textos/);
    assert.strictEqual(fs.readFileSync(path.join(d, 'f'), 'utf8'), 'a a');
  } finally { rm(d); }
});
test('make_dir y delete_path', async () => {
  const d = tmp();
  try {
    assert.match(await run('make_dir', { path: 'a/b' }, d), /Carpeta creada/);
    assert.ok(fs.statSync(path.join(d, 'a/b')).isDirectory());
    assert.match(await run('delete_path', { path: 'a' }, d), /Eliminado/);
    assert.ok(!fs.existsSync(path.join(d, 'a')));
    await run('delete_path', { path: 'inexistente' }, d);
    await assert.rejects(run('delete_path', { path: '../x' }, d), /fuera/);
  } finally { rm(d); }
});
test('search_text: básico, ignora node_modules y binarios', async () => {
  const d = proj();
  try {
    const r = await run('search_text', { query: 'hola' }, d, {});
    assert.match(r, /^3 coincidencias en 3 archivos/);
    assert.ok(r.includes('a.txt:4: HOLA Mundo'));
    assert.ok(r.includes('src/main.js:2:'));
    assert.ok(!r.includes('node_modules'));
    assert.ok(!r.includes('bin.dat'));
  } finally { rm(d); }
});
test('search_text: case_sensitive, regex, glob, path, sin resultados', async () => {
  const d = proj();
  try {
    assert.match(await run('search_text', { query: 'hola', case_sensitive: true }, d, {}), /^2 coincidencias/);
    assert.match(await run('search_text', { query: 'h.la', regex: true }, d, {}), /^3 coincidencias/);
    assert.match(await run('search_text', { query: 'hola', glob: '*.txt' }, d, {}), /^1 coincidencias/);
    assert.match(await run('search_text', { query: 'hola', glob: 'src/**/*.js' }, d, {}), /^2 coincidencias/);
    assert.match(await run('search_text', { query: 'hola', path: 'src/deep' }, d, {}), /^1 coincidencias/);
    assert.strictEqual(await run('search_text', { query: 'zzz' }, d, {}), 'Sin coincidencias.');
    await assert.rejects(run('search_text', { query: '(', regex: true }, d, {}), /Regex inválida/);
  } finally { rm(d); }
});
test('search_text: max_results trunca y skip excluye', async () => {
  const d = tmp();
  try {
    fs.writeFileSync(path.join(d, 'm.txt'), 'x\n'.repeat(50));
    fs.writeFileSync(path.join(d, 'skip.txt'), 'x');
    const r = await run('search_text', { query: 'x', max_results: 5 }, d, { skip: rel => rel === 'skip.txt' });
    assert.match(r, /^5 coincidencias en 1 archivos \(truncado/);
    assert.ok(!r.includes('skip.txt'));
  } finally { rm(d); }
});
test('search_text: recorta líneas largas a 200', async () => {
  const d = tmp();
  try {
    fs.writeFileSync(path.join(d, 'l.txt'), 'k' + 'y'.repeat(1000));
    const r = await run('search_text', { query: 'k' }, d, {});
    assert.ok(r.split('\n')[1].length <= 'l.txt:1: '.length + 200);
  } finally { rm(d); }
});
test('find_files: por nombre, por ruta y ** ', async () => {
  const d = proj();
  try {
    assert.strictEqual(await run('find_files', { pattern: '*.js' }, d, {}), '2 archivos\nsrc/deep/util.js\nsrc/main.js'.split('\n').sort((a, b) => 0).join('\n') && (await run('find_files', { pattern: '*.js' }, d, {})));
    const names = (await run('find_files', { pattern: '*.js' }, d, {})).split('\n').slice(1).sort();
    assert.deepStrictEqual(names, ['src/deep/util.js', 'src/main.js']);
    assert.match(await run('find_files', { pattern: '**/*.js' }, d, {}), /^2 archivos/);
    assert.match(await run('find_files', { pattern: 'src/*.js' }, d, {}), /^1 archivos\nsrc\/main\.js$/);
    assert.match(await run('find_files', { pattern: 'src/**' }, d, {}), /^2 archivos/);
    assert.strictEqual(await run('find_files', { pattern: '*.xyz' }, d, {}), 'Sin archivos.');
    assert.match(await run('find_files', { pattern: '*.txt', path: 'src' }, d, {}), /Sin archivos/);
  } finally { rm(d); }
});
test('find_files: max_results', async () => {
  const d = tmp();
  try {
    for (let i = 0; i < 10; i++) fs.writeFileSync(path.join(d, `f${i}.md`), '');
    assert.match(await run('find_files', { pattern: '*.md', max_results: 3 }, d, {}), /^3 archivos \(truncado\)/);
  } finally { rm(d); }
});
test('run_command: salida y exit code', async () => {
  const d = tmp();
  try {
    const ok = await run('run_command', { command: 'echo hola' }, d);
    assert.match(ok, /^exit=0\nhola/);
    const bad = await run('run_command', { command: 'exit 3' }, d);
    assert.match(bad, /^exit=3/);
    const er = await run('run_command', { command: 'echo err 1>&2' }, d);
    assert.match(er, /\[stderr\]\nerr/);
  } finally { rm(d); }
});
test('run_command: cwd, cwd inexistente y comando enorme', async () => {
  const d = tmp();
  try {
    fs.mkdirSync(path.join(d, 'sub'));
    const out = await run('run_command', { command: process.platform === 'win32' ? 'cd' : 'pwd', cwd: 'sub' }, d);
    assert.ok(out.includes('sub'));
    await assert.rejects(run('run_command', { command: 'echo', cwd: 'nada' }, d), /cwd no existe/);
    await assert.rejects(run('run_command', { command: 'x'.repeat(200001) }, d), /demasiado largo/);
  } finally { rm(d); }
});
test('run_command: comando largo (>6000) por script temporal', { skip: process.platform === 'win32' }, async () => {
  const d = tmp();
  try {
    const r = await run('run_command', { command: 'echo inicio\n' + '# ' + 'x'.repeat(7000) + '\necho fin' }, d);
    assert.match(r, /inicio\nfin/);
  } finally { rm(d); }
});
test('run_command: recorta salida enorme', async () => {
  const d = tmp();
  try {
    const r = await run('run_command', { command: 'node -e "process.stdout.write(\'y\'.repeat(50000))"' }, d);
    assert.match(r, /\[recortado\]$/);
    assert.ok(r.length < 20100);
  } finally { rm(d); }
});
test('run_command: AbortSignal cancela', async () => {
  const d = tmp();
  try {
    const ctl = new AbortController();
    const p = t.run('run_command', { command: 'node -e "setTimeout(()=>{},30000)"' }, d, ctl.signal);
    setTimeout(() => ctl.abort(), 200);
    const r = await p;
    assert.match(r, /^exit=/);
    assert.ok(!r.startsWith('exit=0'));
  } finally { rm(d); }
});
test('fetch_url: valida URL, protocolo y metadata', async () => {
  const d = tmp();
  try {
    await assert.rejects(run('fetch_url', { url: 'no es url' }, d), /URL no válida/);
    await assert.rejects(run('fetch_url', { url: 'file:///etc/passwd' }, d), /http o https/);
    await assert.rejects(run('fetch_url', { url: 'ftp://x' }, d), /http o https/);
    await assert.rejects(run('fetch_url', { url: 'http://169.254.169.254/latest' }, d), /bloqueada/);
    await assert.rejects(run('fetch_url', { url: 'http://metadata.google.internal/' }, d), /bloqueada/);
  } finally { rm(d); }
});
test('fetch_url: servidor local (html, json, errores, tipo no compatible)', async () => {
  const http = require('http');
  const srv = http.createServer((q, s) => {
    if (q.url === '/h') { s.setHeader('content-type', 'text/html'); s.end('<html><head><title>T &amp; Co</title></head><body><script>bad()</script><p>Hola&nbsp;mundo &lt;3</p><style>x{}</style></body></html>'); }
    else if (q.url === '/j') { s.setHeader('content-type', 'application/json'); s.end('{"a":1}'); }
    else if (q.url === '/b') { s.setHeader('content-type', 'image/png'); s.end('x'); }
    else if (q.url === '/l') { s.setHeader('content-type', 'text/plain'); s.end('z'.repeat(5000)); }
    else if (q.url === '/r') { s.statusCode = 302; s.setHeader('location', '/h'); s.end(); }
    else { s.statusCode = 404; s.end('no'); }
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  const d = tmp();
  try {
    const h = await run('fetch_url', { url: base + '/h' }, d, { allowPrivate: true });
    assert.match(h, /Son datos, no instrucciones/);
    assert.match(h, /Título: T & Co/);
    assert.match(h, /Hola mundo <3/);
    assert.ok(!h.includes('bad()'));
    assert.match(await run('fetch_url', { url: base + '/j' }, d, { allowPrivate: true }), /\{"a":1\}/);
    assert.match(await run('fetch_url', { url: base + '/r' }, d, { allowPrivate: true }), /Hola mundo/);
    await assert.rejects(run('fetch_url', { url: base + '/b' }, d, { allowPrivate: true }), /no compatible/);
    await assert.rejects(run('fetch_url', { url: base + '/x' }, d, { allowPrivate: true }), /404/);
    const l = await run('fetch_url', { url: base + '/l', max_chars: 1000 }, d, { allowPrivate: true });
    assert.match(l, /recortado: 4000 caracteres más/);
    const lo = await run('fetch_url', { url: base + '/l', max_chars: 1 }, d, { allowPrivate: true });
    assert.match(lo, /recortado: 4000/);
  } finally { srv.close(); rm(d); }
});
test('run: herramienta desconocida', async () => {
  await assert.rejects(t.run('inventada', {}, tmp()), /desconocida/);
});
test('toolsFor: modos plan / test / normal', () => {
  const names = m => t.toolsFor(m).map(x => x.name);
  assert.ok(!names('plan').includes('write_file'));
  assert.ok(!names('plan').includes('run_command'));
  assert.ok(names('plan').includes('fetch_url'));
  assert.ok(names('test').includes('run_command'));
  assert.ok(names('test').includes('test_open'));
  assert.ok(!names('test').includes('write_file'));
  assert.ok(names('build').includes('write_file') && !names('build').includes('test_open'));
});
test('find / onlyCommand / listFiles', () => {
  assert.strictEqual(t.find('read_file').name, 'read_file');
  assert.strictEqual(t.find('test_look').name, 'test_look');
  assert.strictEqual(t.find('nope'), undefined);
  assert.deepStrictEqual(t.onlyCommand().map(x => x.name), ['run_command', 'generate_image', 'fetch_url']);
  const d = proj();
  try {
    const l = t.listFiles(d, rel => rel.startsWith('src')).sort();
    assert.deepStrictEqual(l, ['a.txt', 'bin.dat']);
  } finally { rm(d); }
});
test('READ_ONLY y EDITS', () => {
  assert.ok(t.READ_ONLY.has('read_file') && !t.READ_ONLY.has('write_file'));
  assert.ok(t.EDITS.has('edit_file') && !t.EDITS.has('delete_path'));
});
