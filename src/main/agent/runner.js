'use strict';
// Bucle del agente: llama al modelo, decide permisos, ejecuta herramientas y emite eventos al renderer.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const state = require('../core/state');
const { backupsDir } = require('../core/paths');
const { emit } = require('../core/window');
const { notify } = require('../core/notify');
const { PROVIDERS, chat } = require('./providers');
const tools = require('./tools');
const perms = require('./perms');
const backup = require('./backup');
const diff = require('./diff');
const compact = require('./compact');
const { systemPrompt } = require('./prompt');
const mcp = require('../mcp/client');
const bt = require('../betatester');
const { keyOrder, getKey, setActive } = require('../services/keys');
const { priceFor } = require('../services/prices');
const { skillsBlock } = require('../services/skills');
const { saveChat } = require('../services/chats');
const { buildUser } = require('../services/attachments');
const mentions = require('../services/mentions');

const { histories, meta, pending, sessionAllow, gitChecked } = state;

const askText = c => {
  const a = c.args || {};
  if (c.name === 'run_command') return 'Ejecutar: ' + a.command;
  if (c.name === 'fetch_url') return 'Abrir página: ' + a.url;
  if (c.name === 'delete_path') return 'Eliminar: ' + a.path;
  if (String(c.name).startsWith('mcp__')) return 'Usar herramienta MCP: ' + c.name.split('__').slice(1).join(' › ');
  if (a.path) return 'Modificar: ' + a.path;
  return 'Una acción necesita tu aprobación.';
};

const SAFE_CMD = /^\s*(ls|dir|cat|type|pwd|echo|whoami|hostname|ipconfig|ifconfig|ip\s|uname|node\s+-v|npm\s+-v|git\s+(status|log|diff|branch|remote)|where|which|tasklist|netstat|systeminfo)\b/i;
const cmdKey = c => (c.args.cwd || '') + '|' + String(c.args.command || '').trim().replace(/\s+/g, ' ');
function urlMentioned(history, url) {
  const u = String(url).trim();
  try { new URL(u); } catch { return false; }
  return history.some(h => h.role === 'user' && typeof h.content === 'string' && h.content.includes(u));
}

function previewFor(c, root) {
  try {
    const a = c.args;
    if (bt.isTool(c.name)) return [{ t: ' ', s: bt.describe(c.name, a) }, { t: '!', s: 'Controla el mouse y el teclado sobre la app. Al permitir, el Betatester queda autorizado durante 10 minutos (o hasta que detengas al agente).' }];
    if (mcp.isTool(c.name)) { const l = mcp.label(c.name); return [{ t: ' ', s: l.server + ' › ' + l.tool }, ...JSON.stringify(a, null, 2).slice(0, 1500).split('\n').map(x => ({ t: ' ', s: x })), { t: '!', s: 'Es una herramienta de un servidor MCP externo: puede leer o cambiar datos fuera de la app.' }]; }
    if (c.name === 'fetch_url') return [{ t: ' ', s: a.url }, { t: '!', s: 'El contenido de la página se enviará al modelo.' }];
    if (c.name === 'run_command') return [{ t: ' ', s: 'cwd: ' + (a.cwd || root) }, { t: '!', s: 'Los comandos no se pueden deshacer.' }];
    if (c.name === 'write_file') {
      const f = tools.safe(root, a.path);
      return fs.existsSync(f) ? diff.diff(fs.readFileSync(f, 'utf8'), a.content) : diff.added(a.content);
    }
    if (c.name === 'edit_file') {
      const old = fs.readFileSync(tools.safe(root, a.path), 'utf8');
      if (old.split(a.old).length - 1 !== 1) return [{ t: '!', s: 'El fragmento no coincide exactamente una vez.' }];
      return diff.diff(old, old.replace(a.old, () => a.new));
    }
    if (c.name === 'delete_path') return diff.listing(tools.safe(root, a.path), root);
  } catch (e) { require('../core/log').warn('vista previa de cambios', e); }
  return null;
}

function gitWarn(root, chatId) {
  if (gitChecked.has(chatId) || !fs.existsSync(path.join(root, '.git'))) return;
  gitChecked.add(chatId);
  execFile('git', ['status', '--porcelain'], { cwd: root }, (err, out) => {
    if (!err && out.trim()) emit({ type: 'notice', text: 'Esta carpeta es un repositorio git con cambios sin commit.' });
  });
}

// Si se pulsa Detener, la herramienta se abandona de inmediato aunque el servidor o el comando no respondan.
function raceAbort(signal, fn) {
  if (signal.aborted) return Promise.reject(Object.assign(new Error('Detenido.'), { name: 'AbortError' }));
  let off;
  const stop = new Promise((_, no) => { const f = () => no(Object.assign(new Error('Detenido.'), { name: 'AbortError' })); signal.addEventListener('abort', f, { once: true }); off = () => signal.removeEventListener('abort', f); });
  const run = Promise.resolve().then(fn);
  run.catch(() => {});
  return Promise.race([run, stop]).finally(() => off());
}

