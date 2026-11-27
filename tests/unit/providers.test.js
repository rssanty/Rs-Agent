const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const pr = require('../../src/main/agent/providers');

const sse = evs => evs.map(e => 'data: ' + (typeof e === 'string' ? e : JSON.stringify(e)) + '\n\n').join('');
function server(handler) {
  return new Promise(res => {
    const reqs = [];
    const s = http.createServer((q, r) => {
      let b = ''; q.on('data', c => b += c);
      q.on('end', () => { reqs.push({ url: q.url, headers: q.headers, body: b ? JSON.parse(b) : null }); handler(q, r, reqs.length); });
    });
    s.listen(0, '127.0.0.1', () => res({ s, reqs, url: 'http://127.0.0.1:' + s.address().port }));
  });
}
const base = { provider: 'custom', model: 'm', key: 'k', effort: 'auto', system: 'sys', history: [{ role: 'user', content: 'hola' }], tools: [] };

test('PROVIDERS: estructura válida', () => {
  for (const [id, p] of Object.entries(pr.PROVIDERS)) {
    assert.ok(p.label && p.ctx && ['openai', 'anthropic'].includes(p.format), id);
    assert.ok(Array.isArray(p.models), id);
    if (id !== 'custom') assert.match(p.url, /^https:\/\//, id);
  }
});
test('chat: URL inválida, http remoto y vacía', async () => {
  await assert.rejects(pr.chat({ ...base, customUrl: '' }), /URL del proveedor inválida/);
  await assert.rejects(pr.chat({ ...base, customUrl: 'http://example.com/x' }), /https/);
  await assert.rejects(pr.chat({ ...base, customUrl: 'ftp://localhost/x' }), /https/);
});
test('chat openai: streaming de texto y uso', async () => {
  const { s, reqs, url } = await server((q, r) => {
    r.setHeader('content-type', 'text/event-stream');
    r.end(sse([{ choices: [{ delta: { content: 'Ho' } }] }, { choices: [{ delta: { content: 'la' } }] }, { usage: { prompt_tokens: 5, completion_tokens: 2 } }, '[DONE]']));
  });
  try {
    const toks = [];
    const out = await pr.chat({ ...base, customUrl: url + '/v1/chat/completions', onToken: t => toks.push(t) });
    assert.strictEqual(out.text, 'Hola');
    assert.deepStrictEqual(toks, ['Ho', 'la']);
    assert.deepStrictEqual(out.usage, { input: 5, output: 2, known: true });
    assert.strictEqual(reqs[0].headers.authorization, 'Bearer k');
    assert.strictEqual(reqs[0].body.stream, true);
    assert.deepStrictEqual(reqs[0].body.messages[0], { role: 'system', content: 'sys' });
    assert.ok(!('stream_options' in reqs[0].body));
    assert.ok(!('tools' in reqs[0].body));
  } finally { s.close(); }
});
test('chat openai: tool_calls fragmentadas por índice', async () => {
  const { s, url } = await server((q, r) => {
    r.end(sse([
      { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'read_file', arguments: '{"pa' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'th":"a"}' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 1, id: 'c2', function: { name: 'list_dir', arguments: '{"path":"."}' } }] } }] }
    ]));
  });
  try {
    const out = await pr.chat({ ...base, customUrl: url, tools: [{ name: 'read_file', description: 'd', parameters: {} }] });
    assert.deepStrictEqual(out.calls.map(c => [c.id, c.name, c.args, c.bad]), [['c1', 'read_file', { path: 'a' }, false], ['c2', 'list_dir', { path: '.' }, false]]);
  } finally { s.close(); }
});
test('chat openai: tool_calls sin index y JSON inválido marca bad', async () => {
  const { s, url } = await server((q, r) => {
    r.end(sse([
      { choices: [{ delta: { tool_calls: [{ id: 'a', function: { name: 'x', arguments: '{"k":' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ id: 'b', function: { name: 'y', arguments: '{}' } }] } }] }
    ]));
  });
  try {
    const out = await pr.chat({ ...base, customUrl: url });
    assert.strictEqual(out.calls.length, 2);
    assert.strictEqual(out.calls[0].bad, true);
    assert.deepStrictEqual(out.calls[0].args, {});
    assert.strictEqual(out.calls[1].bad, false);
  } finally { s.close(); }
});
test('chat openai: id vacío se genera y nombre con <| se limpia', async () => {
  const { s, url } = await server((q, r) => {
    r.end(sse([{ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'read_file<|junk|>', arguments: '' } }] } }] }]));
  });
  try {
    const out = await pr.chat({ ...base, customUrl: url });
    assert.strictEqual(out.calls[0].id, 'call_0');
    assert.strictEqual(out.calls[0].name, 'read_file');
  } finally { s.close(); }
});
test('chat openai: convierte historial (assistant+calls, tool)', async () => {
  const { s, reqs, url } = await server((q, r) => r.end(sse(['[DONE]'])));
  try {
    await pr.chat({ ...base, customUrl: url, history: [
      { role: 'user', content: 'u' },
      { role: 'assistant', content: '', calls: [{ id: 'c1', name: 'f', args: { a: 1 } }] },
      { role: 'tool', id: 'c1', content: 'res' }
    ], tools: [{ name: 'f', description: '', parameters: {} }] });
    const m = reqs[0].body.messages;
    assert.strictEqual(m[2].content, null);
    assert.deepStrictEqual(m[2].tool_calls[0], { id: 'c1', type: 'function', function: { name: 'f', arguments: '{"a":1}' } });
    assert.deepStrictEqual(m[3], { role: 'tool', tool_call_id: 'c1', content: 'res' });
    assert.strictEqual(reqs[0].body.tools[0].type, 'function');
  } finally { s.close(); }
});
test('chat openai: ignora líneas inválidas y comentarios SSE', async () => {
  const { s, url } = await server((q, r) => r.end(': ping\n\ndata: {roto\n\n' + sse([{ choices: [{ delta: { content: 'ok' } }] }, { choices: [] }])));
  try { assert.strictEqual((await pr.chat({ ...base, customUrl: url })).text, 'ok'); } finally { s.close(); }
});
test('chat openai: reasoning_effort y stream_options según proveedor', async () => {
  const orig = global.fetch, seen = [];
  global.fetch = async (u, o) => { seen.push({ u, body: JSON.parse(o.body) }); return new Response(sse(['[DONE]']), { status: 200 }); };
  try {
    await pr.chat({ ...base, provider: 'openai', effort: 'high' });
    await pr.chat({ ...base, provider: 'openai', effort: 'auto' });
    await pr.chat({ ...base, provider: 'deepseek', effort: 'high' });
    assert.strictEqual(seen[0].body.reasoning_effort, 'high');
    assert.deepStrictEqual(seen[0].body.stream_options, { include_usage: true });
    assert.ok(!('reasoning_effort' in seen[1].body));
    assert.ok(!('reasoning_effort' in seen[2].body));
    assert.strictEqual(seen[0].u, pr.PROVIDERS.openai.url);
  } finally { global.fetch = orig; }
});
test('chat openai: reintenta sin stream_options si el servidor lo rechaza', async () => {
  const orig = global.fetch, bodies = [];
  global.fetch = async (u, o) => {
    const b = JSON.parse(o.body); bodies.push(b);
    if (b.stream_options) return new Response('{"error":{"message":"unknown field stream_options"}}', { status: 400 });
    return new Response(sse([{ choices: [{ delta: { content: 'x' } }] }]), { status: 200 });
  };
  try {
    const out = await pr.chat({ ...base, provider: 'nvidia' });
    assert.strictEqual(out.text, 'x');
    assert.strictEqual(bodies.length, 2);
    assert.ok(!('stream_options' in bodies[1]));
  } finally { global.fetch = orig; }
});
test('chat: errores HTTP traducidos', async () => {
  const cases = [[401, /Clave inválida/], [402, /Sin saldo/], [403, /denegado/], [404, /Modelo no encontrado/], [400, /Error HTTP 400/]];
  for (const [st, re] of cases) {
    const { s, url } = await server((q, r) => { r.statusCode = st; r.end(JSON.stringify({ error: { message: 'detalle' } })); });
    try { await assert.rejects(pr.chat({ ...base, customUrl: url }), e => re.test(e.message) && /detalle/.test(e.message)); } finally { s.close(); }
  }
});
test('chat: 429 por cuota no reintenta', async () => {
  const { s, reqs, url } = await server((q, r) => { r.statusCode = 429; r.end('You exceeded your current quota'); });
  try {
    await assert.rejects(pr.chat({ ...base, customUrl: url }), /Límite de uso/);
    assert.strictEqual(reqs.length, 1);
  } finally { s.close(); }
});
test('chat: 429 transitorio reintenta y notifica', async () => {
  const { s, reqs, url } = await server((q, r, n) => {
    if (n === 1) { r.statusCode = 429; r.setHeader('retry-after', '0'); return r.end('slow down'); }
    r.end(sse([{ choices: [{ delta: { content: 'ok' } }] }]));
  });
  try {
    const events = [];
    const out = await pr.chat({ ...base, customUrl: url, onRetry: e => events.push(e) });
    assert.strictEqual(out.text, 'ok');
    assert.strictEqual(reqs.length, 2);
    assert.strictEqual(events[0].status, 429);
    assert.strictEqual(events[0].attempt, 1);
  } finally { s.close(); }
});
test('chat: abort durante la espera', async () => {
  const { s, url } = await server((q, r, n) => { r.statusCode = 503; r.setHeader('retry-after', '30'); r.end('x'); });
  try {
    const ctl = new AbortController();
    const p = pr.chat({ ...base, customUrl: url, signal: ctl.signal });
    setTimeout(() => ctl.abort(), 150);
    await assert.rejects(p, e => e.name === 'AbortError');
  } finally { s.close(); }
});
test('chat: signal ya abortada', async () => {
  const { s, url } = await server((q, r) => r.end(''));
  try {
    const ctl = new AbortController(); ctl.abort();
    await assert.rejects(pr.chat({ ...base, customUrl: url, signal: ctl.signal }), e => e.name === 'AbortError');
  } finally { s.close(); }
});
test('chat anthropic: texto, tool_use, uso y thinking', async () => {
  const orig = global.fetch; let sent;
  global.fetch = async (u, o) => {
    sent = { u, h: o.headers, b: JSON.parse(o.body) };
    return new Response(sse([
      { type: 'message_start', message: { usage: { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'pienso' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'text' } },
      { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Hola' } },
      { type: 'content_block_stop', index: 1 },
      { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 't1', name: 'read_file', input: {} } },
      { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"path"' } },
      { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: ':"a"}' } },
      { type: 'content_block_stop', index: 2 },
      { type: 'message_delta', usage: { output_tokens: 42 } }
    ]), { status: 200 });
  };
  try {
    const toks = [];
    const out = await pr.chat({ ...base, provider: 'anthropic', effort: 'medium', tools: [{ name: 'read_file', description: 'd', parameters: { type: 'object' } }], onToken: t => toks.push(t) });
    assert.strictEqual(out.text, 'Hola');
    assert.deepStrictEqual(toks, ['Hola']);
    assert.deepStrictEqual(out.calls, [{ id: 't1', name: 'read_file', args: { path: 'a' }, bad: false }]);
    assert.deepStrictEqual(out.usage, { input: 15, output: 42, known: true });
    assert.strictEqual(out.raw[0].thinking, 'pienso');
    assert.strictEqual(out.raw[0].signature, 'sig');
    assert.strictEqual(sent.h['x-api-key'], 'k');
    assert.strictEqual(sent.h['anthropic-version'], '2023-06-01');
    assert.deepStrictEqual(sent.b.thinking, { type: 'enabled', budget_tokens: 6000 });
    assert.strictEqual(sent.b.max_tokens, 6000 + 8192);
    assert.strictEqual(sent.b.system, 'sys');
    assert.deepStrictEqual(Object.keys(sent.b.tools[0]), ['name', 'description', 'input_schema']);
  } finally { global.fetch = orig; }
});
test('chat anthropic: sin thinking en auto, JSON de tool inválido, error de stream', async () => {
  const orig = global.fetch; let sent;
  global.fetch = async (u, o) => {
    sent = JSON.parse(o.body);
    if (sent.system === 'err') return new Response(sse([{ type: 'error', error: { message: 'boom' } }]), { status: 200 });
    return new Response(sse([
      { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 't', name: 'f', input: {} } },
      { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"a":' } },
      { type: 'content_block_stop', index: 0 }
    ]), { status: 200 });
  };
  try {
    const out = await pr.chat({ ...base, provider: 'anthropic', effort: 'auto' });
    assert.ok(!('thinking' in sent));
    assert.strictEqual(sent.max_tokens, 8192);
    assert.strictEqual(out.calls[0].bad, true);
    assert.strictEqual(out.text, '');
    await assert.rejects(pr.chat({ ...base, provider: 'anthropic', system: 'err' }), /boom/);
  } finally { global.fetch = orig; }
});
test('chat anthropic: historial (raw, tool_results agrupados, texto vacío)', async () => {
  const orig = global.fetch; let sent;
  global.fetch = async (u, o) => { sent = JSON.parse(o.body); return new Response(sse([]), { status: 200 }); };
  try {
    await pr.chat({ ...base, provider: 'anthropic', history: [
      { role: 'user', content: 'u' },
      { role: 'assistant', content: '', raw: [{ type: 'tool_use', id: 'a', name: 'f', input: {} }, { type: 'tool_use', id: 'b', name: 'f', input: {} }] },
      { role: 'tool', id: 'a', content: 'ra' },
      { role: 'tool', id: 'b', content: 'rb' },
      { role: 'assistant', content: '' },
      { role: 'user', content: 'fin' }
    ] });
    const m = sent.messages;
    assert.strictEqual(m.length, 5);
    assert.deepStrictEqual(m[2].content.map(b => b.tool_use_id), ['a', 'b']);
    assert.deepStrictEqual(m[3].content, [{ type: 'text', text: '...' }]);
  } finally { global.fetch = orig; }
});
test('listModels: openai-compat, prefijo models/ y orden', async () => {
  const { s, reqs, url } = await server((q, r) => r.end(JSON.stringify({ data: [{ id: 'models/b' }, { id: 'a' }, { id: 'a' }, { name: 'c' }, {}] })));
  try {
    assert.deepStrictEqual(await pr.listModels('custom', 'k', url + '/v1/chat/completions'), ['a', 'b', 'c']);
    assert.strictEqual(reqs[0].url, '/v1/models');
    assert.strictEqual(reqs[0].headers.authorization, 'Bearer k');
  } finally { s.close(); }
});
test('listModels: error HTTP', async () => {
  const { s, url } = await server((q, r) => { r.statusCode = 401; r.end('{}'); });
  try { await assert.rejects(pr.listModels('custom', 'k', url), /Clave inválida/); } finally { s.close(); }
});
test('listModels: anthropic pagina', async () => {
  const orig = global.fetch, urls = [];
  global.fetch = async u => {
    urls.push(u);
    return new Response(JSON.stringify(urls.length === 1 ? { data: [{ id: 'z' }], has_more: true, last_id: 'z' } : { data: [{ id: 'y' }], has_more: false }), { status: 200 });
  };
  try {
    assert.deepStrictEqual(await pr.listModels('anthropic', 'k'), ['y', 'z']);
    assert.match(urls[1], /after_id=z/);
  } finally { global.fetch = orig; }
});
test('speedTest: ok, tps y error', async () => {
  const { s, url } = await server((q, r, n) => {
    if (n === 2) { r.statusCode = 500; return r.end('x'); }
    r.end(JSON.stringify({ usage: { completion_tokens: 20 } }));
  });
  try {
    const a = await pr.speedTest('custom', 'k', 'm', url);
    assert.strictEqual(a.model, 'm'); assert.ok(a.ms >= 0 && a.tps > 0);
    assert.deepStrictEqual(await pr.speedTest('custom', 'k', 'm', url), { model: 'm', error: 500 });
  } finally { s.close(); }
  assert.deepStrictEqual(await pr.speedTest('custom', 'k', 'm', 'http://127.0.0.1:1/x'), { model: 'm', error: 'timeout' });
});
test('workingModels: filtra, ordena y reporta progreso', async () => {
  const { s, url } = await server((q, r) => {
    let b = ''; // el cuerpo ya fue leído por el helper; se responde según modelo en reqs
    r.end('{}');
  });
  s.close();
  const orig = global.fetch;
  global.fetch = async (u, o) => {
    const m = JSON.parse(o.body).model;
    if (m === 'bad') return new Response('no', { status: 404 });
    if (m === 'limited') return new Response('rl', { status: 429 });
    return new Response(sse([]), { status: 200 });
  };
  try {
    const prog = [];
    const out = await pr.workingModels('custom', 'k', ['good', 'bad', 'limited'], 'https://x.test/v1', p => prog.push(p.length));
    assert.deepStrictEqual(out.map(o => o.model).sort(), ['good', 'limited']);
    assert.ok(out[0].ms <= out[1].ms);
    assert.deepStrictEqual(prog, [1, 2]);
    assert.deepStrictEqual(await pr.workingModels('custom', 'k', [], 'https://x.test/'), []);
  } finally { global.fetch = orig; }
});
test('probeModel vía workingModels: reintenta con max_completion_tokens', async () => {
  const orig = global.fetch, seen = [];
  global.fetch = async (u, o) => {
    const b = JSON.parse(o.body); seen.push(b);
    if ('max_tokens' in b) return new Response('Unsupported parameter: max_tokens, use max_completion_tokens', { status: 400 });
    return new Response('{}', { status: 200 });
  };
  try {
    const out = await pr.workingModels('openai', 'k', ['o4-mini'], undefined);
    assert.strictEqual(out.length, 1);
    assert.ok('max_completion_tokens' in seen[1]);
  } finally { global.fetch = orig; }
});

// ---- Gemini: firma de pensamiento (thought_signature) en las llamadas a herramientas
const geminiStream = calls => sse([{ choices: [{ delta: { tool_calls: calls } }] }, '[DONE]']);
const toolCall = (id, name, args, sig) => ({ index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) }, ...(sig ? { extra_content: { google: { thought_signature: sig } } } : {}) });

