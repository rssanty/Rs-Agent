const fs = require('fs');
const path = require('path');

const MUT = new Set(['write_file', 'edit_file', 'make_dir', 'delete_path']);
const EMPTY = { comandos: { permitir: [], preguntar: [], bloquear: [] }, rutas: { permitir: [], preguntar: [], bloquear: [] } };
const GROUPS = ['comandos', 'rutas'];
const LISTS = ['permitir', 'preguntar', 'bloquear'];
const CHAIN = /&&|\|\||[;|`<>\n\r]|\$\(/;
const DESTRUCTIVE = [
  /(^|[\s;&|(])(rm|rmdir|del|erase|rd|format|mkfs|dd|shutdown|reboot|sudo|doas|chown|chmod|mv|move|kill|killall|taskkill|diskpart|fdisk)(\s|$)/i,
  /remove-item/i,
  /git\s+(push\s.*(-f\b|--force)|reset\s+--hard|clean)/i,
  /(curl|wget|iwr|irm)[^|]*\|\s*(sh|bash|zsh|iex|powershell)/i
];

const file = root => path.join(root, '.agente', 'permisos.json');
const template = () => JSON.stringify({ comandos: { permitir: [], preguntar: [], bloquear: [] }, rutas: { permitir: [], preguntar: [], bloquear: ['**/.env', '**/.env.*', '**/*.pem', '**/*.key', '**/id_rsa', '**/id_rsa.*', '**/.npmrc', '**/.pypirc', '**/.aws/credentials', '**/.ssh/**', '**/secrets/**'] } }, null, 2);

function check(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return 'Debe ser un objeto JSON.';
  for (const k of Object.keys(o)) if (!GROUPS.includes(k)) return `Clave desconocida: "${k}". Usa "comandos" y "rutas".`;
  for (const g of GROUPS) {
    const v = o[g];
    if (v === undefined) continue;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return `"${g}" debe ser un objeto.`;
    for (const k of Object.keys(v)) {
      if (!LISTS.includes(k)) return `Clave desconocida en "${g}": "${k}". Usa permitir, preguntar o bloquear.`;
      if (!Array.isArray(v[k]) || v[k].some(x => typeof x !== 'string' || !x.trim())) return `"${g}.${k}" debe ser una lista de textos no vacíos.`;
    }
  }
  return null;
}

const cloneGroup = (base, extra) => { const g = {}; for (const k of LISTS) g[k] = [...((extra && extra[k]) || base[k])]; return g; };
const norm = o => ({ comandos: cloneGroup(EMPTY.comandos, o.comandos), rutas: cloneGroup(EMPTY.rutas, o.rutas) });

function load(root) {
  const f = file(root);
  if (!fs.existsSync(f)) return { rules: norm(JSON.parse(template())), error: null }; // la protección que muestra la plantilla (.env) está activa desde el primer uso
  try {
    const o = JSON.parse(fs.readFileSync(f, 'utf8'));
    const e = check(o);
    return e ? { rules: EMPTY, error: e } : { rules: norm(o), error: null };
  } catch (e) { return { rules: EMPTY, error: 'JSON inválido: ' + e.message }; }
}

const read = root => (fs.existsSync(file(root)) ? fs.readFileSync(file(root), 'utf8') : template());

function save(root, text) {
  let o;
  try { o = JSON.parse(text); } catch (e) { return { error: 'JSON inválido: ' + e.message }; }
  const err = check(o);
  if (err) return { error: err };
  fs.mkdirSync(path.dirname(file(root)), { recursive: true });
  fs.writeFileSync(file(root), JSON.stringify(o, null, 2));
  return { ok: true };
}

function addCommand(root, cmd) {
  let o = {};
  o = require('../core/storage').readJson(file(root), {}, 'permisos.json') || {};
  if (check(o)) o = {};
  const n = norm(o);
  if (!n.comandos.permitir.includes(cmd)) n.comandos.permitir.push(cmd);
  fs.mkdirSync(path.dirname(file(root)), { recursive: true });
  fs.writeFileSync(file(root), JSON.stringify(n, null, 2));
}

// ---- Clasificación de comandos para pedir menos permisos ----
const FILTERS = new Set(['findstr', 'grep', 'egrep', 'fgrep', 'select-string', 'sls', 'sort', 'head', 'tail', 'wc', 'uniq', 'more', 'less', 'cut', 'tr']);
const RO = new Set(['ls', 'dir', 'cat', 'type', 'pwd', 'echo', 'whoami', 'hostname', 'ipconfig', 'ifconfig', 'ip', 'uname', 'ver', 'date', 'where', 'which', 'tasklist', 'netstat', 'systeminfo', 'getmac', 'nslookup', 'ping', 'tracert', 'traceroute', 'arp', 'route', 'nbtstat', 'df', 'du', 'free', 'ps', 'id', 'uptime', 'lscpu', 'lsblk', 'ss', 'nvidia-smi', 'find', 'test-path', 'test-connection', 'resolve-dnsname', ...FILTERS]);
const TWO = new Set(['git', 'npm', 'pnpm', 'yarn', 'pip', 'pip3', 'docker', 'dotnet', 'cargo', 'systemctl', 'winget', 'brew', 'apt', 'apt-get', 'go', 'kubectl']);
const NEVER = new Set(['rm', 'rmdir', 'del', 'erase', 'rd', 'format', 'mkfs', 'dd', 'shutdown', 'reboot', 'sudo', 'doas', 'chown', 'chmod', 'mv', 'move', 'kill', 'killall', 'taskkill', 'diskpart', 'fdisk', 'powershell', 'pwsh', 'cmd', 'bash', 'sh', 'zsh', 'python', 'python3', 'py', 'node', 'perl', 'ruby', 'php', 'deno', 'bun', 'curl', 'wget', 'iwr', 'irm', 'iex', 'eval', 'ssh', 'scp', 'reg', 'schtasks', 'sc', 'net', 'netsh', 'wmic', 'start', 'xargs', 'env', 'tee', 'sed', 'awk']);
const progOf = t => String(t || '').toLowerCase().replace(/^.*[\\/]/, '').replace(/\.(exe|cmd|bat|com)$/, '');

const GET_CMDS = new Set(['get-childitem', 'get-content', 'get-item', 'get-itemproperty', 'get-location', 'get-date', 'get-command', 'get-process', 'get-service', 'get-alias', 'get-variable', 'get-member', 'get-help', 'get-host', 'get-unique', 'get-error', 'get-culture', 'get-uptime', 'get-timezone', 'get-random', 'get-executionpolicy', 'get-filehash', 'get-netipaddress', 'get-netadapter', 'get-computerinfo', 'get-psdrive']);

function readOnlySeg(p, args) {
  const a = args.trim();
  if (p.startsWith('get-')) return GET_CMDS.has(p);
  if (p === 'ipconfig' || p === 'ifconfig') return !/(\/|-)(release6?|renew6?|flushdns|registerdns|setclassid6?|displaydns\s*>|down|up)\b/i.test(a);
  if (p === 'date') return /^(\+[^\s]*|--?(utc|u|rfc-3339|universal|iso-8601|rfc-email)(\s|=|$)[^\s]*|\/t)?$/i.test(a);
  if (p === 'hostname') return !a || /^-/.test(a);
  if (p === 'ip') return !/\b(add|del|delete|set|flush|replace|change)\b/i.test(a);
  if (p === 'arp') return !/(^|\s)-[ds]\b/i.test(a);
  if (p === 'route') return /^(print|-4 print|-6 print)?$/i.test(a);
  if (p === 'find') return !/-(delete|exec|execdir|ok|okdir|fprint0?|fprintf|fls)\b/i.test(a);
  if (p === 'sort') return !/(^|\s)(-o|\/o)/i.test(a) && !/--output|--compress-program/i.test(a);
  if (p === 'git') return (/^(status|log|diff|show|rev-parse|ls-files)(\s|$)/i.test(a) || /^remote(\s+-v)?$/i.test(a) || /^branch(\s+(-a|-r|-v|-vv|--list|--show-current))*$/i.test(a)) && !/\s-[dDmMcC]\b/.test(a) && !/--(output|exec-path|upload-pack|receive-pack|pager|ext-diff|textconv|open-files-in-pager)|(^|\s)-o\b|(^|\s)-c\s|--config/i.test(a);
  if (['npm', 'pnpm', 'yarn'].includes(p)) return /^(-v|--version|ls|list|view|outdated|root|prefix)(\s|$)/i.test(a);
  if (['pip', 'pip3'].includes(p)) return /^(list|show|freeze|--version|-V)(\s|$)/i.test(a);
  if (p === 'dotnet') return /^(--info|--version|--list-sdks|--list-runtimes)(\s|$)/i.test(a);
  if (p === 'docker') return /^(ps|images|version|info)(\s|$)/i.test(a);
  if (['node', 'python', 'python3', 'py'].includes(p)) return /^(-v|-V|--version)$/.test(a);
  if (p === 'java') return /^-version$/i.test(a);
  return RO.has(p);
}

// safe: solo lectura (no hace falta preguntar). families: programas implicados. eligible: se puede aprobar por familia.
function classify(cmd) {
  const none = { safe: false, families: [], eligible: false };
  const c = String(cmd || '').replace(/\s2>&1/g, '').trim();
  if (!c || /[<>`\n\r]|\$\(/.test(c) || /(^|[^&])&([^&]|$)/.test(c)) return none;
  if (DESTRUCTIVE.some(r => r.test(c))) return none;
  const segs = c.split(/&&|\|\||;|\|/).map(s => s.trim()).filter(Boolean);
  if (!segs.length) return none;
  let safe = true, eligible = true;
  const families = [];
  for (const sg of segs) {
    const t = sg.split(/\s+/), pr = progOf(t[0]), args = t.slice(1).join(' ');
    if (!readOnlySeg(pr, args)) safe = false;
    if (FILTERS.has(pr)) continue;
    if (NEVER.has(pr)) eligible = false;
    const key = TWO.has(pr) ? (pr + ' ' + String(t[1] || '').toLowerCase()).trim() : pr;
    if (!families.includes(key)) families.push(key);
  }
  return { safe, families, eligible: eligible && families.length > 0 };
}

