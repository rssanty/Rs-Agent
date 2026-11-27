const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { spawn, spawnSync } = require('child_process');
const win = require('./win');
const grid = require('./grid');
const detect = require('./detect');
const cdp = require('./cdp');
const scanner = require('./scan');
const icons = require('./icons');
const watch = require('./watch');
const overlay = require('./overlay');
const imgdiff = require('./diff');
const a11y = require('./a11y');

const IS_WIN = process.platform === 'win32';
const newState = name => ({ name, child: null, exited: false, exitCode: null, logs: '', logTotal: 0, logSeen: 0, win: null, own: false, full: null, view: null, shots: [], n: 0, mode: 'native', cdp: null, inproc: false, browser: null, dir: null, lastLog: [], lastOpen: null, dirty: false, before: new Set(), loadMs: null, perfPrev: null, baseline: null, mainWin: null, dlgMode: null });
const SESSIONS = new Map();
let S = newState('principal');
SESSIONS.set('principal', S);
function use(name) {
  name = String(name || 'principal').trim().slice(0, 30) || 'principal';
  let st = SESSIONS.get(name);
  if (!st) { st = newState(name); SESSIONS.set(name, st); }
  S = st;
  return st;
}

const abortError = () => Object.assign(new Error('Detenido.'), { name: 'AbortError' });
const sleep = (ms, signal) => new Promise((res, rej) => {
  if (signal && signal.aborted) return rej(abortError());
  const t = setTimeout(res, ms);
  if (signal) signal.addEventListener('abort', () => { clearTimeout(t); rej(abortError()); }, { once: true });
});

const tail = () => S.logs.slice(-600).trim();
const native = () => { if (!win.supported) throw new Error(win.NOT_SUPPORTED); };
const windows = async signal => (await win.list(signal)).filter(w => w.pid !== process.pid);
const fmtLog = L => L.map(e => `[${e.t}] ${e.kind}${e.n > 1 ? ' ×' + e.n : ''}: ${e.text}`).join('\n');

function friendly(e) {
  const m = String(e.message);
  if (/\bgone\b/.test(m)) return new Error('La ventana ya no existe (¿se cerró la app?). Usa test_open de nuevo.');
  if (/nofocus/.test(m)) return new Error('No pude poner la ventana al frente. Ciérrala o restáurala y reintenta.');
  if (/outside/.test(m)) return new Error('El punto queda fuera de la ventana.');
  if (/se cerró/.test(m)) return new Error('La app o el navegador se cerró. Usa test_open de nuevo.');
  return e;
}

// Ejecuta fn con una señal que se corta sola si vigilar el proceso lo da por muerto o inactivo.
// Devuelve { value, report, verdict }: si value es null, report explica qué hizo la app.
async function guarded(ctx, before, limitS, fn, watchWin = true) {
  if (!S.child) return { value: await fn(ctx.signal), report: '', verdict: null, windowSeen: false };
  const ctl = new AbortController();
  const link = () => ctl.abort();
  ctx.signal && ctx.signal.addEventListener('abort', link, { once: true });
  const mon = watch.start({
    child: S.child, root: ctx.root, logSize: () => S.logTotal, isExited: () => S.exited, exitCode: () => S.exitCode, tail,
    fresh: async () => (win.supported ? (await windows()).filter(w => !before.has(w.hwnd)).length : null),
    ...(watchWin ? { onWindow: () => ctl.abort() } : { fresh: undefined }),
    onVerdict: () => ctl.abort()
  });
  let value = null, err = null;
  try { value = await fn(ctl.signal); } catch (e) { err = e; }
  mon.stop();
  ctx.signal && ctx.signal.removeEventListener('abort', link);
  const byMonitor = !!(mon.verdict() || mon.windowSeen()) && !(ctx.signal && ctx.signal.aborted);
  if (err && !(err.name === 'AbortError' && byMonitor)) {
    if (err.name === 'AbortError') throw err;
    err.message += '\n\n' + await mon.report(limitS);
    throw err;
  }
  return { value, report: value || !mon.verdict() ? '' : await mon.report(limitS), verdict: mon.verdict(), windowSeen: mon.windowSeen() };
}

function startProc(cmd, cwd, env) {
  const st = S;
  S.logs = '';
  S.logTotal = 0;
  S.logSeen = 0;
  S.exited = false;
  S.exitCode = null;
  const c = spawn(cmd, { cwd, shell: true, stdio: ['ignore', 'pipe', 'pipe'], detached: !IS_WIN, env: env ? { ...process.env, ...env } : process.env });
  const add = d => { st.logs = (st.logs + d).slice(-4000); st.logTotal += String(d).length; };
  c.stdout.on('data', add);
  c.stderr.on('data', add);
  c.on('error', e => add('error al ejecutar: ' + e.message));
  c.on('exit', code => { if (st.child === c) { st.exited = true; st.exitCode = code; } });
  S.child = c;
}

function killProc(child) {
  if (!child || !child.pid) return Promise.resolve();
  if (IS_WIN) return win.killTree(child.pid);
  try { process.kill(-child.pid, 'SIGTERM'); } catch { try { child.kill('SIGTERM'); } catch {} }
  return Promise.resolve();
}

function ping(url) {
  return new Promise(res => {
    const lib = url.startsWith('https') ? https : http;
    const r = lib.get(url, { timeout: 1500 }, resp => { resp.resume(); res(true); });
    r.on('error', () => res(false));
    r.on('timeout', () => { r.destroy(); res(false); });
  });
}

function urlCandidates(url) {
  const set = new Set();
  const add = u => { set.add(u); set.add(u.replace('localhost', '127.0.0.1')); };
  if (url) add(url);
  for (const m of S.logs.matchAll(/https?:\/\/(?:localhost|127\.0\.0\.1):\d+\/?/g)) add(m[0]);
  return [...set];
}

