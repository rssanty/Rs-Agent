const PROVIDERS = {
  anthropic: { label: 'Claude (Anthropic)', format: 'anthropic', url: 'https://api.anthropic.com/v1/messages', ctx: 'CLAUDE.md', models: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'] },
  openai: { label: 'ChatGPT (OpenAI)', format: 'openai', url: 'https://api.openai.com/v1/chat/completions', ctx: 'AGENTS.md', reasoning: true, models: ['gpt-5', 'gpt-5-mini', 'o4-mini'] },
  gemini: { label: 'Gemini (Google)', format: 'openai', url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', ctx: 'GEMINI.md', reasoning: true, models: ['gemini-2.5-pro', 'gemini-2.5-flash'] },
  deepseek: { label: 'DeepSeek', format: 'openai', url: 'https://api.deepseek.com/chat/completions', ctx: 'DEEPSEEK.md', models: ['deepseek-chat', 'deepseek-reasoner'] },
  nvidia: { label: 'NVIDIA NIM', format: 'openai', url: 'https://integrate.api.nvidia.com/v1/chat/completions', ctx: 'NVIDIA.md', models: ['meta/llama-3.3-70b-instruct', 'nvidia/llama-3.1-nemotron-70b-instruct'] },
  openrouter: { label: 'OpenRouter', format: 'openai', url: 'https://openrouter.ai/api/v1/chat/completions', ctx: 'AGENTS.md', models: ['anthropic/claude-sonnet-4.5', 'openai/gpt-5'] },
  custom: { label: 'Personalizado (compatible OpenAI)', format: 'openai', url: '', ctx: 'AGENTS.md', models: [] }
};

const BUDGET = { low: 2000, medium: 6000, high: 16000 };
const MAX_RETRIES = 4;

const abortError = () => Object.assign(new Error('Detenido.'), { name: 'AbortError' });
const sleep = (ms, signal) => new Promise((res, rej) => {
  if (signal?.aborted) return rej(abortError());
  const t = setTimeout(res, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); rej(abortError()); }, { once: true });
});

function httpError(status, body) {
  let detail = body;
  try {
    const j = JSON.parse(body);
    detail = j.error?.message || j.message || j.detail || (typeof j.error === 'string' ? j.error : body);
  } catch {}
  detail = String(detail).replace(/\s+/g, ' ').slice(0, 240);
  const head = {
    401: 'Clave inválida o sin permisos (401). Revisa la API key.',
    402: 'Sin saldo o cuota (402).',
    403: 'Acceso denegado (403). La clave no tiene permiso para este modelo o región.',
    404: 'Modelo no encontrado (404). Revisa el nombre o elige uno de la lista.',
    429: 'Límite de uso o cuota alcanzado (429).'
  }[status] || (status >= 500 ? `El proveedor falló (HTTP ${status}).` : `Error HTTP ${status}.`);
  return new Error(detail ? head + ' ' + detail : head);
}

const IDLE_MS = 120000;

async function* sse(res) {
  const dec = new TextDecoder();
  let buf = '';
  const it = res.body[Symbol.asyncIterator]();
  try {
    for (;;) {
      let timer;
      const r = await Promise.race([
        it.next(),
        new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('El proveedor dejó de responder (sin datos durante 2 minutos).')), IDLE_MS); })
      ]).finally(() => clearTimeout(timer));
      if (r.done) break;
      buf += dec.decode(r.value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line.startsWith('data:')) continue;
        const d = line.slice(5).trim();
        if (!d || d === '[DONE]') continue;
        let ev;
        try { ev = JSON.parse(d); } catch { continue; }
        yield ev;
      }
    }
  } finally {
    try { await it.return?.(); } catch {}
  }
}

function checkUrl(url) {
  let u;
  try { u = new URL(String(url || '')); } catch { throw new Error('URL del proveedor inválida o vacía. Revisa la URL personalizada.'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new Error('La URL debe usar https (http solo para localhost).');
  return u.toString();
}

async function open(url, headers, body, signal, onRetry) {
  url = checkUrl(url);
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ ...body, stream: true }), signal: AbortSignal.any([signal, AbortSignal.timeout(600000)].filter(Boolean)) });
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      if (attempt >= MAX_RETRIES) throw new Error('Sin conexión con el proveedor: ' + (e.cause?.code || e.message));
      const wait = Math.min(30000, 1000 * 2 ** attempt) + Math.random() * 400;
      onRetry?.({ status: 'red', attempt: attempt + 1, wait });
      await sleep(wait, signal);
      continue;
    }
    if (res.ok) return res;
    const txt = await res.text();
    const quota = /quota|billing|credit|insufficient|exceeded your current/i.test(txt);
    if ((res.status === 429 || res.status >= 500) && !quota && attempt < MAX_RETRIES) {
      const ra = Number(res.headers.get('retry-after'));
      const wait = Math.min(30000, ra > 0 ? ra * 1000 : 1000 * 2 ** attempt) + Math.random() * 400;
      onRetry?.({ status: res.status, attempt: attempt + 1, wait });
      await sleep(wait, signal);
      continue;
    }
    throw httpError(res.status, txt);
  }
}

