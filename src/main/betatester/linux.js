const fs = require('fs');
const path = require('path');
const { execFile, spawnSync } = require('child_process');

const has = c => spawnSync('which', [c], { stdio: 'ignore' }).status === 0;
const missing = () => {
  const m = [];
  if (!process.env.DISPLAY) m.push('una sesión X11 (DISPLAY); en Wayland puro no funciona, usa XWayland o inicia sesión en Xorg');
  if (!has('xdotool')) m.push('xdotool');
  if (!has('import')) m.push('imagemagick');
  if (!has('tesseract')) m.push('tesseract-ocr');
  return m;
};

const miss = missing();
const supported = process.platform === 'linux' && miss.length === 0;
const NOT_SUPPORTED = process.platform === 'linux'
  ? 'Falta para el Betatester en Linux: ' + miss.join(', ') + '. Instala: sudo apt install xdotool imagemagick tesseract-ocr tesseract-ocr-spa'
  : 'El Betatester visual solo funciona en Windows y Linux.';

const run = (cmd, args, signal, timeout = 30000) => new Promise((resolve, reject) => {
  execFile(cmd, args, { timeout, maxBuffer: 16 * 1024 * 1024, signal }, (err, out, errout) => {
    if (err) return reject(err.name === 'AbortError' ? err : new Error(String(errout || err.message).trim().slice(0, 300)));
    resolve(String(out));
  });
});

const LIST_SH = 'for id in $(xdotool search --onlyvisible --name .); do echo "$id|$(xdotool getwindowpid $id 2>/dev/null)|$(xdotool getwindowgeometry --shell $id 2>/dev/null | tr \'\\n\' \' \')|$(xdotool getwindowname $id 2>/dev/null)"; done';

async function list(signal) {
  const out = await run('sh', ['-c', LIST_SH], signal);
  const res = [];
  for (const line of out.split('\n')) {
    const p = line.split('|');
    if (p.length < 4) continue;
    const g = {};
    for (const m of p[2].matchAll(/(\w+)=(-?\d+)/g)) g[m[1]] = Number(m[2]);
    const title = p.slice(3).join('|').trim();
    if (!title || !(g.WIDTH >= 50) || !(g.HEIGHT >= 50)) continue;
    res.push({ hwnd: Number(p[0]), pid: Number(p[1]) || 0, x: g.X || 0, y: g.Y || 0, w: g.WIDTH, h: g.HEIGHT, title });
  }
  return res;
}

const foreground = async signal => Number((await run('xdotool', ['getactivewindow'], signal)).trim()) || 0;

async function geom(hwnd, signal) {
  let out;
  try { out = await run('xdotool', ['getwindowgeometry', '--shell', String(hwnd)], signal); } catch (e) { if (e.name === 'AbortError') throw e; throw new Error('gone'); }
  const g = {};
  for (const m of out.matchAll(/(\w+)=(-?\d+)/g)) g[m[1]] = Number(m[2]);
  if (!(g.WIDTH > 0)) throw new Error('gone');
  return { hwnd, x: g.X || 0, y: g.Y || 0, w: g.WIDTH, h: g.HEIGHT };
}

async function prep(hwnd, signal) {
  const o = await geom(hwnd, signal);
  try { await run('xdotool', ['windowactivate', '--sync', String(hwnd)], signal, 4000); }
  catch (e) { if (e.name === 'AbortError') throw e; try { await run('xdotool', ['windowfocus', String(hwnd)], signal, 3000); } catch { throw new Error('nofocus'); } }
  try { await run('xdotool', ['windowraise', String(hwnd)], signal, 2000); } catch {}
  return { ...o, ...(await geom(hwnd, signal)) };
}

const LANG = { en: 'eng', es: 'spa', fr: 'fra', de: 'deu', pt: 'por', it: 'ita' };

