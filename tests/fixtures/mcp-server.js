'use strict';
// Servidor MCP mínimo por stdio para las pruebas (JSON-RPC por líneas).
const rl = require('readline').createInterface({ input: process.stdin });
const send = m => process.stdout.write(JSON.stringify(m) + '\n');
const text = t => ({ content: [{ type: 'text', text: t }] });

rl.on('line', line => {
  const m = JSON.parse(line);
  if (m.id == null) return;
  const reply = result => send({ jsonrpc: '2.0', id: m.id, result });
  if (m.method === 'initialize') return reply({ protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } });
  if (m.method === 'tools/list') {
    return reply({ tools: [
      { name: 'suma', description: 'Suma dos números', inputSchema: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } }, required: ['a', 'b'] } },
      { name: 'falla', description: 'Siempre devuelve error', inputSchema: { type: 'object' } },
      { name: 'eco', description: 'Devuelve el texto', inputSchema: { type: 'object', properties: { t: { type: 'string' } } } }
    ] });
  }
  if (m.method === 'tools/call') {
    const { name, arguments: a } = m.params;
    if (name === 'suma') return reply(text(String(a.a + a.b)));
    if (name === 'eco') return reply(text('eco:' + a.t));
    return reply({ isError: true, ...text('boom') });
  }
  send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'no soportado' } });
});