test('chat gemini: guarda la firma de pensamiento de cada llamada', async () => {
  const orig = global.fetch;
  global.fetch = async () => new Response(geminiStream([toolCall('c1', 'run_command', { command: 'time /t' }, 'SIG-A')]), { status: 200 });
  try {
    const r = await pr.chat({ ...base, provider: 'gemini', model: 'gemini-3-pro' });
    assert.deepStrictEqual(r.calls[0].extra, { google: { thought_signature: 'SIG-A' } });
  } finally { global.fetch = orig; }
});

test('chat gemini: reenvía la firma guardada en el historial', async () => {
  const orig = global.fetch; let sent;
  global.fetch = async (u, o) => { sent = JSON.parse(o.body); return new Response(sse(['[DONE]']), { status: 200 }); };
  const history = [{ role: 'user', content: 'dime la hora' },
    { role: 'assistant', content: '', calls: [{ id: 'c1', name: 'run_command', args: { command: 'time /t' }, extra: { google: { thought_signature: 'SIG-A' } } }] },
    { role: 'tool', id: 'c1', content: 'exit=0' }];
  try {
    await pr.chat({ ...base, provider: 'gemini', model: 'gemini-3-pro', history });
    assert.strictEqual(sent.messages[2].tool_calls[0].extra_content.google.thought_signature, 'SIG-A');
  } finally { global.fetch = orig; }
});