async function ocr(file, lang, signal) {
  const l = lang ? (LANG[String(lang).slice(0, 2).toLowerCase()] || lang) : null;
  let tsv;
  try { tsv = await run('tesseract', [file, 'stdout', '--psm', '11', ...(l ? ['-l', l] : []), 'tsv'], signal, 60000); }
  catch (e) { if (e.name === 'AbortError' || !l) throw e; tsv = await run('tesseract', [file, 'stdout', '--psm', '11', 'tsv'], signal, 60000); }
  const words = [], lineIds = new Map();
  for (const row of tsv.split('\n').slice(1)) {
    const c = row.split('\t');
    if (c.length < 12 || c[0] !== '5') continue;
    const text = c.slice(11).join('\t').trim();
    if (!text || Number(c[10]) < 30) continue;
    const lk = c[2] + '-' + c[3] + '-' + c[4];
    if (!lineIds.has(lk)) lineIds.set(lk, lineIds.size);
    words.push({ t: text, x: Number(c[6]), y: Number(c[7]), w: Number(c[8]), h: Number(c[9]), l: lineIds.get(lk), c: Number(c[10]) });
  }
  return words;
}

async function snap({ hwnd, region, scale = 1, file, lang }, signal) {
  const o = await prep(hwnd, signal);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const args = ['-window', String(hwnd)];
  const full = region.x === 0 && region.y === 0 && region.w >= o.w && region.h >= o.h;
  if (!full) args.push('-crop', `${region.w}x${region.h}+${region.x}+${region.y}`, '+repage');
  if (scale !== 1) args.push('-filter', 'Lanczos', '-resize', Math.round(scale * 100) + '%');
  args.push('png:' + file);
  await run('import', args, signal, 30000);
  return { win: o, words: await ocr(file, lang, signal) };
}

const needIn = (o, x, y) => { if (x < 0 || y < 0 || x > o.w || y > o.h) throw new Error('outside'); };

async function click(hwnd, x, y, { button = 0, count = 1 } = {}, signal) {
  const o = await prep(hwnd, signal);
  needIn(o, x, y);
  await run('xdotool', ['mousemove', '--window', String(hwnd), String(Math.round(x)), String(Math.round(y)), 'click', '--repeat', String(count), '--delay', '70', button === 1 ? '3' : '1'], signal);
}

async function type(hwnd, text, signal) {
  await prep(hwnd, signal);
  await run('xdotool', ['type', '--delay', '8', '--', String(text).replace(/\r/g, '')], signal, 60000);
}

async function wheel(hwnd, x, y, delta, signal) {
  const o = await prep(hwnd, signal);
  needIn(o, x, y);
  const n = Math.max(1, Math.round(Math.abs(delta) / 120));
  await run('xdotool', ['mousemove', '--window', String(hwnd), String(Math.round(x)), String(Math.round(y)), 'click', '--repeat', String(n), '--delay', '30', delta > 0 ? '4' : '5'], signal);
}

const XK = { enter: 'Return', return: 'Return', tab: 'Tab', esc: 'Escape', escape: 'Escape', space: 'space', backspace: 'BackSpace', delete: 'Delete', del: 'Delete', insert: 'Insert', up: 'Up', down: 'Down', left: 'Left', right: 'Right', home: 'Home', end: 'End', pageup: 'Prior', pagedown: 'Next', ctrl: 'ctrl', control: 'ctrl', alt: 'alt', shift: 'shift', win: 'super' };

function parseKeys(combo) {
  return String(combo).split('+').map(k => {
    k = k.trim().toLowerCase();
    if (XK[k]) return XK[k];
    if (/^f([1-9]|1[0-2])$/.test(k) || /^[a-z0-9]$/.test(k)) return k;
    throw new Error('Tecla desconocida: ' + k);
  });
}

async function keys(hwnd, combo, signal) {
  await prep(hwnd, signal);
  await run('xdotool', ['key', '--clearmodifiers', '--', parseKeys(combo).join('+')], signal);
}

async function move(hwnd, x, y, signal) {
  const o = await prep(hwnd, signal);
  needIn(o, x, y);
  await run('xdotool', ['mousemove', '--window', String(hwnd), String(Math.round(x)), String(Math.round(y))], signal);
}

