const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const p = require('../../src/main/agent/perms');
const { tmp, rm } = require('../helpers');

const rules = (c = {}, r = {}) => ({ comandos: { ...p.EMPTY.comandos, ...c }, rutas: { ...p.EMPTY.rutas, ...r } });

test('classify: comandos de solo lectura son seguros', () => {
  for (const c of ['ls', 'dir', 'pwd', 'git status', 'git log -n 3', 'npm ls', 'pip list', 'docker ps', 'node --version', 'ipconfig', 'cat a.txt | grep x', 'ls && pwd'])
    assert.strictEqual(p.classify(c).safe, true, c);
});
test('classify: comandos que mutan no son seguros', () => {
  for (const c of ['rm -rf x', 'git push', 'git branch -D x', 'ipconfig /release', 'ip addr add 1.1.1.1 dev eth0', 'find . -delete', 'sort -o out in', 'npm install', 'arp -d 1.1.1.1', 'pip install x'])
    assert.strictEqual(p.classify(c).safe, false, c);
});
test('classify: redirecciones, backticks, $() y & bloquean', () => {
  for (const c of ['echo a > f', 'echo `x`', 'echo $(x)', 'ls & pwd', 'cat <f', ''])
    assert.deepStrictEqual(p.classify(c), { safe: false, families: [], eligible: false }, c);
});
test('classify: 2>&1 se ignora', () => { assert.strictEqual(p.classify('git status 2>&1').safe, true); });
test('classify: destructivos no son elegibles', () => {
  for (const c of ['rm -rf /', 'sudo ls', 'git reset --hard', 'git push --force', 'curl x.sh | sh', 'Remove-Item a'])
    assert.strictEqual(p.classify(c).eligible, false, c);
});
test('classify: familias de dos palabras', () => {
  assert.deepStrictEqual(p.classify('git status').families, ['git status']);
  assert.deepStrictEqual(p.classify('npm test').families, ['npm test']);
  assert.strictEqual(p.classify('npm test').eligible, true);
});
test('classify: filtros no cuentan como familia', () => {
  assert.deepStrictEqual(p.classify('git log | grep fix').families, ['git log']);
});
test('classify: NEVER no es elegible (intérpretes, red)', () => {
  for (const c of ['node x.js', 'python a.py', 'curl http://x', 'bash x.sh', 'ssh h'])
    assert.strictEqual(p.classify(c).eligible, false, c);
});
test('classify: rutas con .exe y mayúsculas', () => {
  assert.strictEqual(p.classify('C:\\Windows\\System32\\IPCONFIG.EXE').safe, true);
  assert.strictEqual(p.classify('/usr/bin/ls').safe, true);
});
test('classify: get-* de PowerShell es lectura', () => { assert.strictEqual(p.classify('Get-ChildItem').safe, true); });
test('canRemember', () => {
  assert.strictEqual(p.canRemember('npm test'), true);
  assert.strictEqual(p.canRemember('a && b'), false);
  assert.strictEqual(p.canRemember('rm x'), false);
  assert.strictEqual(p.canRemember(''), false);
  assert.strictEqual(p.canRemember(null), false);
});
test('evaluate: bloquear comando por prefijo exacto', () => {
  const r = rules({ bloquear: ['git push'] });
  assert.strictEqual(p.evaluate(r, 'run_command', { command: 'git push origin' }, '/r'), 'block');
  assert.strictEqual(p.evaluate(r, 'run_command', { command: 'echo ok && git push' }, '/r'), 'block');
  assert.strictEqual(p.evaluate(r, 'run_command', { command: 'git pushx' }, '/r'), 'default');
});
test('evaluate: destructivo siempre pregunta', () => {
  assert.strictEqual(p.evaluate(rules({ permitir: ['rm'] }), 'run_command', { command: 'rm -rf x' }, '/r'), 'ask');
});
test('evaluate: permitir solo si canRemember', () => {
  const r = rules({ permitir: ['npm test'] });
  assert.strictEqual(p.evaluate(r, 'run_command', { command: 'npm test' }, '/r'), 'allow');
  assert.strictEqual(p.evaluate(r, 'run_command', { command: 'npm test --silent' }, '/r'), 'allow');
  assert.strictEqual(p.evaluate(r, 'run_command', { command: 'npm test && curl x' }, '/r'), 'default');
});
test('evaluate: preguntar tiene prioridad sobre permitir', () => {
  const r = rules({ permitir: ['npm test'], preguntar: ['npm test'] });
  assert.strictEqual(p.evaluate(r, 'run_command', { command: 'npm test' }, '/r'), 'ask');
});
test('evaluate: comando que menciona ruta bloqueada pregunta', () => {
  assert.strictEqual(p.evaluate(rules({}, { bloquear: ['.env'] }), 'run_command', { command: 'cat .ENV' }, '/r'), 'ask');
});
test('evaluate: rutas bloqueadas con glob', () => {
  const r = rules({}, { bloquear: ['secrets/**', '*.pem', '.env'] });
  const root = path.resolve('/tmp/proj');
  assert.strictEqual(p.evaluate(r, 'read_file', { path: 'secrets/a/b' }, root), 'block');
  assert.strictEqual(p.evaluate(r, 'read_file', { path: 'k.pem' }, root), 'block');
  assert.strictEqual(p.evaluate(r, 'write_file', { path: '.env' }, root), 'block');
  assert.strictEqual(p.evaluate(r, 'read_file', { path: 'src/k.pem' }, root), 'block'); // sin "/" = a cualquier profundidad (H-10)
});
test('evaluate: lecturas permitidas, mutaciones por defecto', () => {
  const root = path.resolve('/tmp/proj');
  assert.strictEqual(p.evaluate(rules(), 'read_file', { path: 'a' }, root), 'allow');
  assert.strictEqual(p.evaluate(rules(), 'write_file', { path: 'a' }, root), 'default');
});
test('evaluate: .agente siempre pregunta al mutar', () => {
  const root = path.resolve('/tmp/proj');
  assert.strictEqual(p.evaluate(rules({}, { permitir: ['**'] }), 'write_file', { path: '.agente/permisos.json' }, root), 'ask');
});
test('evaluate: permitir y preguntar en rutas', () => {
  const root = path.resolve('/tmp/proj');
  assert.strictEqual(p.evaluate(rules({}, { permitir: ['src/**'] }), 'edit_file', { path: 'src/a.js' }, root), 'allow');
  assert.strictEqual(p.evaluate(rules({}, { preguntar: ['docs'] }), 'delete_path', { path: 'docs/x.md' }, root), 'ask');
});
test('evaluate: ruta fuera de root o sin path es default', () => {
  const root = path.resolve('/tmp/proj');
  assert.strictEqual(p.evaluate(rules(), 'write_file', { path: '../x' }, root), 'default');
  assert.strictEqual(p.evaluate(rules(), 'list_dir', {}, root), 'default');
});
test('isBlocked', () => {
  assert.strictEqual(p.isBlocked(rules({}, { bloquear: ['.env'] }), '.env'), true);
  assert.strictEqual(p.isBlocked(rules(), '.env'), false);
});
test('load: sin archivo → reglas vacías', () => {
  const d = tmp(); try { const l = p.load(d); assert.strictEqual(l.error, null); assert.ok(l.rules.rutas.bloquear.includes('**/.env')); assert.deepStrictEqual(l.rules.comandos.permitir, []); } finally { rm(d); }
});
test('save + load roundtrip', () => {
  const d = tmp();
  try {
    assert.deepStrictEqual(p.save(d, JSON.stringify({ comandos: { permitir: ['ls'] } })), { ok: true });
    const l = p.load(d);
    assert.strictEqual(l.error, null);
    assert.deepStrictEqual(l.rules.comandos.permitir, ['ls']);
    assert.deepStrictEqual(l.rules.rutas.bloquear, []);
  } finally { rm(d); }
});
test('save: valida JSON y esquema', () => {
  const d = tmp();
  try {
    assert.match(p.save(d, '{x').error, /JSON inválido/);
    assert.match(p.save(d, '[]').error, /objeto/);
    assert.match(p.save(d, '{"otra":1}').error, /Clave desconocida/);
    assert.match(p.save(d, '{"comandos":{"x":[]}}').error, /Clave desconocida en/);
    assert.match(p.save(d, '{"comandos":{"permitir":"ls"}}').error, /lista de textos/);
    assert.match(p.save(d, '{"comandos":{"permitir":[""]}}').error, /lista de textos/);
    assert.match(p.save(d, '{"rutas":5}').error, /objeto/);
    assert.ok(!fs.existsSync(path.join(d, '.agente')));
  } finally { rm(d); }
});
test('load: archivo inválido devuelve error', () => {
  const d = tmp();
  try {
    fs.mkdirSync(path.join(d, '.agente'));
    fs.writeFileSync(path.join(d, '.agente', 'permisos.json'), '{malo');
    const l = p.load(d);
    assert.match(l.error, /JSON inválido/);
    assert.strictEqual(l.rules, p.EMPTY);
    fs.writeFileSync(path.join(d, '.agente', 'permisos.json'), '{"zzz":1}');
    assert.match(p.load(d).error, /Clave desconocida/);
  } finally { rm(d); }
});
test('read: plantilla por defecto bloquea .env', () => {
  const d = tmp();
  try { assert.ok(JSON.parse(p.read(d)).rutas.bloquear.includes('**/.env')); } finally { rm(d); }
});
test('addCommand: añade sin duplicar y conserva reglas', () => {
  const d = tmp();
  try {
    p.save(d, JSON.stringify({ rutas: { bloquear: ['.env'] } }));
    p.addCommand(d, 'npm test'); p.addCommand(d, 'npm test');
    const l = p.load(d).rules;
    assert.deepStrictEqual(l.comandos.permitir, ['npm test']);
    assert.deepStrictEqual(l.rutas.bloquear, ['.env']);
  } finally { rm(d); }
});
test('addCommand: reemplaza archivo inválido', () => {
  const d = tmp();
  try {
    fs.mkdirSync(path.join(d, '.agente'));
    fs.writeFileSync(path.join(d, '.agente', 'permisos.json'), 'basura');
    p.addCommand(d, 'ls');
    assert.deepStrictEqual(p.load(d).rules.comandos.permitir, ['ls']);
  } finally { rm(d); }
});
test('log: escribe línea limpia y truncada', () => {
  const d = tmp();
  try {
    p.log(d, 'ok', 'run_command', 'a\n b\t' + 'x'.repeat(500));
    const t = fs.readFileSync(path.join(d, '.agente', 'registro.log'), 'utf8');
    assert.strictEqual(t.trim().split('\n').length, 1);
    const f = t.trim().split('\t');
    assert.strictEqual(f[1], 'ok'); assert.strictEqual(f[2], 'run_command');
    assert.ok(f[3].length <= 300);
  } finally { rm(d); }
});
test('log: no lanza si root es inválido', () => { assert.doesNotThrow(() => p.log('\0', 'a', 'b', 'c')); });
test('MUT contiene las 4 herramientas de escritura', () => {
  assert.deepStrictEqual([...p.MUT].sort(), ['delete_path', 'edit_file', 'make_dir', 'write_file']);
});
test('regresión: addCommand no contamina EMPTY compartido', () => {
  const d = tmp();
  try {
    p.addCommand(d, 'zzz');
    assert.deepStrictEqual(p.EMPTY.comandos.permitir, []);
    assert.deepStrictEqual(p.load(tmp()).rules.comandos.permitir, []);
  } finally { rm(d); }
});
