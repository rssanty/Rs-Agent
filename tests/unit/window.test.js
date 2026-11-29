
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const { EventEmitter } = require('events');
const { tmp, rm } = require('../helpers');

const WIN_PATH = require.resolve('../../src/main/core/window');

function load(userData, { displays = [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }] } = {}) {
  const made = [];
  class FakeWin extends EventEmitter {
    constructor(opts) {
      super(); this.opts = opts; this.max = false; made.push(this);
      this.bounds = { x: opts.x ?? 0, y: opts.y ?? 0, width: opts.width, height: opts.height };
      this.webContents = { on() {}, setWindowOpenHandler() {}, session: { setSpellCheckerLanguages() {}, availableSpellCheckerLanguages: [] } };
    }
    loadFile() {} isDestroyed() { return false; } isMinimized() { return false; } isFullScreen() { return false; }
    isMaximized() { return this.max; } maximize() { this.max = true; } getBounds() { return this.bounds; } getNormalBounds() { return this.bounds; }
  }
  const electron = { BrowserWindow: FakeWin, Menu: {}, screen: { getAllDisplays: () => displays }, app: { getPath: () => userData } };
  const orig = Module._load;
  Module._load = function (req, ...a) { return req === 'electron' ? electron : orig.call(this, req, ...a); };
  delete require.cache[WIN_PATH];
  try { return { ...require(WIN_PATH), made }; } finally { Module._load = orig; }
}

const file = d => path.join(d, 'window.json');
const sleep = ms => new Promise(r => setTimeout(r, ms));

test('ventana: sin datos guardados abre con el tamaño por defecto', () => {
  const d = tmp();
  try {
    const { createWindow, made } = load(d);
    createWindow();
    assert.strictEqual(made[0].opts.width, 1280);
    assert.strictEqual(made[0].opts.height, 800);
    assert.ok(!('x' in made[0].opts));
  } finally { rm(d); }
});

test('ventana: restaura tamaño, posición y maximizado guardados', () => {
  const d = tmp();
  try {
    fs.writeFileSync(file(d), JSON.stringify({ x: 100, y: 50, width: 1000, height: 700, maximized: true }));
    const { createWindow, made } = load(d);
    createWindow();
    const o = made[0].opts;
    assert.deepStrictEqual([o.x, o.y, o.width, o.height], [100, 50, 1000, 700]);
    assert.strictEqual(made[0].max, true);
  } finally { rm(d); }
});

test('ventana: ignora datos corruptos o una posición fuera de todas las pantallas', () => {
  const d = tmp();
  try {
    fs.writeFileSync(file(d), 'basura');
    let r = load(d); r.createWindow();
    assert.strictEqual(r.made[0].opts.width, 1280);
    fs.writeFileSync(file(d), JSON.stringify({ x: 5000, y: 5000, width: 900, height: 600 }));
    r = load(d); r.createWindow();
    assert.strictEqual(r.made[0].opts.width, 1280, 'monitor desconectado: vuelve al tamaño por defecto');
    fs.writeFileSync(file(d), JSON.stringify({ x: 'a', y: 0, width: 900, height: 600 }));
    r = load(d); r.createWindow();
    assert.strictEqual(r.made[0].opts.width, 1280);
  } finally { rm(d); }
});

test('ventana: guarda al redimensionar (con pausa) y al cerrar', async () => {
  const d = tmp();
  try {
    const { createWindow, made } = load(d);
    createWindow();
    const w = made[0];
    w.bounds = { x: 10, y: 20, width: 1100, height: 650 };
    w.emit('resize'); w.emit('move');
    assert.ok(!fs.existsSync(file(d)), 'espera a que termine el movimiento');
    await sleep(600);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(file(d), 'utf8')), { x: 10, y: 20, width: 1100, height: 650, maximized: false });
    w.max = true; w.bounds = { x: 30, y: 40, width: 900, height: 600 };
    w.emit('close');
    assert.strictEqual(JSON.parse(fs.readFileSync(file(d), 'utf8')).maximized, true);
  } finally { rm(d); }
});