const canRemember = cmd => typeof cmd === 'string' && cmd.trim() !== '' && !CHAIN.test(cmd) && !DESTRUCTIVE.some(r => r.test(cmd));

// Un solo motor de glob (coherente con tools.globRe): "**/" = cero o más carpetas, sin "/" = a cualquier profundidad, sin distinguir mayúsculas (NTFS/APFS).
const glob = g => {
  let s = g.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  const anyDepth = !s.includes('/');
  const e = s.replace(/[.+^${}()|[\]\\?]/g, '\\$&').replace(/\*\*\//g, '\u0001').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0001/g, '(?:.*/)?').replace(/\u0000/g, '.*');
  return new RegExp('^' + (anyDepth ? '(?:.*/)?' : '') + e + '(/.*)?$', 'i');
};

// Rutas candidatas que aparecen en un comando (relativas a root, con / y sin comillas).
function cmdPaths(cmd, root) {
  const out = [];
  for (let t of String(cmd).split(/[\s"'=,]+/)) {
    t = t.replace(/\\/g, '/').replace(/^\.\//, '');
    if (!t) continue;
    out.push(t);
    const u = t.match(/^[a-z][a-z0-9+.-]*:\/\/[^/]*\/(.*)$/i); // ruta embebida en una URL: curl http://x/secrets/k
    if (u && u[1]) out.push(u[1].split(/[?#]/)[0]);
    if (root && path.isAbsolute(t)) { const r = path.relative(root, t).split(path.sep).join('/'); if (r && !r.startsWith('..')) out.push(r); }
  }
  return out;
}

// Compara por palabras completas (no por subcadena): "npm run build" no casa con "npm run build:prod".
const tokPrefix = (list, c) => {
  const ct = c.trim().split(/\s+/);
  return list.some(p => {
    const pt = p.trim().split(/\s+/).filter(Boolean);
    if (!pt.length || pt.length > ct.length) return false;
    const eq = (a, b) => a.toLowerCase() === b.toLowerCase();
    for (let i = 0; i < pt.length - 1; i++) if (!eq(pt[i], ct[i])) return false;
    const rule = pt[pt.length - 1], last = ct[pt.length - 1];
    // Última palabra: igual, o la prolonga con una ruta/URL/extensión ("curl http://x" bloquea "curl http://x/y"; "ls" no bloquea "lsof").
    return eq(rule, last) || (last.toLowerCase().startsWith(rule.toLowerCase()) && /^[.:/\\]/.test(last.slice(rule.length)));
  });
};

function evaluate(rules, tool, args, root) {
  if (tool === 'run_command') {
    const cmd = String(args.command || '').trim();
    const pre = tokPrefix;
    const segs = cmd.split(/&&|\|\||[;|\n\r]/).map(s => s.trim());
    if (segs.some(sg => pre(rules.comandos.bloquear, sg))) return 'block';
    if (DESTRUCTIVE.some(r => r.test(cmd))) return 'ask';
    const lit = rules.rutas.bloquear.map(g => g.trim().replace(/^\.\//, '')).filter(g => g && !/[*?]/.test(g));
    if (lit.some(g => cmd.toLowerCase().includes(g.toLowerCase()))) return 'ask';
    const globs = rules.rutas.bloquear.filter(g => g.trim()).map(glob);
    if (globs.length && cmdPaths(cmd, root).some(t => globs.some(re => re.test(t)))) return 'ask';
    if (pre(rules.comandos.preguntar, cmd)) return 'ask';
    if (canRemember(cmd) && pre(rules.comandos.permitir, cmd)) return 'allow';
    return 'default';
  }
  if (!args || args.path === undefined || args.path === null || args.path === '') return 'default';
  const rel = path.relative(root, path.resolve(root, String(args.path))).split(path.sep).join('/');
  if (rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) return 'default';
  const m = list => list.some(g => glob(g).test(rel));
  if (m(rules.rutas.bloquear)) return 'block';
  if (rel.toLowerCase() === '.agente' || rel.toLowerCase().startsWith('.agente/')) return 'ask';
  if (!MUT.has(tool)) return 'allow';
  if (m(rules.rutas.preguntar)) return 'ask';
  if (m(rules.rutas.permitir)) return 'allow';
  return 'default';
}

function log(root, state, tool, detail) {
  try {
    fs.mkdirSync(path.join(root, '.agente'), { recursive: true });
    fs.appendFileSync(path.join(root, '.agente', 'registro.log'), `${new Date().toISOString()}\t${state}\t${tool}\t${String(detail).replace(/\s+/g, ' ').slice(0, 300)}\n`);
  } catch (e) { require('../core/log').warn('registro.log', e); }
}

const isBlocked = (rules, rel) => rules.rutas.bloquear.some(g => glob(g).test(rel));

module.exports = { classify, isBlocked, MUT, EMPTY, load, read, save, addCommand, canRemember, evaluate, log };
