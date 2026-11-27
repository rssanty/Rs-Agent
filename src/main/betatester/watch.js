'use strict';
// Vigilancia de comportamiento: si la app no abre ventana ni escribe log, observa qué hace el proceso
// (procesos hijos, CPU, memoria, puertos, red y archivos) y explica el resultado.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const IS_WIN = process.platform === 'win32';
const TICK = 1000, IDLE_AFTER = 10000, IDLE_WINDOW = 8000, CPU_EPS = 0.3;
const SKIP = new Set(['node_modules', '.git', '.agente', '.venv', '__pycache__', 'dist', 'build', 'target']);

const run = (cmd, args, env) => new Promise((res, rej) => execFile(cmd, args, { windowsHide: true, timeout: 15000, maxBuffer: 4 * 1024 * 1024, env: env ? { ...process.env, ...env } : process.env }, (e, out) => (e ? rej(e) : res(String(out)))));
const arr = v => (v == null ? [] : Array.isArray(v) ? v : [v]);

function descendants(rows, root) {
  const ids = new Set([root]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const r of rows) if (!ids.has(r.pid) && ids.has(r.ppid)) { ids.add(r.pid); grew = true; }
  }
  return ids;
}

function parsePsLinux(out) {
  const rows = [];
  for (const ln of String(out).split('\n')) {
    const p = ln.trim().split(/\s+/);
    if (p.length < 5 || !/^\d+$/.test(p[0])) continue;
    rows.push({ pid: +p[0], ppid: +p[1], cpu: Number(p[2]) || 0, mb: Math.round((+p[3] || 0) / 1024), name: p.slice(4).join(' ') });
  }
  return rows;
}

function parseSs(out, ids) {
  const listen = new Set(), conns = [];
  for (const ln of String(out).split('\n')) {
    const p = ln.trim().split(/\s+/);
    if (p.length < 5) continue;
    const pids = [...ln.matchAll(/pid=(\d+)/g)].map(m => +m[1]);
    if (!pids.some(x => ids.has(x))) continue;
    const port = p[3].slice(p[3].lastIndexOf(':') + 1);
    if (/^LISTEN$/i.test(p[0])) listen.add(Number(port));
    else if (!/^(TIME-WAIT|CLOSE)/i.test(p[0])) conns.push(p[4]);
  }
  return { listen: [...listen], conns };
}

const WIN_SCRIPT = [
  "$ErrorActionPreference='SilentlyContinue'",
  '$r=[int]$env:RSAGENT_PID',
  '$all=@(Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name)',
  '$ids=New-Object System.Collections.Generic.List[int]; $ids.Add($r)',
  'for($i=0;$i -lt $ids.Count;$i++){ foreach($p in $all){ if($p.ParentProcessId -eq $ids[$i] -and -not $ids.Contains([int]$p.ProcessId)){ $ids.Add([int]$p.ProcessId) } } }',
  '$procs=@(); foreach($id in $ids){ $g=Get-Process -Id $id; if($g){ $n=($all | Where-Object { $_.ProcessId -eq $id }).Name; $procs+=[pscustomobject]@{pid=$id;name=$n;cpu=[double]$g.CPU;mb=[int][math]::Round($g.WorkingSet64/1MB)} } }',
  "$c=@(Get-NetTCPConnection -OwningProcess $ids | Select-Object @{n='s';e={[string]$_.State}},LocalPort,RemoteAddress,RemotePort)",
  '[pscustomobject]@{procs=$procs;conns=$c} | ConvertTo-Json -Compress -Depth 4'
].join('; ');

function fromWin(out) {
  const j = JSON.parse(out);
  const procs = arr(j.procs).map(p => ({ pid: p.pid, name: p.name, cpu: Number(p.cpu) || 0, mb: Number(p.mb) || 0 }));
  const listen = new Set(), conns = [];
  for (const c of arr(j.conns)) {
    if (c.s === 'Listen') listen.add(c.LocalPort);
    else if (c.s && !/^(TimeWait|Closed|Bound)/.test(c.s)) conns.push(c.RemoteAddress + ':' + c.RemotePort);
  }
  return { procs, listen: [...listen], conns };
}

// Foto del árbol de procesos que cuelga de rootPid. Devuelve null si el sistema no lo permite.
async function snapshot(rootPid) {
  if (!rootPid) return null;
  try {
    if (IS_WIN) return fromWin(await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WIN_SCRIPT], { RSAGENT_PID: String(rootPid) }));
    if (process.platform !== 'linux') return null;
    const rows = parsePsLinux(await run('ps', ['-eo', 'pid=,ppid=,cputimes=,rss=,comm=']));
    const ids = descendants(rows, rootPid);
    const procs = rows.filter(r => ids.has(r.pid));
    let net = { listen: [], conns: [] };
    try { net = parseSs(await run('ss', ['-tanpH']), ids); } catch {}
    return { procs, ...net };
  } catch { return null; }
}