async function waitUrl(url, timeoutMs, signal) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    for (const u of urlCandidates(url)) if (await ping(u)) return u;
    if (S.exited) throw new Error('El servidor terminó antes de responder.\n' + tail());
    await sleep(500, signal);
  }
  throw new Error(`El servidor no respondió en ${Math.round(timeoutMs / 1000)} s.\n` + tail());
}

async function waitNew(before, title, timeoutMs, signal) {
  const end = Date.now() + timeoutMs;
  const fresh = async () => (await windows(signal)).filter(w => !before.has(w.hwnd));
  while (Date.now() < end) {
    if ((await fresh()).length) {
      await sleep(1200, signal);
      let f = await fresh();
      if (title) { const t = f.filter(w => w.title.toLowerCase().includes(String(title).toLowerCase())); if (t.length) f = t; }
      if (f.length) return f.sort((a, b) => b.w * b.h - a.w * a.h)[0];
    }
    await sleep(500, signal);
  }
  return null;
}

async function openBrowserNative(url, before, signal) {
  if (!/^(https?|file):\/\/[^\s"&|<>^]+$/.test(url)) throw new Error('URL inválida: ' + url);
  native();
  const launch = c => spawn(c, { shell: true, stdio: 'ignore', detached: !IS_WIN }).on('error', () => {});
  launch(IS_WIN ? `start "" msedge --new-window --app="${url}"` : `xdg-open "${url}"`);
  let w = await waitNew(before, null, 12000, signal);
  if (!w && IS_WIN) {
    launch(`start "" "${url}"`);
    w = await waitNew(before, null, 8000, signal);
  }
  if (!w) {
    const fg = await win.foreground(signal);
    w = (await windows(signal)).find(x => x.hwnd === fg);
  }
  if (!w) throw new Error('No encontré la ventana del navegador.');
  return w;
}

async function open(a, ctx) {
  if (a.session) use(a.session);
  const t0 = Date.now();
  S.lastOpen = { ...a, session: S.name };
  await close(true, ctx.signal);
  const before = win.supported ? new Set((await windows(ctx.signal)).map(w => w.hwnd)) : new Set();
  if (a.attach) {
    if (a.port) {
      S.cdp = await cdp.attach(Number(a.port), { title: a.title, timeout: 8000, signal: ctx.signal });
      if (!S.cdp) throw new Error(`No hay nada escuchando en el puerto de depuración ${a.port}.`);
      S.mode = 'cdp';
    } else {
      native();
      if (!a.title) throw new Error('attach requiere title (o port si la app tiene depuración remota).');
      const w = (await windows(ctx.signal)).find(x => x.title.toLowerCase().includes(String(a.title).toLowerCase()));
      if (!w) throw new Error(`No hay ninguna ventana con "${a.title}".`);
      S.win = w;
    }
    S.own = false;
  } else {
    const info = detect.detect(ctx.root);
    const electronCmd = /\belectron\b/i.test(a.command || '');
    const isWeb = !!a.url || (info.kind === 'web' && !electronCmd);
    const url = a.url || (info.kind === 'web' ? info.url : null);
    const cmd = a.command || info.run;
    if (info.kind === 'console' && !a.command && !a.url) throw new Error('Este proyecto es de consola y no tiene ventana. Pruébalo con run_command.');
    if (!cmd && !(isWeb && url)) throw new Error('No sé cómo ejecutar este proyecto. Pasa command (y url si es web).');
    if (isWeb) {
      if (cmd) startProc(cmd, ctx.root);
      let ready = url;
      if (!url.startsWith('file:')) {
        const g = await guarded(ctx, before, 60, sig => waitUrl(url, 60000, sig), false);
        if (!g.value) throw new Error(g.report);
        ready = g.value;
      }
      const bin = cdp.findBrowser();
      if (bin) {
        const b = await cdp.launchBrowser(bin, ready, ctx.signal);
        S.cdp = b.cdp; S.browser = b.child; S.dir = b.dir; S.mode = 'cdp';
      } else if (process.versions.electron) {
        const b = await cdp.launchInternal(ready);
        S.cdp = b.cdp; S.inproc = true; S.mode = 'cdp';
      } else {
        S.win = await openBrowserNative(ready, before, ctx.signal);
      }
    } else {
      const electron = info.stack === 'Electron' || /\belectron\b/i.test(cmd || '');
      const port = electron ? await cdp.freePort() : null;
      startProc(cmd, ctx.root, electron ? { RSAGENT_CDP_PORT: String(port), NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --require "${path.join(__dirname, 'inject.js').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1').replace(/\\/g, '/')}"`.trim() } : null);
      if (electron) {
        const g = await guarded(ctx, before, 30, sig => cdp.attach(port, { title: a.title, timeout: 30000, signal: sig }));
        S.cdp = g.value;
        if (S.cdp) S.mode = 'cdp';
        else if (g.verdict) throw new Error(g.report);
      }
      if (S.mode !== 'cdp') {
        native();
        const g = await guarded(ctx, before, 40, sig => waitNew(before, a.title, 40000, sig));
        S.win = g.value;
        if (!S.win && g.windowSeen) S.win = await waitNew(before, a.title, 15000, ctx.signal);
        if (!S.win) throw new Error(g.report || 'No apareció ninguna ventana.\n' + tail());
      }
    }
    S.own = true;
  }
  if (S.mode === 'cdp') {
    const end = Date.now() + 8000;
    while (Date.now() < end) {
      let st = null;
      try { st = await S.cdp.eval('({ rs: document.readyState, w: innerWidth, u: location.href })'); } catch {}
      if (st && st.rs !== 'loading' && st.w > 0 && st.u !== 'about:blank') break;
      await sleep(250, ctx.signal);
    }
  }
  S.full = null;
  S.view = null;
  let seen;
  try { seen = await look({}, ctx); } catch (e) { if (e.name === 'AbortError') throw e; seen = 'No pude leer la pantalla todavía: ' + e.message; }
  S.loadMs = Date.now() - t0;
  S.dirty = false;
  S.perfPrev = null;
  S.baseline = null;
  S.mainWin = null;
  S.dlgMode = null;
  await installOverlay();
  const errDlg = S.mode !== 'cdp' && S.win && S.win.w < 900 && /error|fatal|crash|exception|failed|cannot|unable|no se pudo|fallo/i.test(S.win.title || '');
  const head = (errDlg ? 'Atención: parece un diálogo de error de la app, no su interfaz normal. Lee el mensaje de abajo.\n' : '') + (S.mode === 'cdp' ? `Ventana lista (modo DOM, rápido, ve iconos y consola): "${S.win && S.win.title}" ${S.win && S.win.w}×${S.win && S.win.h}.` : `Ventana lista: "${S.win.title}" ${S.win.w}×${S.win.h}.`);
  return head + ` Arranque: ${(S.loadMs / 1000).toFixed(1)} s. Marco azul "Rs Studios AI" = app en prueba.` + '\n\n' + seen;
}

function processErrors() {
  const n = S.logTotal - S.logSeen;
  S.logSeen = S.logTotal;
  if (n <= 0) return '';
  const lines = S.logs.slice(-Math.min(n, S.logs.length)).split('\n').map(l => l.trim()).filter(l => /error|exception|traceback|fatal|warn|cannot|failed|unhandled/i.test(l));
  return lines.length ? 'Salida del proceso con errores:\n' + lines.slice(-10).map(l => l.slice(0, 300)).join('\n') : '';
}

async function lookCdp(a, ctx) {
  if (!S.cdp || S.cdp.closed) throw friendly(new Error('se cerró'));
  if (S.cdp.dialog) return dialogText(S.cdp.dialog);
  let info;
  try { info = await S.cdp.scanAll(scanner.source); } catch (e) { if (/cerró/.test(e.message)) throw friendly(e); await sleep(400, ctx.signal); info = await S.cdp.scanAll(scanner.source); }
  S.win = { hwnd: 0, title: info.title || info.url, w: info.vw, h: info.vh };
  let region = { x: 0, y: 0, w: info.vw, h: info.vh }, g = grid.autoGrid(info.vw, info.vh), label = 'completa';
  if (a.zoom) {
    const c = grid.parseCell(a.zoom);
    if (!S.full || !grid.inGrid(c, S.full.cols, S.full.rows)) throw new Error('zoom necesita una vista completa previa y una celda válida "columna,fila".');
    region = grid.zoomRegion(S.full, c);
    g = grid.autoGrid(region.w, region.h, 50, 12);
    label = `zoom en celda ${c.col},${c.row}`;
  }
  const rel = nextShot(ctx.root);
  try { await S.cdp.shot(path.join(ctx.root, rel)); S.shots.push(rel.split(path.sep).join('/')); } catch {}
  const view = grid.buildDomView({ region, cols: g.cols, rows: g.rows, items: info.items });
  S.view = view;
  if (!a.zoom) S.full = { cols: g.cols, rows: g.rows, w: info.vw, h: info.vh };
  let out = grid.render({ win: S.win, view, label, dom: true });
  out += '\nCaptura #' + S.n + (S.shots.length ? ' (' + S.shots[S.shots.length - 1] + ')' : '');
  if (info.scrollMax > 0) out += `\nScroll vertical: ${info.scrollY}/${info.scrollMax} px.`;
  const errs = S.cdp.fresh();
  if (errs.length) out += `\n\nConsola (${errs.length} nuevo${errs.length > 1 ? 's' : ''}):\n` + fmtLog(errs);
  const pe = processErrors();
  if (pe) out += '\n\n' + pe;
  return out;
}

async function look(a, ctx) {
  await autoRestore();
  if (S.mode === 'cdp') return lookCdp(a, ctx);
  if (!S.win) throw new Error('No hay ventana abierta. Usa test_open primero.');
  native();
  const w0 = S.win;
  let region = { x: 0, y: 0, w: w0.w, h: w0.h }, scale = 1, g = grid.autoGrid(w0.w, w0.h), label = 'completa';
  if (a.zoom) {
    const c = grid.parseCell(a.zoom);
    if (!S.full || !grid.inGrid(c, S.full.cols, S.full.rows)) throw new Error('zoom necesita una vista completa previa y una celda válida "columna,fila".');
    region = grid.zoomRegion(S.full, c);
    scale = 2;
    g = grid.autoGrid(region.w, region.h, 50, 12);
    label = `zoom en celda ${c.col},${c.row}`;
  }
  const rel = nextShot(ctx.root);
  let res;
  await overlay.suspend();
  try { res = await win.snap({ hwnd: S.win.hwnd, region, scale, file: path.join(ctx.root, rel), lang: a.lang }, ctx.signal); } catch (e) { throw friendly(e); } finally { overlay.resume(); }
  S.win = { ...S.win, ...res.win };
  S.shots.push(rel.split(path.sep).join('/'));
  let words = res.words;
  const ui = await uiaItems(region, scale, ctx.signal);
  try {
    const ic = icons.findIcons(path.join(ctx.root, rel), words, { scale });
    const ic2 = ic.filter(b => !ui.some(u => b.x + b.w / 2 >= u.x && b.x + b.w / 2 <= u.x + u.w && b.y + b.h / 2 >= u.y && b.y + b.h / 2 <= u.y + u.h));
    words = icons.dropJunkInside(words, ic2).concat(ic2.map((b, i) => ({ t: '[icono?]', x: b.x, y: b.y, w: b.w, h: b.h, l: 900000 + i })));
  } catch {}
  words = words.concat(uiaWords(ui, words));
  const view = grid.buildView({ region, cols: g.cols, rows: g.rows, words, scale });
  S.view = view;
  if (!a.zoom) S.full = { cols: g.cols, rows: g.rows, w: S.win.w, h: S.win.h };
  let out = grid.render({ win: S.win, view, label });
  out += '\nCaptura #' + S.n + ' (' + S.shots[S.shots.length - 1] + ')';
  const pe = processErrors();
  if (pe) out += '\n\n' + pe;
  return out;
}

async function afterAction(msg, ctx, extra = 0) {
  await sleep((S.mode === 'cdp' ? 150 : 400) + extra, ctx.signal);
  try { return msg + '\n\nPantalla ahora:\n' + await look({}, ctx); } catch (e) { if (e.name === 'AbortError') throw e; return msg + '\n(No pude leer la pantalla: ' + e.message + ')'; }
}

function point(a) {
  const v = S.view;
  if (!v) throw new Error('Primero usa test_look.');
  if (a.item != null) {
    const it = v.items.find(i => i.id === Number(a.item));
    if (!it) throw new Error(`No existe el elemento #${a.item} en la vista actual.`);
    return { x: it.x, y: it.y, label: `#${it.id} "${it.text.slice(0, 40)}"` };
  }
  if (a.cell != null) {
    const c = grid.parseCell(a.cell);
    if (!grid.inGrid(c, v.cols, v.rows)) throw new Error(`Celda fuera de la cuadrícula (${v.cols} columnas × ${v.rows} filas).`);
    return { ...grid.cellCenter(v, c), label: `celda ${c.col},${c.row}` };
  }
  return null;
}

function live() {
  if (S.mode === 'cdp') { if (!S.cdp || S.cdp.closed) throw friendly(new Error('se cerró')); if (S.cdp.dialog) throw new Error(dialogText(S.cdp.dialog)); return; }
  if (!S.win) throw new Error('No hay ventana abierta. Usa test_open primero.');
  native();
}

async function click(a, ctx) {
  live();
  const p = point(a);
  if (!p) throw new Error('Indica item o cell.');
  try {
    if (S.mode === 'cdp') await S.cdp.click(p.x, p.y, { button: a.button === 'right' ? 'right' : 'left', count: a.double ? 2 : 1 });
    else await win.click(S.win.hwnd, p.x, p.y, { button: a.button === 'right' ? 1 : 0, count: a.double ? 2 : 1 }, ctx.signal);
  } catch (e) { throw friendly(e); }
  return afterAction(`Clic ${a.button === 'right' ? 'derecho ' : ''}${a.double ? 'doble ' : ''}en ${p.label}.`, ctx);
}

async function type(a, ctx) {
  live();
  const text = String(a.text);
  if (text.length > 2000) throw new Error('Texto demasiado largo (máx. 2000).');
  try { if (S.mode === 'cdp') await S.cdp.type(text); else await win.type(S.win.hwnd, text, ctx.signal); } catch (e) { throw friendly(e); }
  return afterAction(`Texto escrito (${text.length} caracteres).`, ctx);
}

async function key(a, ctx) {
  live();
  try { if (S.mode === 'cdp') await S.cdp.key(a.keys); else await win.keys(S.win.hwnd, a.keys, ctx.signal); } catch (e) { throw friendly(e); }
  return afterAction(`Tecla ${a.keys}.`, ctx);
}

async function scroll(a, ctx) {
  live();
  const p = point(a) || { x: Math.round(S.win.w / 2), y: Math.round(S.win.h / 2) };
  const amount = Math.min(20, Math.max(1, parseInt(a.amount) || 3));
  try {
    if (S.mode === 'cdp') await S.cdp.wheel(p.x, p.y, (a.direction === 'up' ? -1 : 1) * 120 * amount);
    else await win.wheel(S.win.hwnd, p.x, p.y, (a.direction === 'up' ? 1 : -1) * 120 * amount, ctx.signal);
  } catch (e) { throw friendly(e); }
  return afterAction(`Desplazado ${a.direction === 'up' ? 'arriba' : 'abajo'} ×${amount}.`, ctx);
}

function consoleText() {
  const L = S.cdp ? S.cdp.log : S.lastLog;
  return L.length ? fmtLog(L.slice(-50)) : '';
}

function consoleReport() {
  const parts = [];
  if (S.mode === 'cdp' || S.lastLog.length) {
    const t = consoleText();
    parts.push(t ? 'Consola del navegador/app (errores, avisos y fallos de red):\n' + t : 'Consola del navegador/app: sin errores ni avisos registrados.');
  } else parts.push('Sin consola de navegador: esta ventana no es web/Electron. Solo hay salida del proceso.');
  if (S.logs.trim()) parts.push('Salida del proceso (últimas líneas):\n' + S.logs.slice(-1200).trim());
  S.logSeen = S.logTotal;
  if (S.cdp) S.cdp.seenSeq = S.cdp.seq;
  return parts.join('\n\n');
}

async function close(silent, signal) {
  const had = !!(S.win || S.child || S.cdp);
  overlay.hide(S.name);
  if (S.cdp) {
    S.lastLog = S.cdp.log.slice(-100);
    if (S.own && !S.inproc) { try { await S.cdp.send('Browser.close', {}, 1500); } catch {} }
    else if (!S.own) { try { await S.cdp.overlay(false); await S.cdp.resize(0); } catch {} }
    S.cdp.close();
  } else if (S.win && S.own && win.supported) {
    try { await win.closeWindow(S.win.hwnd, signal); await sleep(400, signal); } catch (e) { if (e.name === 'AbortError') throw e; }
  }
  if (S.browser) { const b = S.browser; await killProc(b); await waitDead(b.pid); }
  if (S.child) { const c = S.child; await killProc(c); await waitDead(c.pid); }
  if (S.dir) { const d = S.dir; setTimeout(() => fs.rm(d, { recursive: true, force: true }, () => {}), 1500); }
  S.child = null; S.browser = null; S.dir = null; S.cdp = null; S.inproc = false;
  S.win = null;
  S.mode = 'native';
  S.full = null;
  S.view = null;
  S.exited = false;
  S.mainWin = null;
  S.dlgMode = null;
  S.baseline = null;
  return silent ? '' : had ? 'App cerrada por completo.' : 'No había ninguna app abierta.';
}

function shutdown() {
  overlay.destroy();
  for (const c of [...SESSIONS.values()].flatMap(x => [x.child, x.browser])) {
    if (!c || !c.pid) continue;
    if (IS_WIN) spawnSync('taskkill', ['/PID', String(c.pid), '/T', '/F'], { windowsHide: true });
    else { try { process.kill(-c.pid, 'SIGTERM'); } catch { try { c.kill('SIGTERM'); } catch {} } }
  }
  for (const x of SESSIONS.values()) if (x.dir) { try { fs.rmSync(x.dir, { recursive: true, force: true }); } catch {} }
}

// ---------- ayudas ----------
// Nombre de captura que no existe todavía: nunca se pisan capturas de pruebas anteriores.
function nextShot(root) {
  let rel;
  do { S.n++; rel = path.join('.agente', 'screens', String(S.n).padStart(3, '0') + '.png'); } while (fs.existsSync(path.join(root, rel)));
  return rel;
}

async function waitDead(pid, ms = 5000) {
  if (!pid) return;
  const end = Date.now() + ms, t0 = Date.now();
  let killed = false;
  while (Date.now() < end) {
    try { process.kill(pid, 0); } catch { return; }
    if (!IS_WIN && !killed && Date.now() - t0 > 2500) { killed = true; try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch {} } }
    await new Promise(r => setTimeout(r, 150));
  }
}

const alive = st => !!(st.win || st.child || st.cdp);

async function installOverlay() {
  const st = S;
  try {
    if (win.supported) { try { for (const w of await windows()) st.before.add(w.hwnd); } catch {} }
    if (st.mode === 'cdp' && st.cdp) await st.cdp.overlay(true);
    else if (st.win && win.supported) overlay.show(st.name, async () => { if (!st.win) return null; const l = await win.list(); return l.find(w => w.hwnd === st.win.hwnd) || null; });
  } catch {}
}

const dialogText = d => `Hay un diálogo de JavaScript abierto (${d.type}): "${d.message}"${d.type === 'prompt' ? ` (valor por defecto "${d.def || ''}")` : ''}. Usa test_dialog con action accept o dismiss${d.type === 'prompt' ? ' (y text para responder)' : ''}.`;

const UIA_ES = { Button: 'botón', SplitButton: 'botón', MenuItem: 'menú', TabItem: 'pestaña', CheckBox: 'casilla', RadioButton: 'radio', Hyperlink: 'enlace', Edit: 'campo', ComboBox: 'desplegable', ListItem: 'elemento', Slider: 'deslizador', TreeItem: 'nodo' };

// Elementos del árbol de accesibilidad (Windows) en coordenadas de la imagen capturada.
async function uiaItems(region, scale, signal) {
  if (!win.uia || !S.win || !S.win.hwnd) return [];
  try {
    const els = await win.uia(S.win.hwnd, signal, S.win);
    return els.map(e => ({ t: String(e.t), ty: e.ty, x: (e.x - region.x) * scale, y: (e.y - region.y) * scale, w: e.w * scale, h: e.h * scale }))
      .filter(u => { const cx = u.x + u.w / 2, cy = u.y + u.h / 2; return cx >= 0 && cy >= 0 && cx <= region.w * scale && cy <= region.h * scale; });
  } catch (e) { if (e && e.name === 'AbortError') throw e; return []; }
}

// Solo añade los que el OCR no leyó (iconos y botones sin texto visible).
function uiaWords(ui, words) {
  const out = [];
  ui.forEach((u, i) => {
    const q = u.t.toLowerCase();
    const seen = words.some(w => { const cx = w.x + w.w / 2, cy = w.y + w.h / 2; return cx >= u.x && cx <= u.x + u.w && cy >= u.y && cy <= u.y + u.h && q.includes(String(w.t).toLowerCase()) && !/^\[icono/.test(w.t); });
    if (!seen) out.push({ t: `[${UIA_ES[u.ty] || u.ty}] ${u.t}`, x: u.x, y: u.y, w: u.w, h: u.h, l: 700000 + i });
  });
  return out;
}

async function restoreMain() {
  if (!S.mainWin) return;
  S.win = S.mainWin;
  S.mode = S.dlgMode || 'native';
  S.mainWin = null;
  S.dlgMode = null;
  S.full = null;
  S.view = null;
}

async function autoRestore() {
  if (!S.mainWin || !win.supported || !S.win) return;
  let list;
  try { list = await windows(); } catch { return; }
  if (!list.some(w => w.hwnd === S.win.hwnd)) await restoreMain();
}

function pointTo(a, from) {
  const v = S.view;
  if (a.to_item != null) {
    const it = v.items.find(i => i.id === Number(a.to_item));
    if (!it) throw new Error(`No existe el elemento #${a.to_item} en la vista actual.`);
    return { x: it.x, y: it.y, label: `#${it.id} "${it.text.slice(0, 40)}"` };
  }
  if (a.to_cell != null) {
    const c = grid.parseCell(a.to_cell);
    if (!grid.inGrid(c, v.cols, v.rows)) throw new Error(`Celda de destino fuera de la cuadrícula (${v.cols} columnas × ${v.rows} filas).`);
    return { ...grid.cellCenter(v, c), label: `celda ${c.col},${c.row}` };
  }
  if (a.dx != null || a.dy != null) return { x: from.x + (Number(a.dx) || 0), y: from.y + (Number(a.dy) || 0), label: `desplazamiento ${Number(a.dx) || 0},${Number(a.dy) || 0} px` };
  return null;
}

// ---------- varias apps, reinicio y cambios de código ----------
function sessionsInfo() {
  return [...SESSIONS.values()].map(st => `${st === S ? '→' : ' '} ${st.name}: ${alive(st) ? `${st.mode === 'cdp' ? 'DOM' : 'nativa'}${st.win && st.win.title ? ` · "${String(st.win.title).slice(0, 40)}"` : ''}` : 'sin app'}`).join('\n');
}

async function useSession(a, ctx) {
  if (!a.name) return 'Sesiones de prueba (la activa lleva →):\n' + sessionsInfo() + '\nCambia o crea una con test_use name; test_open con session abre otra app sin cerrar las demás.';
  use(a.name);
  const head = `Sesión activa: "${S.name}".\n` + sessionsInfo();
  if (!alive(S)) return head + '\nEsta sesión no tiene app: usa test_open.';
  const f = await freshen(ctx);
  if (f) return f;
  try { return head + '\n\n' + await look({}, ctx); } catch (e) { if (e.name === 'AbortError') throw e; return head; }
}

function markDirty() { for (const st of SESSIONS.values()) if (alive(st) && st.lastOpen) st.dirty = true; }

async function restart(ctx) {
  if (!S.lastOpen) throw new Error('No hay ninguna app que reiniciar. Usa test_open primero.');
  const args = S.lastOpen;
  await close(true, ctx.signal);
  return 'App cerrada por completo y abierta de nuevo.\n\n' + await open(args, ctx);
}

async function freshen(ctx) {
  if (!S.dirty || !S.lastOpen || !alive(S)) return null;
  const r = await restart(ctx);
  return 'Cambiaste el código: cerré la app por completo y la abrí de nuevo con la versión nueva. Los números # cambiaron: repite tu acción con esta pantalla.\n\n' + r;
}

async function closeAll(ctx) {
  const cur = S;
  for (const st of [...SESSIONS.values()]) { S = st; await close(true, ctx && ctx.signal); }
  S = cur;
  return 'Todas las apps de prueba cerradas por completo.';
}

// ---------- hover, arrastrar, rellenar, seleccionar, subir ----------
async function hover(a, ctx) {
  live();
  const p = point(a);
  if (!p) throw new Error('Indica item o cell.');
  try { if (S.mode === 'cdp') await S.cdp.hover(p.x, p.y); else await win.move(S.win.hwnd, p.x, p.y, ctx.signal); } catch (e) { throw friendly(e); }
  return afterAction(`Mouse sobre ${p.label}.`, ctx, 500);
}

async function drag(a, ctx) {
  live();
  const p = point(a);
  if (!p) throw new Error('Indica de dónde arrastrar con item o cell.');
  const q = pointTo(a, p);
  if (!q) throw new Error('Indica el destino con to_item, to_cell o dx/dy.');
  let html5 = false;
  try {
    if (S.mode === 'cdp') html5 = await S.cdp.drag(p.x, p.y, q.x, q.y);
    else await win.drag(S.win.hwnd, p.x, p.y, q.x, q.y, ctx.signal);
  } catch (e) { throw friendly(e); }
  return afterAction(`Arrastrado de ${p.label} a ${q.label}${html5 ? ' (arrastrar y soltar HTML5)' : ''}.`, ctx);
}

async function fill(a, ctx) {
  live();
  const p = point(a);
  if (!p) throw new Error('Indica item o cell del campo.');
  const text = String(a.text == null ? '' : a.text);
  if (text.length > 2000) throw new Error('Texto demasiado largo (máx. 2000).');
  try {
    if (S.mode === 'cdp') {
      await S.cdp.click(p.x, p.y);
      await S.cdp.key('ctrl+a');
      await S.cdp.key('backspace');
      if (text) await S.cdp.type(text);
      if (a.submit) await S.cdp.key('enter');
    } else {
      await win.click(S.win.hwnd, p.x, p.y, {}, ctx.signal);
      await win.keys(S.win.hwnd, 'ctrl+a', ctx.signal);
      await win.keys(S.win.hwnd, 'backspace', ctx.signal);
      if (text) await win.type(S.win.hwnd, text, ctx.signal);
      if (a.submit) await win.keys(S.win.hwnd, 'enter', ctx.signal);
    }
  } catch (e) { throw friendly(e); }
  return afterAction(`Campo ${p.label} ${text ? 'rellenado (' + text.length + ' caracteres)' : 'vaciado'}${a.submit ? ' y enviado con Enter' : ''}.`, ctx);
}

async function select(a, ctx) {
  live();
  const p = point(a);
  if (!p) throw new Error('Indica item o cell del desplegable.');
  if (a.option == null) throw new Error('Indica option (texto o valor).');
  let msg;
  if (S.mode === 'cdp') {
    const r = await S.cdp.selectAt(p.x, p.y, a.option);
    if (!r.ok) throw new Error(r.why);
    msg = `Seleccionado "${r.label}" en ${p.label}.`;
  } else {
    try {
      await win.click(S.win.hwnd, p.x, p.y, {}, ctx.signal);
      await sleep(300, ctx.signal);
      await win.type(S.win.hwnd, String(a.option), ctx.signal);
      await win.keys(S.win.hwnd, 'enter', ctx.signal);
    } catch (e) { throw friendly(e); }
    msg = `Abrí ${p.label}, escribí "${a.option}" y pulsé Enter (desplegable nativo: verifica el resultado).`;
  }
  return afterAction(msg, ctx);
}

function inRoot(root, f) {
  const abs = path.resolve(root, String(f));
  const rel = path.relative(root, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('Solo se pueden usar archivos de la carpeta del proyecto: ' + f);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw new Error('No existe el archivo: ' + f);
  return abs;
}

async function uploadNative(a, ctx) {
  const list = Array.isArray(a.files) ? a.files : a.files ? [a.files] : [];
  if (!list.length) throw new Error('Indica files (rutas dentro del proyecto).');
  const files = list.map(f => inRoot(ctx.root, f));
  const dirs = new Set(files.map(f => path.dirname(f)));
  if (files.length > 1 && (!IS_WIN || dirs.size > 1)) throw new Error(IS_WIN ? 'En una app nativa los archivos deben estar en la misma carpeta.' : 'En Linux el diálogo nativo admite un archivo por vez: repite test_upload con cada uno.');
  const p = point(a);
  if (p) { try { await win.click(S.win.hwnd, p.x, p.y, {}, ctx.signal); } catch (e) { throw friendly(e); } }
  let opened = null;
  for (let i = 0; i < 4 && !opened; i++) {
    await sleep(i ? 700 : 1200, ctx.signal);
    try { opened = await dialog({ action: 'native' }, ctx); } catch (e) { if (e.name === 'AbortError' || !/diálogo del sistema nuevo/.test(e.message)) throw e; }
  }
  if (!opened) throw new Error('No se abrió ningún diálogo del sistema. Indica el botón de subir (item o cell) o abre el diálogo y repite.');
  const hw = S.win.hwnd;
  try {
    if (files.length === 1) { await win.type(hw, files[0], ctx.signal); await win.keys(hw, 'enter', ctx.signal); }
    else {
      await win.type(hw, [...dirs][0], ctx.signal); await win.keys(hw, 'enter', ctx.signal);
      await sleep(700, ctx.signal);
      await win.type(hw, files.map(f => '"' + path.basename(f) + '"').join(' '), ctx.signal); await win.keys(hw, 'enter', ctx.signal);
    }
  } catch (e) { throw friendly(e); }
  await sleep(900, ctx.signal);
  return afterAction(`Subí ${files.length} archivo(s) con el diálogo del sistema.`, ctx);
}

async function upload(a, ctx) {
  live();
  if (S.mode !== 'cdp') return uploadNative(a, ctx);
  const list = Array.isArray(a.files) ? a.files : a.files ? [a.files] : [];
  if (!list.length) throw new Error('Indica files (rutas dentro del proyecto).');
  const files = list.map(f => inRoot(ctx.root, f));
  const p = point(a);
  if (!p && !a.selector) throw new Error('Indica item, cell o selector del campo de archivo.');
  const how = await S.cdp.upload(p ? p.x : 0, p ? p.y : 0, files, a.selector);
  return afterAction(`Subí ${files.length} archivo(s) por ${how}.`, ctx);
}

async function dialog(a, ctx) {
  const act = a.action || (S.cdp && S.cdp.dialog ? 'accept' : 'native');
  if (act === 'accept' || act === 'dismiss') {
    if (!S.cdp || S.cdp.closed || !S.cdp.dialog) throw new Error('No hay ningún diálogo de JavaScript abierto. Para diálogos del sistema (Abrir/Guardar) usa action "native".');
    const d = S.cdp.dialog;
    try { await S.cdp.handleDialog(act === 'accept', a.text); } catch (e) { throw friendly(e); }
    await sleep(250, ctx.signal);
    return afterAction(`Diálogo ${d.type} ${act === 'accept' ? 'aceptado' : 'cancelado'}.`, ctx);
  }
  if (act === 'back') {
    if (!S.mainWin) throw new Error('No estoy en ningún diálogo del sistema.');
    await restoreMain();
    return afterAction('Volví a la ventana principal de la app.', ctx);
  }
  native();
  const list = (await windows(ctx.signal)).filter(w => !S.before.has(w.hwnd) && !(S.win && w.hwnd === S.win.hwnd && !S.mainWin));
  if (!list.length) throw new Error('No veo ningún diálogo del sistema nuevo (¿ya se cerró?).');
  const fg = await win.foreground(ctx.signal).catch(() => 0);
  const pick = list.find(w => w.hwnd === fg) || list[0];
  if (!S.mainWin) { S.mainWin = S.win; S.dlgMode = S.mode; }
  S.win = pick;
  S.mode = 'native';
  S.full = null;
  S.view = null;
  if (a.file) {
    const f = inRoot(ctx.root, a.file);
    try {
      await win.type(pick.hwnd, f, ctx.signal);
      await win.keys(pick.hwnd, 'enter', ctx.signal);
    } catch (e) { throw friendly(e); }
    await sleep(900, ctx.signal);
    return afterAction(`Escribí la ruta ${a.file} en el diálogo "${pick.title}" y pulsé Enter.`, ctx);
  }
  return afterAction(`Ahora controlo el diálogo del sistema "${pick.title}". Usa test_click, test_type o test_key (en Abrir/Guardar: test_dialog con file). Cuando se cierre vuelvo solo a la app, o usa action back.`, ctx);
}

const PRESETS = { mobile: [375, 667], tablet: [768, 1024], desktop: [1280, 860] };

async function resize(a, ctx) {
  live();
  const reset = a.preset === 'reset';
  let w = parseInt(a.width), h = parseInt(a.height);
  if (a.preset && PRESETS[a.preset]) [w, h] = PRESETS[a.preset];
  if (reset && S.mode !== 'cdp') throw new Error('reset solo existe en web/Electron; en una app nativa indica width y height.');
  if (!reset && !(w >= 200 && h >= 200 && w <= 4000 && h <= 4000)) throw new Error('Indica preset (mobile, tablet, desktop, reset) o width y height entre 200 y 4000.');
  try {
    if (S.mode === 'cdp') await S.cdp.resize(reset ? 0 : w, h, a.preset === 'mobile');
    else await win.resize(S.win.hwnd, w, h, ctx.signal);
  } catch (e) { throw friendly(e); }
  S.full = null;
  S.view = null;
  await sleep(400, ctx.signal);
  return afterAction(reset ? 'Tamaño original restaurado.' : `Ventana a ${w}×${h}${a.preset ? ' (' + a.preset + ')' : ''}.`, ctx);
}

// ---------- rendimiento ----------
async function perf() {
  const L = ['Rendimiento:'];
  if (S.loadMs) L.push(`- Arranque (lanzar hasta pantalla lista): ${(S.loadMs / 1000).toFixed(1)} s`);
  const now = Date.now(), prev = S.perfPrev || {};
  const cur = { t: now };
  if (S.mode === 'cdp' && S.cdp && !S.cdp.closed && !S.cdp.dialog) {
    try {
      const m = await S.cdp.perf(), n = m.nav || {}, r = v => Math.round(v);
      const t = [n.ttfb != null && `respuesta ${r(n.ttfb)} ms`, n.dcl && `DOM listo ${r(n.dcl)} ms`, n.load && `carga completa ${r(n.load)} ms`, n.fcp != null && `primer contenido ${r(n.fcp)} ms`].filter(Boolean);
      if (t.length) L.push('- Carga de la página: ' + t.join(' · '));
      const j = [m.heapMb != null && `${m.heapMb.toFixed(1)} MB de memoria JS`, m.nodes && `${m.nodes} nodos DOM`, n.resources != null && `${n.resources} recursos (${n.kb || 0} KB)`].filter(Boolean);
      if (j.length) L.push('- Página: ' + j.join(' · '));
      cur.page = m.taskS;
      const dp = prev.page != null ? ` (+${(m.taskS - prev.page).toFixed(2)} s desde la última medida)` : '';
      L.push(`- Trabajo de la página: ${m.taskS.toFixed(2)} s de CPU (scripts ${m.scriptS.toFixed(2)} s, diseño ${m.layoutS.toFixed(2)} s)${dp}`);
      if (m.heapMb > 500) L.push('- Aviso: memoria JS alta; puede haber una fuga.');
    } catch (e) { L.push('- No pude leer las métricas de la página: ' + e.message); }
  }
  if (S.child && S.child.pid) {
    const snap = await watch.snapshot(S.child.pid);
    if (snap && snap.procs.length) {
      const mb = snap.procs.reduce((x, q) => x + q.mb, 0), cpu = snap.procs.reduce((x, q) => x + q.cpu, 0);
      cur.cpu = cpu;
      let line = `- Procesos de la app: ${snap.procs.length} · memoria ${mb} MB · CPU acumulada ${cpu.toFixed(1)} s`;
      if (prev.cpu != null && now > prev.t) line += ` · uso medio desde la última medida ${Math.max(0, (cpu - prev.cpu) / ((now - prev.t) / 1000) * 100).toFixed(0)}%`;
      L.push(line);
      if (mb > 1500) L.push('- Aviso: la app usa mucha memoria.');
    }
  }
  S.perfPrev = cur;
  if (L.length === 1) L.push('- Sin datos: abre la app con test_open primero.');
  else L.push('Vuelve a llamar a test_perf tras usar la app para medir el cambio.');
  return L.join('\n');
}

// ---------- accesibilidad ----------
async function a11yCheck(a, ctx) {
  if (S.mode !== 'cdp' || !S.cdp || S.cdp.closed) throw new Error('test_a11y funciona en web/Electron (modo DOM). En apps nativas revisa con test_look y test_key tab.');
  if (S.cdp.dialog) throw new Error(dialogText(S.cdp.dialog));
  const res = await S.cdp.eval('(' + a11y.audit.toString() + ')()');
  let kb = null;
  if (a.keyboard !== false) {
    await S.cdp.eval('(() => { const e = document.activeElement; if (e && e.blur) e.blur(); window.scrollTo(0, 0); return 1; })()');
    const total = await S.cdp.eval('(' + a11y.countFocusable.toString() + ')()');
    const seq = [];
    let trap = null, same = 0, last = null;
    for (let i = 0; i < Math.min(40, total + 3); i++) {
      await S.cdp.key('tab');
      await sleep(60, ctx.signal);
      const d = await S.cdp.eval('(' + a11y.active.toString() + ')()');
      if (!d) { if (i > 0) break; continue; }
      if (seq.length > 1 && seq[0].name === d.name) break;
      if (last === d.name) { if (++same >= 2) { trap = d.name; break; } } else same = 0;
      last = d.name;
      seq.push(d);
    }
    kb = { total, seq, trap };
  }
  return a11y.format(res, kb);
}

// ---------- comparar pantallas ----------
async function diff(a, ctx) {
  if (a.mark) {
    await look({}, ctx);
    S.baseline = S.shots[S.shots.length - 1] || null;
    return S.baseline ? `Referencia guardada: ${S.baseline}. Haz la acción y llama a test_diff para ver qué cambió.` : 'No pude guardar la referencia.';
  }
  const before = S.baseline || S.shots[S.shots.length - 1];
  if (!before) throw new Error('Primero usa test_look (o test_diff con mark) para tener una pantalla de referencia.');
  await look({}, ctx);
  const after = S.shots[S.shots.length - 1];
  if (!after || after === before) throw new Error('No pude capturar la pantalla nueva.');
  let out = path.join('.agente', 'screens', 'diff-' + String(S.n).padStart(3, '0') + '.png');
  for (let k = 2; fs.existsSync(path.join(ctx.root, out)); k++) out = path.join('.agente', 'screens', `diff-${String(S.n).padStart(3, '0')}-${k}.png`);
  const r = imgdiff.compare(path.join(ctx.root, before), path.join(ctx.root, after), path.join(ctx.root, out));
  if (r.file) { r.file = out; S.shots.push(out.split(path.sep).join('/')); }
  return imgdiff.describe(r, before, after);
}

module.exports = { get S() { return S; }, nextShot, open, look, click, type, key, scroll, hover, drag, fill, select, upload, dialog, resize, perf, a11yCheck, diff, restart, freshen, markDirty, useSession, closeAll, close, shutdown, consoleReport, consoleText, shots: () => S.shots };
