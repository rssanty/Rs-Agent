const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const mcp = require('../../src/main/mcp/client');
const mentions = require('../../src/main/services/mentions');

const SERVER = path.join(__dirname, '..', 'fixtures', 'mcp-server.js');
const cfg = (id, name, extra = {}) => ({ id, name, type: 'stdio', command: process.execPath, args: [SERVER], enabled: true, ...extra });

test('MCP: conecta, lista herramientas y las expone con prefijo', async () => {
  try {
    await mcp.load([cfg('a', 'fx')]);
    const st = mcp.status().find(s => s.id === 'a');
    assert.strictEqual(st.status, 'ready');
    assert.deepStrictEqual(st.tools, ['suma', 'falla', 'eco']);
    assert.deepStrictEqual(mcp.defs().map(d => d.name), ['mcp__fx__suma', 'mcp__fx__falla', 'mcp__fx__eco']);
    assert.ok(mcp.isTool('mcp__fx__suma') && !mcp.isTool('read_file'));
    assert.deepStrictEqual(mcp.label('mcp__fx__suma'), { server: 'fx', tool: 'suma' });
    assert.strictEqual(mcp.find('mcp__fx__suma').parameters.type, 'object');
  } finally { mcp.shutdown(); }
});

test('MCP: ejecuta herramientas, propaga errores y respeta "sin preguntar"', async () => {
  try {
    await mcp.load([cfg('a', 'fx', { auto: true }), cfg('b', 'otro')]);
    assert.strictEqual(await mcp.run('mcp__fx__suma', { a: 2, b: 3 }), '5');
    await assert.rejects(() => mcp.run('mcp__fx__falla', {}), /boom/);
    assert.strictEqual(mcp.autoApprove('mcp__fx__suma'), true);
    assert.strictEqual(mcp.autoApprove('mcp__otro__suma'), false);
    await assert.rejects(() => mcp.run('mcp__nada__x', {}), /no disponible/i);
  } finally { mcp.shutdown(); }
});

test('MCP: un servidor que no arranca queda en error sin afectar a los demás', async () => {
  try {
    await mcp.load([cfg('a', 'fx'), { id: 'z', name: 'roto', type: 'stdio', command: 'comando-que-no-existe-xyz', args: [], enabled: true }]);
    const by = Object.fromEntries(mcp.status().map(s => [s.id, s.status]));
    assert.deepStrictEqual(by, { a: 'ready', z: 'error' });
    assert.ok(mcp.defs().length === 3);
  } finally { mcp.shutdown(); }
});

test('Menciones: #herramienta se resuelve a su nombre MCP', async () => {
  try {
    await mcp.load([cfg('a', 'fx')]);
    assert.deepStrictEqual(mentions.list().map(i => i.mention), ['suma', 'falla', 'eco']);
    assert.deepStrictEqual(mentions.resolve('usa #suma para sumar'), ['mcp__fx__suma']);
    assert.deepStrictEqual(mentions.resolve('#eco, luego #SUMA.'), ['mcp__fx__eco', 'mcp__fx__suma']);
    assert.deepStrictEqual(mentions.resolve('sin menciones o #inexistente o correo a#suma'), []);
    assert.deepStrictEqual(mentions.resolve('#fx.eco'), ['mcp__fx__eco']);
  } finally { mcp.shutdown(); }
});

test('Menciones: si dos servidores repiten el nombre, se distingue con servidor.herramienta', async () => {
  try {
    await mcp.load([cfg('a', 'uno'), cfg('b', 'dos')]);
    const m = mentions.list().filter(i => i.slug === 'suma').map(i => i.mention).sort();
    assert.deepStrictEqual(m, ['dos.suma', 'uno.suma']);
    assert.deepStrictEqual(mentions.resolve('#uno.suma'), ['mcp__uno__suma']);
    assert.deepStrictEqual(mentions.resolve('#dos:suma'), ['mcp__dos__suma']);
    assert.strictEqual(mentions.resolve('#suma').length, 2);
  } finally { mcp.shutdown(); }
});
