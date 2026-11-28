// La interfaz real (index.html y sus scripts) en jsdom con un api falso.
const test = require('node:test');
const assert = require('node:assert');
const { boot } = require('../renderer-env');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const text = el => el.textContent.replace(/\s+/g, ' ').trim();

test('interfaz: arranca sin errores y carga proveedores, claves y modelos', async () => {
  const u = await boot();
  try {
    assert.deepStrictEqual(u.errors, []);
    assert.strictEqual(u.$('provider').value, 'anthropic');
    assert.ok(u.$('provider').options.length >= 6);
    const labels = [...u.$('provider').options].map(o => o.text);
    assert.ok(labels.some(l => /ChatGPT.*\(sin key\)/.test(l)), 'avisa de los proveedores sin clave');
    assert.ok(!labels.find(l => /Claude/.test(l)).includes('sin key'));
    const names = u.calls.map(c => c[0]);
    for (const n of ['providers', 'skills', 'chats', 'models', 'working']) assert.ok(names.includes(n), n);
    assert.strictEqual(u.$('model').value, u.results.providers.anthropic.models[0]);
    assert.match(text(u.$('newChat')), /Nuevo chat/);
    assert.strictEqual(u.doc.documentElement.lang, 'es');
  } finally { u.close(); }
});

test('interfaz: enviar un mensaje llama a api.send con proveedor y modelo', async () => {
  const u = await boot();
  try {
    u.w.eval("go('chat')");
    u.$('input').value = 'hola mundo';
    u.$('send').click();
    await sleep(60);
    const s = u.calls.find(c => c[0] === 'send');
    assert.ok(s, 'se llamó a api.send');
    assert.strictEqual(s[1], 'hola mundo');
    assert.strictEqual(s[2].provider, 'anthropic');
    assert.strictEqual(s[2].model, u.results.providers.anthropic.models[0]);
    assert.strictEqual(u.$('input').value, '', 'el cuadro queda vacío');
    assert.match(u.doc.body.textContent, /hola mundo/);
  } finally { u.close(); }
});

test('interfaz: el idioma automático sigue al sistema', async () => {
  const es = await boot({ lang: 'auto', navLang: 'es-MX' });
  const en = await boot({ lang: 'auto', navLang: 'en-GB' });
  try {
    assert.match(text(es.$('newChat')), /Nuevo chat/);
    assert.strictEqual(es.doc.documentElement.lang, 'es');
    assert.match(text(en.$('newChat')), /New chat/);
    assert.strictEqual(en.doc.documentElement.lang, 'en');
  } finally { es.close(); en.close(); }
});

test('interfaz: con idioma inglés los textos fijos salen traducidos', async () => {
  const u = await boot({ lang: 'en' });
  try {
    assert.strictEqual(u.doc.documentElement.lang, 'en');
    assert.match(text(u.$('newChat')), /New chat/);
    assert.strictEqual(u.$('input').getAttribute('placeholder'), 'Type a message, or / to use a skill...');
    assert.ok(![...u.doc.querySelectorAll('[title]')].some(e => e.getAttribute('title') === 'Detener'), 'sin títulos sin traducir');
    const opts = [...u.$('provider').options].map(o => o.text);
    assert.ok(opts.some(o => /\(sin key\)/.test(o)), 'lo que lleva datos variables sigue en español');
  } finally { u.close(); }
});

function openGeneral(u) {
  u.w.eval("go('config')");
  const gen = [...u.doc.querySelectorAll('#vConfig .cm')].find(b => /^General$/.test(text(b)));
  if (gen) gen.click();
}

test('interfaz: ajustes con selector de idioma y botón del registro de errores', async () => {
  const u = await boot({ lang: 'auto' });
  try {
    openGeneral(u);
    await sleep(40);
    const sel = u.doc.querySelector('select[aria-label="Idioma"], select[aria-label="Language"]');
    assert.ok(sel, 'hay selector de idioma');
    assert.deepStrictEqual([...sel.options].map(o => o.value), ['auto', 'es', 'en']);
    assert.strictEqual(sel.value, 'auto');
    const log = [...u.doc.querySelectorAll('button')].find(b => /Abrir registro/.test(b.textContent));
    assert.ok(log, 'hay botón para abrir el registro');
    log.click();
    await sleep(40);
    assert.ok(u.calls.some(c => c[0] === 'openLogs'));
    assert.strictEqual(log.textContent, 'Abierto ✓');

    // cambiar a inglés traduce al instante y se recuerda
    sel.value = 'en';
    sel.dispatchEvent(new u.w.Event('change'));
    await sleep(40);
    assert.strictEqual(u.w.localStorage.getItem('rs.lang'), '"en"');
    assert.strictEqual(u.doc.documentElement.lang, 'en');
    assert.match(text(u.$('newChat')), /New chat/);
    assert.ok([...u.doc.querySelectorAll('strong')].some(e => text(e) === 'Error log'), 'el ajuste del registro aparece en inglés');
    assert.strictEqual(log.textContent, 'Opened ✓');
    assert.deepStrictEqual([...u.doc.querySelectorAll('#vConfig .cm')].map(text), ['General', 'Providers', 'Usage and costs', 'Appearance', 'Projects', 'MCP', 'Shortcuts'], 'el menú de ajustes entero en inglés');

    // y de vuelta al español
    sel.value = 'es';
    sel.dispatchEvent(new u.w.Event('change'));
    await sleep(40);
    assert.match(text(u.$('newChat')), /Nuevo chat/);
    assert.strictEqual(u.doc.documentElement.lang, 'es');
  } finally { u.close(); }
});

test('interfaz: si el registro no se puede abrir lo dice', async () => {
  const u = await boot({ overrides: { openLogs: 'El registro todavía no está activo.' } });
  try {
    openGeneral(u);
    await sleep(40);
    const log = [...u.doc.querySelectorAll('button')].find(b => /Abrir registro/.test(b.textContent));
    log.click();
    await sleep(40);
    assert.strictEqual(log.textContent, 'No se pudo abrir');
  } finally { u.close(); }
});

test('interfaz: skills activadas aparecen y las claves ausentes se avisan', async () => {
  const u = await boot({ withKey: 'openai', skills: [{ id: 's1', name: 'Revisar código', cmd: 'revisar', desc: 'Revisa', text: 'x', enabled: true }] });
  try {
    assert.strictEqual(u.$('provider').value, 'openai');
    assert.ok([...u.$('provider').options].find(o => /Claude/.test(o.text)).text.includes('sin key'));
    u.w.eval("go('skills')");
    await sleep(30);
    assert.match(u.doc.body.textContent, /Revisar código/);
  } finally { u.close(); }
});