test('chat gemini 3: chats antiguos sin firma usan la firma de relleno solo en la primera llamada', async () => {
  const orig = global.fetch; let sent;
  global.fetch = async (u, o) => { sent = JSON.parse(o.body); return new Response(sse(['[DONE]']), { status: 200 }); };
  const history = [{ role: 'user', content: 'x' },
    { role: 'assistant', content: '', calls: [{ id: 'a', name: 'read_file', args: { path: 'a' } }, { id: 'b', name: 'read_file', args: { path: 'b' } }] },
    { role: 'tool', id: 'a', content: '1' }, { role: 'tool', id: 'b', content: '2' }];
  try {
    await pr.chat({ ...base, provider: 'gemini', model: 'gemini-3-flash', history });
    const tc = sent.messages[2].tool_calls;
    assert.strictEqual(tc[0].extra_content.google.thought_signature, 'skip_thought_signature_validator');
    assert.ok(!('extra_content' in tc[1]));
    await pr.chat({ ...base, provider: 'gemini', model: 'gemini-2.5-pro', history });
    assert.ok(!('extra_content' in sent.messages[2].tool_calls[0]), 'Gemini 2.5 no necesita firma de relleno');
  } finally { global.fetch = orig; }
});

test('chat: otros proveedores nunca reciben extra_content', async () => {
  const orig = global.fetch; let sent;
  global.fetch = async (u, o) => { sent = JSON.parse(o.body); return new Response(sse(['[DONE]']), { status: 200 }); };
  const history = [{ role: 'user', content: 'x' }, { role: 'assistant', content: '', calls: [{ id: 'a', name: 'read_file', args: {}, extra: { google: { thought_signature: 'S' } } }] }, { role: 'tool', id: 'a', content: '1' }];
  try {
    await pr.chat({ ...base, provider: 'openai', model: 'gpt-5', history });
    assert.ok(!('extra_content' in sent.messages[2].tool_calls[0]));
  } finally { global.fetch = orig; }
});

