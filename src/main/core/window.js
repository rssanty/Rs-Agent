'use strict';

const { BrowserWindow, Menu, screen, app } = require('electron');
const fs = require('fs');
const path = require('path');
const state = require('./state');
const { ICON, RENDERER } = require('./paths');


const boundsFile = () => path.join(app.getPath('userData'), 'window.json');
function loadBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(boundsFile(), 'utf8'));
    if (![b.x, b.y, b.width, b.height].every(Number.isFinite)) return null;
    const visible = screen.getAllDisplays().some(d => { const a = d.workArea; return b.x < a.x + a.width && b.x + b.width > a.x && b.y < a.y + a.height && b.y + b.height > a.y; });
    return visible ? b : null;
  } catch { return null; }
}
function trackBounds(win, wasMax) {
  let t;
  const save = () => {
    if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
    const max = win.isMaximized();
    const b = max ? win.getNormalBounds() : win.getBounds();
    try { fs.writeFileSync(boundsFile(), JSON.stringify({ ...b, maximized: max })); } catch {}
  };
  const later = () => { clearTimeout(t); t = setTimeout(save, 400); };
  ['resize', 'move', 'maximize', 'unmaximize'].forEach(ev => win.on(ev, later));
  win.on('close', save);
  if (wasMax) win.maximize();
}

function createWindow() {
  const saved = loadBounds();
  const win = state.win = new BrowserWindow({ icon: ICON, width: saved ? saved.width : 1280, height: saved ? saved.height : 800, ...(saved ? { x: saved.x, y: saved.y } : {}), minWidth: 960, minHeight: 560, title: 'Rs-Agent-Ai', autoHideMenuBar: true, backgroundColor: '#F5F6FA', titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#1D1A14', height: 52 }, webPreferences: { backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.session.setSpellCheckerLanguages(['es', 'es-ES', 'en-US'].filter(l => win.webContents.session.availableSpellCheckerLanguages.includes(l)));
  win.webContents.on('context-menu', (_e, p) => {
    const items = [];
    if (p.misspelledWord) {
      const sug = p.dictionarySuggestions.slice(0, 6);
      if (sug.length) sug.forEach(w => items.push({ label: w, click: () => win.webContents.replaceMisspelling(w) }));
      else items.push({ label: 'Sin sugerencias', enabled: false });
      items.push({ type: 'separator' }, { label: 'Añadir al diccionario', click: () => win.webContents.session.addWordToSpellCheckerDictionary(p.misspelledWord) });
    }
    if (p.isEditable) { if (items.length) items.push({ type: 'separator' }); items.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }); }
    else if (p.selectionText) items.push({ role: 'copy' });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
  trackBounds(win, !!(saved && saved.maximized));
  win.loadFile(path.join(RENDERER, 'index.html'));
}

const emit = e => state.win.webContents.send('agent:event', e);

module.exports = { createWindow, emit };