function changedFiles(root, since) {
  const out = [];
  let seen = 0;
  const walk = (dir, depth) => {
    if (depth > 4 || seen > 3000 || out.length >= 8) return;
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (++seen > 3000 || out.length >= 8) return;
      if (SKIP.has(e.name)) continue;
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f, depth + 1);
      else { try { if (fs.statSync(f).mtimeMs >= since) out.push(path.relative(root, f).split(path.sep).join('/')); } catch {} }
    }
  };
  walk(root, 0);
  try {
    const tmp = os.tmpdir();
    for (const n of fs.readdirSync(tmp).slice(0, 2000)) {
      if (out.length >= 12) break;
      try { if (fs.statSync(path.join(tmp, n)).mtimeMs >= since) out.push('(temp) ' + n); } catch {}
    }
  } catch {}
  return out;
}

const cpuOf = s => (s.snap ? s.snap.procs.reduce((a, p) => a + p.cpu, 0) : 0);

// Decide si el proceso está inactivo: sin salida, sin CPU y sin procesos nuevos durante la ventana.
function judge(samples, t0, now = Date.now()) {
  if (now - t0 < IDLE_AFTER) return null;
  const win = samples.filter(s => s.snap && now - s.t <= IDLE_WINDOW);
  if (win.length < 3) return null;
  const a = win[0], b = win[win.length - 1];
  if (b.log - a.log > 0) return null;
  if (a.snap.procs.length !== b.snap.procs.length) return null;
  if (Math.abs(cpuOf(b) - cpuOf(a)) >= CPU_EPS) return null;
  return { kind: 'idle', background: b.snap.listen.length > 0 };
}

function describeRun(o) {
  const { verdict, last, files, windows, seconds, limit, log } = o;
  const L = [];
  if (verdict && verdict.kind === 'exited') L.push(`La app terminó (código ${verdict.code == null ? 'desconocido' : verdict.code}) sin abrir ninguna ventana.`);
  else if (verdict && verdict.kind === 'idle') L.push(verdict.background ? 'La app funciona en segundo plano: escucha en la red pero no abre ventana.' : 'La app sigue viva pero inactiva: sin ventana, sin salida, sin CPU ni red. Parece colgada o esperando algo.');
  else L.push(`No apareció ninguna ventana${limit ? ' en ' + limit + ' s' : ''}; el proceso sigue activo.`);
  L.push('', `Comportamiento del proceso (vigilado ${seconds} s):`);
  if (!last) L.push('- No pude inspeccionar el proceso en este sistema.');
  else {
    const names = [...new Set(last.procs.map(p => p.name).filter(Boolean))].slice(0, 5).join(', ');
    L.push(`- Procesos: ${last.procs.length}${names ? ' (' + names + ')' : ''}`);
    L.push(`- CPU acumulada: ${last.procs.reduce((a, p) => a + p.cpu, 0).toFixed(1)} s · memoria: ${last.procs.reduce((a, p) => a + p.mb, 0)} MB`);
    L.push(`- Puertos en escucha: ${last.listen.length ? last.listen.join(', ') : 'ninguno'}`);
    L.push(`- Conexiones de red: ${last.conns.length ? last.conns.length + ' (' + [...new Set(last.conns)].slice(0, 3).join(', ') + ')' : 'ninguna'}`);
  }
  L.push(`- Archivos nuevos o modificados: ${files.length ? files.slice(0, 6).join(', ') : 'ninguno'}`);
  if (windows != null) L.push(`- Ventanas nuevas: ${windows || 'ninguna'}`);
  if (log) L.push('', 'Últimas líneas de la salida:', log);
  return L.join('\n');
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Empieza a vigilar el proceso lanzado. o: { child, root, logSize, isExited, exitCode, fresh, tail, onVerdict }
function start(o) {
  const t0 = Date.now(), samples = [];
  let stopped = false, verdict = null, windowSeen = false;
  const loop = (async () => {
    while (!stopped) {
      const snap = await snapshot(o.child && o.child.pid);
      if (stopped) break;
      samples.push({ t: Date.now(), log: o.logSize(), snap });
      if (samples.length > 40) samples.shift();
      const v = o.isExited() ? { kind: 'exited', code: o.exitCode() } : judge(samples, t0);
      if (v) {
        // Antes de dar el proceso por muerto o inactivo, mira si dejó una ventana (p. ej. un diálogo de error).
        let n = 0;
        if (o.fresh) { try { n = await o.fresh(); } catch {} }
        if (n > 0) { windowSeen = true; o.onWindow && o.onWindow(); }
        else { verdict = v; o.onVerdict(v); }
        break;
      }
      await sleep(TICK);
    }
  })();
  return {
    stop() { stopped = true; },
    verdict: () => verdict,
    windowSeen: () => windowSeen,
    async report(limit) {
      stopped = true;
      await loop.catch(() => {});
      const last = [...samples].reverse().find(s => s.snap);
      let windows = null;
      try { windows = o.fresh ? await o.fresh() : null; } catch {}
      return describeRun({ verdict, last: last && last.snap, files: changedFiles(o.root, t0 - 500), windows, seconds: Math.round((Date.now() - t0) / 1000), limit, log: o.tail ? o.tail() : '' });
    }
  };
}

module.exports = { start, judge, describeRun, parsePsLinux, parseSs, fromWin, descendants, changedFiles, snapshot };