// ---- Razonamiento que hay que devolver (DeepSeek y OpenRouter) y alcance por proveedor
const delta = d => ({ choices: [{ delta: d }] });
const capture = () => { const o = { sent: null, orig: global.fetch }; global.fetch = async (u, r) => { o.sent = JSON.parse(r.body); return new Response(sse(['[DONE]']), { status: 200 }); }; return o; };
const tool = [{ name: 'run_command', description: 'x', parameters: { type: 'object', properties: {} } }];
const turn = rt => [{ role: 'user', content: 'hola' }, { role: 'assistant', content: '', calls: [{ id: 'c1', name: 'run_command', args: {} }], ...(rt ? { rt } : {}) }, { role: 'tool', id: 'c1', content: 'ok' }];

test('chat deepseek: captura reasoning_content y lo devuelve junto a las herramientas', async () => {
  const orig = global.fetch;
  global.fetch = async () => new Response(sse([delta({ reasoning_content: 'pienso ' }), delta({ reasoning_content: 'mucho' }), delta({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'run_command', arguments: '{}' } }] }), '[DONE]']), { status: 200 });
  try {
    const r = await pr.chat({ ...base, provider: 'deepseek', model: 'deepseek-v4-pro', tools: tool });
    assert.strictEqual(r.rt.content, 'pienso mucho');
  } finally { global.fetch = orig; }
  const o = capture();
  try {
    await pr.chat({ ...base, provider: 'deepseek', model: 'deepseek-v4-pro', tools: tool, history: turn({ content: 'pienso mucho' }) });
    assert.strictEqual(o.sent.messages[2].reasoning_content, 'pienso mucho');
    await pr.chat({ ...base, provider: 'deepseek', model: 'deepseek-v4-pro', tools: tool, history: turn(null) });
    assert.strictEqual(o.sent.messages[2].reasoning_content, '', 'chats antiguos: cadena vacía en lugar de omitirlo');
    await pr.chat({ ...base, provider: 'deepseek', model: 'deepseek-v4-pro', tools: [], history: turn({ content: 'x' }) });
    assert.ok(!('reasoning_content' in o.sent.messages[2]), 'sin herramientas no hace falta');
    await pr.chat({ ...base, provider: 'custom', customUrl: 'https://api.deepseek.com/v1/chat/completions', tools: tool, history: turn({ content: 'z' }) });
    assert.strictEqual(o.sent.messages[2].reasoning_content, 'z', 'también por URL propia');
  } finally { global.fetch = o.orig; }
});