// Razonamiento que hay que devolver al proveedor en los pasos siguientes (si no, responde 400).
// Se captura de cualquier proveedor compatible con OpenAI y solo se reenvía a la familia que lo exige:
//  - google: firma de pensamiento de cada llamada (extra_content.google.thought_signature).
//  - openrouter: reasoning_details del mensaje (incluye la firma de Gemini 3 y otros modelos).
//  - deepseek: reasoning_content del mensaje (obligatorio en modo pensamiento con herramientas).
const DUMMY_SIGNATURE = 'skip_thought_signature_validator';
function family(provider, url) {
  const u = String(url || '');
  if (provider === 'gemini' || /generativelanguage\.googleapis\.com/.test(u)) return 'google';
  if (provider === 'openrouter' || /openrouter\.ai/.test(u)) return 'openrouter';
  if (provider === 'deepseek' || /api\.deepseek\.com/.test(u)) return 'deepseek';
  return null;
}
// Gemini 3 admite una firma de relleno en la primera llamada si el chat es anterior a guardarla.
function thoughtSig(call, index, fam, model) {
  if (fam !== 'google') return {};
  if (call.extra) return { extra_content: call.extra };
  if (index === 0 && /gemini-3/i.test(model || '')) return { extra_content: { google: { thought_signature: DUMMY_SIGNATURE } } };
  return {};
}
// Une los fragmentos de reasoning_details que llegan por streaming (mismo index y tipo = mismo bloque).
function mergeDetails(list, items) {
  for (const it of items) {
    if (!it || typeof it !== 'object') continue;
    const prev = it.index === undefined ? null : list.find(x => x.index === it.index && x.type === it.type);
    if (!prev) { list.push({ ...it }); continue; }
    for (const [k, v] of Object.entries(it)) prev[k] = (k === 'text' || k === 'summary') && typeof v === 'string' ? (prev[k] || '') + v : v;
  }
}
// Mensaje del asistente tal como lo espera cada familia.
function assistantMessage(m, fam, model, hasTools) {
  const msg = { role: 'assistant', content: m.content || null };
  if (m.calls?.length) msg.tool_calls = m.calls.map((c, i) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) }, ...thoughtSig(c, i, fam, model) }));
  if (fam === 'openrouter' && m.rt?.details?.length) msg.reasoning_details = m.rt.details;
  if (fam === 'deepseek' && hasTools) msg.reasoning_content = m.rt?.content || '';
  return msg;
}

async function chat({ provider, model, key, effort, system, history, tools, signal, customUrl, onToken = () => {}, onRetry }) {
  const p = PROVIDERS[provider];
  if (p.format === 'anthropic') return anthropic(p, { model, key, effort, system, history, tools, signal, onToken, onRetry });
  const url = provider === 'custom' ? customUrl : p.url;
  const messages = [{ role: 'system', content: system }];
  const fam = family(provider, url);
  for (const m of history) {
    if (m.role === 'assistant') messages.push(assistantMessage(m, fam, model, tools.length > 0));
    else if (m.role === 'tool') messages.push({ role: 'tool', tool_call_id: m.id, content: m.content });
    else if (m.atts?.length) {
      const parts = m.atts.map(a => (a.kind === 'image'
        ? { type: 'image_url', image_url: { url: 'data:' + a.mime + ';base64,' + a.data } }
        : { type: 'file', file: { filename: a.name, file_data: 'data:application/pdf;base64,' + a.data } }));
      messages.push({ role: 'user', content: [...(m.content ? [{ type: 'text', text: m.content }] : []), ...parts] });
    } else messages.push({ role: 'user', content: m.content });
  }
  const body = { model, messages };
  if (tools.length) body.tools = tools.map(t => ({ type: 'function', function: t }));
  if (p.reasoning && effort !== 'auto') body.reasoning_effort = effort;
  if (provider !== 'custom') body.stream_options = { include_usage: true };
  let res;
  try {
    res = await open(url, { authorization: `Bearer ${key}` }, body, signal, onRetry);
  } catch (e) {
    if (!body.stream_options || !/stream_options/i.test(e.message)) throw e;
    delete body.stream_options;
    res = await open(url, { authorization: `Bearer ${key}` }, body, signal, onRetry);
  }
  let text = '';
  const acc = [];
  let lastId = '';
  let reasoningText = '';
  const details = [];
  let usage = { input: 0, output: 0, known: false };
  for await (const ev of sse(res)) {
    if (ev.usage) usage = { input: ev.usage.prompt_tokens ?? ev.usage.input_tokens ?? 0, output: ev.usage.completion_tokens ?? ev.usage.output_tokens ?? 0, known: true };
    const d = ev.choices?.[0]?.delta;
    if (!d) continue;
    if (d.content) { text += d.content; onToken(d.content); }
    const rc = d.reasoning_content ?? d.reasoning;
    if (typeof rc === 'string') reasoningText += rc;
    if (Array.isArray(d.reasoning_details)) mergeDetails(details, d.reasoning_details);
    for (const tc of d.tool_calls || []) {
      let slot = tc.index;
      if (slot === undefined) slot = tc.id && lastId && tc.id !== lastId ? acc.length : Math.max(acc.length - 1, 0);
      if (tc.id) lastId = tc.id;
      const c = (acc[slot] ||= { id: '', name: '', args: '' });
      if (tc.id && !c.id) c.id = tc.id;
      const nm = tc.function?.name;
      if (nm && c.name !== nm && !c.name.endsWith(nm)) c.name += nm;
      if (tc.function?.arguments) c.args += tc.function.arguments;
      if (tc.extra_content) c.extra = tc.extra_content;
    }
  }
  const calls = acc.filter(Boolean).map((c, i) => ({ id: c.id || 'call_' + i, name: c.name.split('<|')[0].trim(), args: safeJson(c.args), bad: isBad(c.args), ...(c.extra ? { extra: c.extra } : {}) }));
  const rt = reasoningText || details.length ? { ...(reasoningText ? { content: reasoningText } : {}), ...(details.length ? { details } : {}) } : null;
  return { text, calls, usage, ...(rt ? { rt } : {}) };
}