async function runAgent(text, s) {
  if (s.tab === 'work' && !state.workspace) return emit({ type: 'error', text: 'Elige un proyecto primero.' });
  const order = keyOrder(s.provider);
  if (!order.length) return emit({ type: 'error', text: 'Falta la API key de ' + PROVIDERS[s.provider].label });
  const abort = (state.abort = new AbortController());
  const chatTab = s.tab === 'chat';
  const mode = chatTab ? 'build' : s.mode;
  const allowed = [...(chatTab ? tools.onlyCommand() : tools.toolsFor(mode)), ...(!chatTab && mode === 'plan' ? [] : mcp.defs())];
  const root = chatTab ? os.homedir() : state.workspace;
  const history = histories[s.tab];
  if (!meta[s.tab]) { meta[s.tab] = { id: Date.now().toString(36), title: (text || s.files?.[0]?.name || 'Archivo').slice(0, 50) }; emit({ type: 'chat', id: meta[s.tab].id }); }
  meta[s.tab].provider = s.provider;
  meta[s.tab].model = s.model;
  meta[s.tab].usage ||= { input: 0, output: 0, cost: null };
  const cm = meta[s.tab];
  const um = buildUser(text, s.files, s);
  const mentioned = mentions.resolve(text).filter(n => allowed.some(t => t.name === n));
  history.push({ role: 'user', content: um.content, ...(um.atts.length ? { atts: um.atts } : {}), ...(um.files.length ? { files: um.files, shown: um.shown } : {}) });
  const maxSteps = Math.min(100, Math.max(1, parseInt(s.maxSteps) || 25));
  const compactAt = Math.max(0, parseInt(s.compactAt) || 0);
  const turn = { input: 0, output: 0, est: false };
  let ki = 0, permWarned = false, lastSig = '', streak = 0, ended = false, compactFailed = false;

  const base = () => ({
    provider: s.provider, model: s.model, key: getKey(s.provider, order[ki]), effort: s.effort, signal: abort.signal, customUrl: s.customUrl,
    onRetry: r => emit({ type: 'notice', text: `Reintentando (${r.attempt}/4) en ${Math.round(r.wait / 1000)} s… (${r.status === 'red' ? 'sin conexión' : 'HTTP ' + r.status})` })
  });
  const withFailover = async fn => {
    for (;;) {
      try { return await fn(); } catch (e) {
        if (ki + 1 < order.length && !abort.signal.aborted && /\b(401|402|403|429)\b|quota|credit|billing|insufficient|exceed|rate.?limit/i.test(e.message)) {
          ki++;
          setActive(s.provider, order[ki]);
          emit({ type: 'notice', text: `Key agotada o rechazada. Cambiando a "${order[ki]}".` });
          emit({ type: 'keys' });
          continue;
        }
        throw e;
      }
    }
  };
  const addUsage = u => {
    turn.input += u.input;
    turn.output += u.output;
    turn.est ||= !!u.est;
    const tot = cm.usage;
    tot.input += u.input;
    tot.output += u.output;
    const pr = priceFor(s.provider, s.model);
    if (pr) tot.cost = (tot.cost || 0) + (u.input * pr.in + u.output * pr.out) / 1e6;
    emit({ type: 'usage', turn: { ...turn }, total: { input: tot.input, output: tot.output, cost: tot.cost } });
  };
  const maybeCompact = async () => {
    if (!compactAt || compactFailed || compact.estimate(history) <= compactAt) return;
    const pl = compact.plan(history);
    if (!pl) return;
    const tr = compact.transcript(pl.old);
    try {
      const r = await withFailover(() => chat({ ...base(), system: 'Eres un asistente que resume conversaciones de trabajo con precisión.', history: [{ role: 'user', content: 'Resume esta conversación conservando: objetivo, decisiones, archivos creados o modificados, estado actual y pendientes. Máximo 400 palabras.\n\n' + tr }], tools: [], effort: 'auto' }));
      const summary = (r.text || '').trim();
      if (!summary) throw new Error('resumen vacío');
      addUsage(r.usage && r.usage.known ? r.usage : { input: Math.ceil(tr.length / 4), output: Math.ceil(summary.length / 4), est: true });
      compact.apply(history, pl.split, summary);
      saveChat(s.tab);
      emit({ type: 'notice', text: `Chat compactado: ${pl.old.length} mensajes resumidos.` });
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      compactFailed = true;
      emit({ type: 'notice', text: 'No se pudo compactar el chat: ' + e.message });
    }
  };

  try {
    const cmdCache = new Map();
    const turnFam = new Set();
    let epoch = 0, lastCmdKey = null;
    for (let step = 0; step < maxSteps; step++) {
      await maybeCompact();
      emit({ type: 'thinking' });
      const sys = systemPrompt(s.provider, mode, s.tab, skillsBlock(s.skills)) + (mentioned.length ? '\n\nEl usuario pidió usar estas herramientas MCP (las mencionó con #): ' + mentioned.join(', ') + '. Úsalas para resolver su petición.' : '') + (allowed.some(t => mcp.isTool(t.name)) ? '\n\nHerramientas MCP: al terminar, responde con un resumen breve y claro del resultado (estado, enlaces, nombres e identificadores importantes) en lenguaje natural, sin pegar JSON crudo. Si una llamada falla por falta de datos, corrígela y reintenta sin explicar cada intento.' : '');
      const r = await withFailover(() => chat({ ...base(), system: sys, history, tools: allowed, onToken: t => emit({ type: 'delta', text: t }) }));
      addUsage(r.usage && r.usage.known ? r.usage : { input: Math.ceil((sys.length + JSON.stringify(history).length) / 4), output: Math.ceil(((r.text || '').length + JSON.stringify(r.calls).length) / 4), est: true });
      emit({ type: 'assistant_end' });
      const results = [];
      let loopHit = false;
      for (const [i, c] of r.calls.entries()) {
        if (abort.signal.aborted) throw Object.assign(new Error('Detenido.'), { name: 'AbortError' });
        const uid = step + '-' + i;
        const readOnly = tools.READ_ONLY.has(c.name);
        const def = tools.find(c.name) || mcp.find(c.name);
        const detail = c.args.command || c.args.url || c.args.path || c.args.query || c.args.pattern || '';
        const logIt = st => { if (!chatTab) perms.log(root, st, c.name, detail); };
        let out, status = 'ok', problem = null, needs = false, canRemember = false, blocked = false, rulesNow = perms.EMPTY;
        const sig = c.name + JSON.stringify(c.args);
        streak = sig === lastSig ? streak + 1 : 1;
        lastSig = sig;
        if (!def) problem = 'Herramienta desconocida: ' + c.name;
        else if (c.bad) problem = 'Los argumentos llegaron incompletos o no son JSON válido. Vuelve a enviar la llamada completa.';
        else if (!allowed.some(t => t.name === c.name)) problem = 'No permitido en este modo.';
        else {
          const missing = (def.parameters.required || []).filter(k => c.args[k] == null);
          if (missing.length) problem = 'Faltan argumentos: ' + missing.join(', ') + '. Envíalos como JSON con esos nombres exactos.';
        }
        if (!problem && streak >= (bt.isTool(c.name) ? (c.name === 'test_look' || c.name === 'test_console' ? 10 : 6) : 3)) { problem = 'Acción repetida varias veces seguidas con los mismos argumentos; se detuvo para evitar un bucle.'; loopHit = true; }
        if (!problem && c.name === 'run_command') {
          const ck = cmdKey(c), hit = cmdCache.get(ck);
          if (hit && (ck === lastCmdKey || (SAFE_CMD.test(String(c.args.command)) && hit.epoch === epoch))) {
            results.push({ role: 'tool', id: c.id, content: hit.out + '\n[Resultado reutilizado: este comando ya se ejecutó en este turno y nada cambió desde entonces. No lo repitas; usa este resultado.]' });
            continue;
          }
        }
        if (!problem) {
          const P = chatTab ? { rules: perms.EMPTY, error: null } : perms.load(root);
          rulesNow = P.rules;
          if (P.error && !permWarned) { permWarned = true; emit({ type: 'notice', text: 'permisos.json inválido (' + P.error + '). Se preguntará todo.' }); }
          let decision = 'default';
          try { decision = perms.evaluate(P.rules, c.name, c.args, root); } catch {}
          if (decision === 'block') { problem = 'Bloqueado por las reglas de permisos.'; blocked = true; }
          else {
            canRemember = c.name === 'run_command' && perms.canRemember(c.args.command);
            const sess = canRemember && sessionAllow.has(c.args.command);
            if (readOnly) needs = false;
            else if (bt.isTool(c.name)) { needs = (bt.needsApproval(c.name) && (!state.btOk() || c.name === 'test_open')) || bt.alwaysAsk(c.name); canRemember = false; }
            else if (c.name === 'generate_image') needs = false;
            else if (mcp.isTool(c.name)) needs = !mcp.autoApprove(c.name);
            else if (c.name === 'delete_path') needs = true;
            else if (c.name === 'run_command') {
              const cls = perms.classify(c.args.command);
              const related = cls.eligible && cls.families.every(f => turnFam.has(f));
              needs = !(decision === 'allow' || sess || (decision === 'default' && (cls.safe || related)));
            }
            else if (c.name === 'fetch_url') needs = tools.isPrivateUrl(c.args.url) || !urlMentioned(history, c.args.url);
            else needs = decision === 'ask' ? true : !(decision === 'allow' || (!chatTab && s.autoEdits));
            // /permiso-chat all: se aprueba todo sin preguntar; solo siguen bloqueadas las reglas "block" y las direcciones privadas.
            if (s.autoAll === true && needs && !(c.name === 'fetch_url' && tools.isPrivateUrl(c.args.url))) { needs = false; canRemember = false; }
          }
        }
        let isNew = false;
        if (c.name === 'write_file' && !problem) { try { isNew = !fs.existsSync(tools.safe(root, c.args.path)); } catch {} }
        emit({ type: 'action', id: uid, name: c.name, args: c.args, isNew, ask: needs, preview: needs ? previewFor(c, root) : null, canRemember: needs && canRemember, sessionOnly: bt.isTool(c.name), desc: bt.isTool(c.name) ? bt.describe(c.name, c.args) : undefined });
        if (needs) notify('Falta tu permiso', askText(c), false, 'ask');
        if (problem) { out = 'Error: ' + problem; status = 'error'; if (blocked) logIt('bloqueada'); }
        else {
          let n = null;
          try {
            let ok = true, scope = null;
            if (needs) { const ans = await new Promise(res => pending.set(uid, res)); ok = ans.ok; scope = ans.scope; if (ok && bt.isTool(c.name)) state.btGrant(); }
            if (!ok) { out = 'El usuario rechazó esta acción.'; status = 'denied'; logIt('rechazada'); }
            else {
              if (needs && canRemember && scope) {
                if (bt.isTool(c.name)) state.btGrant();
                else if (scope === 'always' && !chatTab) perms.addCommand(root, c.args.command);
                else sessionAllow.add(c.args.command);
              }
              logIt(needs ? 'aprobada' : 'permitida por regla');
              if (needs && c.name === 'run_command') { const cl = perms.classify(c.args.command); if (cl.eligible) cl.families.forEach(f => turnFam.add(f)); }
              if (perms.MUT.has(c.name) && !chatTab) {
                gitWarn(root, cm.id);
                n = backup.record(backupsDir(), cm.id, root, c.name, tools.safe(root, c.args.path), c.args.path);
              }
              out = String(await raceAbort(abort.signal, () => mcp.isTool(c.name) ? mcp.run(c.name, c.args, abort.signal) : tools.run(c.name, c.args, root, abort.signal, { skip: rel => perms.isBlocked(rulesNow, rel), allowPrivate: c.name === 'fetch_url' && tools.isPrivateUrl(c.args.url) })));
              if (c.name === 'run_command') { cmdCache.set(cmdKey(c), { out, epoch }); lastCmdKey = cmdKey(c); }
              else if (perms.MUT.has(c.name)) epoch++;
            }
          } catch (err) {
            out = 'Error: ' + err.message; status = 'error';
            if (n) backup.discard(backupsDir(), cm.id, n);
          }
        }
        emit({ type: 'action_done', id: uid, status, text: out.slice(0, mcp.isTool(c.name) || !(tools.find(c.name) || bt.isTool(c.name)) ? 20000 : 3000), name: c.name, path: c.args.path });
        results.push({ role: 'tool', id: c.id, content: out });
      }
      if (abort.signal.aborted) throw Object.assign(new Error('Detenido.'), { name: 'AbortError' });
      history.push({ role: 'assistant', content: r.text, calls: r.calls, raw: r.raw, ...(r.rt ? { rt: r.rt } : {}) }, ...results);
      saveChat(s.tab);
      if (loopHit) { emit({ type: 'notice', text: 'Bucle detectado: el modelo repitió la misma acción 3 veces. Se detuvo el turno.' }); notify('Se detuvo', 'Bucle detectado: el modelo repetía la misma acción.', false, 'err'); ended = 'loop'; break; }
      if (!r.calls.length) { ended = true; break; }
    }
    if (!ended) { emit({ type: 'notice', text: `Se alcanzó el límite de ${maxSteps} pasos. Escribe "continúa" para seguir.` }); notify('Se detuvo', `Alcanzó el límite de ${maxSteps} pasos. Escribe "continúa" para seguir.`, false, 'err'); }
    else if (ended !== 'loop') notify('Listo', meta[s.tab]?.title ? `«${meta[s.tab].title}» terminó.` : 'Tu respuesta está lista.', false, 'ok');
    emit({ type: 'done' });
  } catch (err) {
    emit({ type: 'assistant_end' });
    emit({ type: 'error', text: err.name === 'AbortError' ? 'Detenido.' : err.message });
    if (err.name !== 'AbortError') notify('Se detuvo con un error', err.message, false, 'err');
  } finally {
    saveChat(s.tab);
  }
}

module.exports = { runAgent, askText };
