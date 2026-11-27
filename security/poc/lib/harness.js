// Banco de pruebas: carga main.js real con un 'electron' simulado para poder
// invocar los handlers IPC igual que lo haría el renderer (es decir, como lo
// haría un renderer comprometido o un XSS).
const Module = require('module');
const path = require('path');
const fs = require('fs');
const os = require('os');

function makeStub(userDataDir) {
  const handlers = new Map();
  const listeners = new Map();
  const stub = {
    app: {
      setName() {},
      setPath() {},
      getPath() { return userDataDir; },
      whenReady() { return new Promise(() => {}); }, // la app nunca "arranca": no queremos UI
      on() {},
      quit() {},
      setAppUserModelId() {}
    },
    BrowserWindow: class {
      constructor() { this.webContents = { send() {}, on() {}, setWindowOpenHandler() {}, session: {} }; }
      static getAllWindows() { return []; }
    },
    Menu: { buildFromTemplate() { return { popup() {} }; } },
    Notification: class { static isSupported() { return false; } constructor() {} show() {} },
    screen: { getPrimaryDisplay() { return { workArea: { x: 0, y: 0, width: 1920, height: 1080 } }; } },
    ipcMain: {
      handle(ch, fn) { handlers.set(ch, fn); },
      on(ch, fn) { listeners.set(ch, fn); },
      removeHandler() {}
    },
    dialog: { showMessageBox: async () => ({ response: 0 }), showOpenDialog: async () => ({ canceled: true }) },
    safeStorage: {
      isEncryptionAvailable() { return false; },               // simula Linux sin keyring
      encryptString(s) { return Buffer.from(s, 'utf8'); },
      decryptString(b) { return b.toString('utf8'); }
    },
    shell: { openExternal() {}, openPath() {} }
  };
  return { stub, handlers, listeners };
}

/**
 * Carga main.js con el stub de electron.
 * @param {string} mainFile ruta a main.js
 * @param {string} tmpDir userData temporal
 */
function loadMain(mainFile, tmpDir) {
  fs.mkdirSync(tmpDir, { recursive: true });
  const { stub, handlers, listeners } = makeStub(tmpDir);
  const orig = Module._load;
  Module._load = function (request, ...rest) {
    if (request === 'electron') return stub;
    return orig.call(this, request, ...rest);
  };
  try {
    require(mainFile);
  } finally {
    Module._load = orig;
  }
  return { handlers, listeners, stub };
}

// Helpers de salida
const C = { r: '\x1b[31m', g: '\x1b[32m', y: '\x1b[33m', b: '\x1b[36m', d: '\x1b[90m', x: '\x1b[0m', bold: '\x1b[1m' };
const ok = s => console.log(`${C.g}[OK]${C.x} ${s}`);
const bad = s => console.log(`${C.r}[VULN]${C.x} ${s}`);
const info = s => console.log(`${C.d}      ${s}${C.x}`);
const head = s => console.log(`\n${C.bold}${C.b}=== ${s} ===${C.x}`);

module.exports = { loadMain, makeStub, ok, bad, info, head, C };
