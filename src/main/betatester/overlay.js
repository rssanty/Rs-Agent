'use strict';
// Marco azul con la etiqueta "Rs Studios AI" sobre las ventanas nativas que se están probando.
// (En web/Electron el marco se inyecta en la propia página: ver cdp.js.)
const HTML = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:transparent;overflow:hidden}body{box-sizing:border-box;border:4px solid #1e90ff;position:relative}body::after{content:'Rs Studios AI';position:absolute;right:0;bottom:0;background:#1e90ff;color:#fff;font:600 12px/1 system-ui,'Segoe UI',sans-serif;padding:5px 9px;border-top-left-radius:6px}</style><body></body>`;

const items = new Map();
let hidden = false;
const sleep = ms => new Promise(r => setTimeout(r, ms));

function electron() {
  try {
    const e = require('electron');
    return e && e.BrowserWindow && e.app && e.app.isReady() ? e : null;
  } catch { return null; }
}

function dip(E, r) {
  try { if (E.screen && E.screen.screenToDipRect) return E.screen.screenToDipRect(null, r); } catch {}
  return r;
}

function hide(key) {
  const it = items.get(key);
  if (!it) return;
  clearInterval(it.timer);
  items.delete(key);
  try { if (!it.w.isDestroyed()) it.w.destroy(); } catch {}
}

// track: async () => ({ x, y, w, h }) | null  (rectángulo de la ventana en píxeles de pantalla)
function show(key, track) {
  const E = electron();
  if (!E) return false;
  hide(key);
  const w = new E.BrowserWindow({ width: 100, height: 100, show: false, frame: false, transparent: true, focusable: false, skipTaskbar: true, resizable: false, movable: false, hasShadow: false, alwaysOnTop: true, webPreferences: { sandbox: true, contextIsolation: true } });
  w.setIgnoreMouseEvents(true);
  try { w.setAlwaysOnTop(true, 'screen-saver'); } catch {}
  w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(HTML));
  const it = { w, timer: null, busy: false };
  it.tick = async () => {
    if (it.busy || w.isDestroyed()) return;
    it.busy = true;
    try {
      const r = await track();
      if (w.isDestroyed()) return;
      if (!r || hidden) { if (w.isVisible()) w.hide(); }
      else {
        const b = dip(E, { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.w), height: Math.round(r.h) });
        w.setBounds(b);
        if (!w.isVisible()) w.showInactive();
      }
    } catch {}
    it.busy = false;
  };
  it.timer = setInterval(it.tick, 400);
  it.tick();
  items.set(key, it);
  return true;
}

// Oculta el marco un instante para que no salga en las capturas ni en el OCR.
async function suspend() {
  hidden = true;
  let any = false;
  for (const it of items.values()) { try { if (!it.w.isDestroyed() && it.w.isVisible()) { it.w.hide(); any = true; } } catch {} }
  if (any) await sleep(90);
}

function resume() {
  hidden = false;
  for (const it of items.values()) it.tick();
}

function destroy() { for (const k of [...items.keys()]) hide(k); }

module.exports = { show, hide, suspend, resume, destroy, HTML };
