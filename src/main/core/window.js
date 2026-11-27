'use strict';
// Ventana principal y envío de eventos al renderer.
const { BrowserWindow, Menu } = require('electron');
const path = require('path');
const state = require('./state');
const { ICON, RENDERER } = require('./paths');

function createWindow() {
  const win = state.win = new BrowserWindow({ icon: ICON, width: 1280, height: 800, minWidth: 960, minHeight: 560, title: 'Rs-Agent-Ai', autoHideMenuBar: true, backgroundColor: '#F5F6FA', titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#1D1A14', height: 52 }, webPreferences: { backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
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
  win.webContents.on('will-navigate', (e, u) => { if (!u.startsWith('file://')) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadFile(path.join(RENDERER, 'index.html'));
}

const emit = e => state.win.webContents.send('agent:event', e);

module.exports = { createWindow, emit };