async function anthropic(p, { model, key, effort, system, history, tools, signal, onToken, onRetry }) {
  const messages = [];
  for (const m of history) {
    if (m.role === 'assistant') messages.push({ role: 'assistant', content: m.raw || [{ type: 'text', text: m.content || '...' }] });
    else if (m.role === 'tool') {
      const block = { type: 'tool_result', tool_use_id: m.id, content: m.content };
      const last = messages[messages.length - 1];
      if (last && last.role === 'user' && Array.isArray(last.content)) last.content.push(block);
      else messages.push({ role: 'user', content: [block] });
    } else if (m.atts?.length) {
      const parts = m.atts.map(a => (a.kind === 'image'
        ? { type: 'image', source: { type: 'base64', media_type: a.mime, data: a.data } }
        : { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: a.data } }));
      messages.push({ role: 'user', content: [...parts, ...(m.content ? [{ type: 'text', text: m.content }] : [])] });
    } else messages.push({ role: 'user', content: m.content });
  }
  const body = { model, max_tokens: 8192, system, messages };
  if (tools.length) body.tools = tools.map(t => ({ name: t.name, description: t.description, input_schema: t.parameters }));
  if (BUDGET[effort]) { body.thinking = { type: 'enabled', budget_tokens: BUDGET[effort] }; body.max_tokens = BUDGET[effort] + 8192; }
  const res = await open(p.url, { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body, signal, onRetry);
  const blocks = [];
  const bad = new Set();
  const usage = { input: 0, output: 0, known: false };
  for await (const ev of sse(res)) {
    if (ev.type === 'error') throw new Error(ev.error?.message || 'Error de stream');
    if (ev.type === 'message_start' && ev.message?.usage) {
      const u = ev.message.usage;
      usage.input = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
      usage.output = u.output_tokens || 0;
      usage.known = true;
    } else if (ev.type === 'message_delta' && ev.usage) {
      if (ev.usage.output_tokens != null) usage.output = ev.usage.output_tokens;
      usage.known = true;
    } else if (ev.type === 'content_block_start') {
      const b = { ...ev.content_block };
      if (b.type === 'text') b.text = '';
      if (b.type === 'thinking') { b.thinking = ''; b.signature = ''; }
      if (b.type === 'tool_use') b._json = '';
      blocks[ev.index] = b;
    } else if (ev.type === 'content_block_delta') {
      const b = blocks[ev.index], d = ev.delta;
      if (d.type === 'text_delta') { b.text += d.text; onToken(d.text); }
      else if (d.type === 'input_json_delta') b._json += d.partial_json;
      else if (d.type === 'thinking_delta') b.thinking += d.thinking;
      else if (d.type === 'signature_delta') b.signature = d.signature;
    } else if (ev.type === 'content_block_stop') {
      const b = blocks[ev.index];
      if (b.type === 'tool_use') { if (isBad(b._json)) bad.add(ev.index); b.input = safeJson(b._json); delete b._json; }
    }
  }
  const raw = blocks.filter(Boolean);
  return {
    text: raw.filter(b => b.type === 'text').map(b => b.text).join('\n'),
    calls: blocks.map((b, i) => (b && b.type === 'tool_use' ? { id: b.id, name: b.name, args: b.input, bad: bad.has(i) } : null)).filter(Boolean),
    raw,
    usage
  };
}

