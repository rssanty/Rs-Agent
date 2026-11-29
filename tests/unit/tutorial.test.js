
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { boot } = require('../renderer-env');

const R = p => fs.readFileSync(path.join(__dirname, '../../src/renderer/js', p), 'utf8');
const grab = (src, name, end) => {
  const a = src.indexOf('const ' + name + ' ='), b = src.indexOf(end, a) + end.length;
  const cfg = () => 0, row = () => 0; 
  return eval('(() => {' + src.slice(a, b).replace('const ' + name + ' =', 'return') + '})()');
};
const tut = R('tutorial.js');
const STEPS = grab(tut, 'STEPS', '\n  ];');
const EXTRA = grab(tut, 'EXTRA', '\n  };');
const en = R('i18n-en.js');
const DICT = (() => { const I18N_EN = eval('(() => {' + en + ';return I18N_EN})()'); return I18N_EN; })();
const sleep = ms => new Promise(r => setTimeout(r, ms));

test('tutorial: tiene pasos con título, texto y capítulo', () => {
  assert.ok(STEPS.length >= 40);
  for (const s of STEPS) { assert.ok(s.title && s.text && s.chap, JSON.stringify(s).slice(0, 80)); }
  const titles = STEPS.map(s => s.title);
  assert.strictEqual(new Set(titles).size, titles.length, 'no hay títulos repetidos');
  for (const t of ['Idioma', 'Registro de errores']) assert.ok(titles.includes(t), t);
});

test('tutorial: todos los textos, capítulos y ejemplos están traducidos al inglés', () => {
  const faltan = new Set();
  const need = s => { if (typeof s === 'string' && s && !(s in DICT)) faltan.add(s.slice(0, 60)); };
  STEPS.forEach(s => { need(s.chap); need(s.title); need(s.text); need(s.type); });
  Object.values(EXTRA).forEach(x => { [].concat(x.ex || []).forEach(need); need(x.type); });
  assert.deepStrictEqual([...faltan], []);
});

test('tutorial: los ejemplos corresponden a un paso real', () => {
  const titles = new Set(STEPS.map(s => s.title));
  for (const k of Object.keys(EXTRA)) assert.ok(titles.has(k), 'ejemplo huérfano: ' + k);
});

test('tutorial: los pasos de Configuración apuntan a filas que existen', async () => {
  const u = await boot({ overrides: { mcpList: { servers: [], status: {} } } });
  try {
    for (const s of STEPS.filter(s => s.cfg)) {
      u.w.eval(`cfgSec = ${JSON.stringify(s.cfg)}; go('config')`);
      await sleep(20);
      if (typeof s.target === 'string') assert.ok(u.doc.querySelector(s.target), `${s.title}: falta ${s.target}`);
    }
    u.w.eval("cfgSec = 'gen'; go('config')");
    await sleep(20);
    const gen = [...u.doc.querySelectorAll('.cpane .setrow strong')].map(e => e.textContent);
    for (const t of ['Idioma', 'Registro de errores', 'Sonidos', 'Aprobar ediciones solas']) assert.ok(gen.some(g => g.includes(t)), 'sin fila ' + t);
    assert.deepStrictEqual(u.errors, []);
  } finally { u.close(); }
});