test('chat openrouter: une reasoning_details del stream y los devuelve (sin firma de relleno)', async () => {
  const orig = global.fetch;
  global.fetch = async () => new Response(sse([
    delta({ reasoning_details: [{ type: 'reasoning.text', index: 0, text: 'a' }] }),
    delta({ reasoning_details: [{ type: 'reasoning.text', index: 0, text: 'b' }] }),
    delta({ reasoning_details: [{ type: 'reasoning.encrypted', index: 1, data: 'XYZ', format: 'google-gemini-v1' }] }),
    delta({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'run_command', arguments: '{}' } }] }), '[DONE]']), { status: 200 });
  let rt;
  try {
    const r = await pr.chat({ ...base, provider: 'openrouter', model: 'google/gemini-3-pro-preview', tools: tool });
    rt = r.rt;
    assert.strictEqual(rt.details.length, 2);
    assert.strictEqual(rt.details[0].text, 'ab');
    assert.strictEqual(rt.details[1].data, 'XYZ');
  } finally { global.fetch = orig; }
  const o = capture();
  try {
    await pr.chat({ ...base, provider: 'openrouter', model: 'google/gemini-3-pro-preview', tools: tool, history: turn(rt) });
    assert.deepStrictEqual(o.sent.messages[2].reasoning_details, rt.details);
    assert.ok(!('extra_content' in o.sent.messages[2].tool_calls[0]), 'OpenRouter no usa la firma de relleno');
    await pr.chat({ ...base, provider: 'openrouter', model: 'x', tools: tool, history: turn(null) });
    assert.ok(!('reasoning_details' in o.sent.messages[2]));
  } finally { global.fetch = o.orig; }
});

test('chat: el razonamiento guardado solo se envía a la familia que lo usa', async () => {
  const o = capture();
  const history = turn({ content: 'r', details: [{ type: 'reasoning.text', index: 0, text: 't' }] });
  try {
    for (const provider of ['openai', 'nvidia', 'gemini']) {
      await pr.chat({ ...base, provider, model: 'm', tools: tool, history });
      const m = o.sent.messages[2];
      assert.ok(!('reasoning_content' in m) && !('reasoning_details' in m), provider + ' recibió razonamiento ajeno');
    }
  } finally { global.fetch = o.orig; }
});