const isBad = s => { if (!s || !s.trim()) return false; try { JSON.parse(s); return false; } catch { return true; } };
function safeJson(s) { try { return JSON.parse(s || '{}'); } catch { return {}; } }

async function listModels(provider, key, customUrl) {
  const p = PROVIDERS[provider];
  const headers = p.format === 'anthropic' ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' } : { authorization: `Bearer ${key}` };
  const get = async url => {
    const res = await fetch(checkUrl(url), { headers, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw httpError(res.status, await res.text());
    return res.json();
  };
  const ids = [];
  if (p.format === 'anthropic') {
    let after = '';
    for (let i = 0; i < 20; i++) {
      const d = await get('https://api.anthropic.com/v1/models?limit=100' + after);
      ids.push(...d.data.map(m => m.id));
      if (!d.has_more) break;
      after = '&after_id=' + d.last_id;
    }
  } else {
    const base = (provider === 'custom' ? customUrl : p.url).replace(/\/chat\/completions\/?$/, '');
    const d = await get(base + '/models');
    ids.push(...(d.data || d.models || []).map(m => (m.id || m.name || '').replace(/^models\//, '')));
  }
  return [...new Set(ids.filter(Boolean))].sort();
}

async function speedTest(provider, key, model, customUrl) {
  const p = PROVIDERS[provider];
  const anth = p.format === 'anthropic';
  const url = anth ? p.url : (provider === 'custom' ? customUrl : p.url);
  const headers = anth ? { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' } : { authorization: `Bearer ${key}`, 'content-type': 'application/json' };
  const body = anth
    ? { model, max_tokens: 48, messages: [{ role: 'user', content: 'Cuenta del 1 al 20.' }] }
    : { model, max_tokens: 48, messages: [{ role: 'user', content: 'Cuenta del 1 al 20.' }] };
  const t0 = Date.now();
  try {
    const res = await fetch(checkUrl(url), { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    const ms = Date.now() - t0;
    if (!res.ok) return { model, error: res.status };
    const d = await res.json();
    const total = Date.now() - t0;
    const out = d.usage?.output_tokens ?? d.usage?.completion_tokens ?? 0;
    return { model, ms, tps: out && total ? Math.round((out / total) * 1000) : null };
  } catch { return { model, error: 'timeout' }; }
}

async function probeModel(provider, key, model, customUrl) {
  const p = PROVIDERS[provider];
  const anth = p.format === 'anthropic';
  const url = anth ? p.url : (provider === 'custom' ? customUrl : p.url);
  const headers = anth ? { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' } : { authorization: `Bearer ${key}`, 'content-type': 'application/json' };
  const tool = { name: 'ping', description: 'Prueba de herramientas.', parameters: { type: 'object', properties: { x: { type: 'string' } } } };
  const mk = lim => anth
    ? { model, max_tokens: 16, messages: [{ role: 'user', content: 'hola' }], tools: [{ name: tool.name, description: tool.description, input_schema: tool.parameters }] }
    : { model, [lim]: 16, messages: [{ role: 'user', content: 'hola' }], tools: [{ type: 'function', function: tool }] };
  let lim = 'max_tokens', retried = false;
  for (let i = 0; i < 3; i++) {
    const t0 = Date.now();
    try {
      const res = await fetch(checkUrl(url), { method: 'POST', headers, body: JSON.stringify(mk(lim)), signal: AbortSignal.timeout(30000) });
      const ms = Date.now() - t0;
      if (res.ok) { res.body?.cancel().catch(() => {}); return ms; }
      const txt = (await res.text().catch(() => '')).toLowerCase();
      if ((res.status === 429 || res.status >= 500) && !retried) { retried = true; await new Promise(r => setTimeout(r, 1200)); continue; }
      if (res.status === 429) return Date.now() - t0;
      if (res.status === 400 && lim === 'max_tokens' && /max_tokens|max_completion_tokens/.test(txt) && !/tool/.test(txt)) { lim = 'max_completion_tokens'; continue; }
      return null;
    } catch { return null; }
  }
  return null;
}

async function workingModels(provider, key, models, customUrl, onProgress = () => {}, conc = 16) {
  const out = [], queue = [...models];
  await Promise.all(Array.from({ length: Math.min(conc, queue.length) }, async () => {
    while (queue.length) {
      const m = queue.shift();
      const ms = await probeModel(provider, key, m, customUrl);
      if (ms !== null) { out.push({ model: m, ms }); onProgress([...out].sort((a, b) => a.ms - b.ms)); }
    }
  }));
  return out.sort((a, b) => a.ms - b.ms);
}

module.exports = { PROVIDERS, chat, listModels, speedTest, workingModels };