async function drag(hwnd, x1, y1, x2, y2, signal) {
  const o = await prep(hwnd, signal);
  needIn(o, x1, y1);
  const w = String(hwnd), r = Math.round;
  const args = ['mousemove', '--window', w, String(r(x1)), String(r(y1)), 'mousedown', '1', 'sleep', '0.12'];
  for (let i = 1; i <= 12; i++) args.push('mousemove', '--window', w, String(r(x1 + (x2 - x1) * i / 12)), String(r(y1 + (y2 - y1) * i / 12)), 'sleep', '0.02');
  args.push('sleep', '0.1', 'mouseup', '1');
  await run('xdotool', args, signal);
}

async function resize(hwnd, w, h, signal) {
  await prep(hwnd, signal);
  await run('xdotool', ['windowsize', String(hwnd), String(Math.round(w)), String(Math.round(h))], signal);
}

const hasAtspi = process.platform === 'linux' && spawnSync('python3', ['-c', 'import gi; gi.require_version("Atspi", "2.0"); from gi.repository import Atspi'], { stdio: 'ignore' }).status === 0;

// Árbol de accesibilidad (AT-SPI): nombres de botones e iconos que el OCR no puede leer.
const UIA_PY = `
import sys, json
import gi
gi.require_version("Atspi", "2.0")
from gi.repository import Atspi
pid = int(sys.argv[1]); ox = int(sys.argv[2]); oy = int(sys.argv[3])
ROLES = {"push button": "Button", "toggle button": "Button", "menu item": "MenuItem", "check menu item": "MenuItem", "radio menu item": "MenuItem", "page tab": "TabItem", "check box": "CheckBox", "radio button": "RadioButton", "link": "Hyperlink", "text": "Edit", "entry": "Edit", "password text": "Edit", "combo box": "ComboBox", "list item": "ListItem", "slider": "Slider", "tree item": "TreeItem"}
out = []
def walk(n, depth):
    if len(out) >= 400 or depth > 25:
        return
    try:
        ty = ROLES.get(n.get_role_name())
        if ty and n.get_state_set().contains(Atspi.StateType.SHOWING):
            name = n.get_name() or ""
            if name:
                e = n.get_component_iface().get_extents(Atspi.CoordType.SCREEN)
                if e.width >= 4 and e.height >= 4:
                    out.append({"t": name, "ty": ty, "x": e.x - ox, "y": e.y - oy, "w": e.width, "h": e.height})
        for i in range(n.get_child_count()):
            walk(n.get_child_at_index(i), depth + 1)
    except Exception:
        pass
desk = Atspi.get_desktop(0)
for i in range(desk.get_child_count()):
    app = desk.get_child_at_index(i)
    try:
        if app.get_process_id() == pid:
            walk(app, 0)
    except Exception:
        pass
print(json.dumps(out))
`;

async function uia(hwnd, signal, info) {
  let pid = info && info.pid;
  if (!pid) pid = Number((await run('xdotool', ['getwindowpid', String(hwnd)], signal, 4000)).trim()) || 0;
  if (!pid) return [];
  const o = await geom(hwnd, signal);
  const out = await run('python3', ['-c', UIA_PY, String(pid), String(o.x), String(o.y)], signal, 20000);
  return JSON.parse(out.trim() || '[]');
}

async function closeWindow(hwnd, signal) {
  try { await run('xdotool', ['windowquit', String(hwnd)], signal, 4000); }
  catch (e) { if (e.name === 'AbortError') throw e; await run('xdotool', ['windowclose', String(hwnd)], signal, 4000); }
}

const killTree = pid => { try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch {} } return Promise.resolve(); };

module.exports = { supported, NOT_SUPPORTED, ocr, list, foreground, snap, click, type, wheel, keys, parseKeys, closeWindow, killTree, move, drag, resize, uia: hasAtspi ? uia : null, UIA_PY, hasAtspi };
