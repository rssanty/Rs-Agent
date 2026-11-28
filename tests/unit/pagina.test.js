// Código que corre dentro de la página (scan.js y a11y.js) ejecutado en un DOM de prueba (jsdom).
const test = require('node:test');
const assert = require('node:assert');
const { JSDOM } = require('jsdom');
const scan = require('../../src/main/betatester/scan');
const a11y = require('../../src/main/betatester/a11y');

// Los objetos que salen de jsdom son de otro "realm": se copian para poder compararlos.
const out = v => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

// jsdom no calcula posiciones: cada elemento declara su caja con data-box="izq,arr,ancho,alto".
// Tampoco da los valores por defecto de un navegador (opacity 1, background-image none): se añaden con una hoja de estilos.
function page(html, { width = 1000, height = 700 } = {}) {
  const dom = new JSDOM('<!doctype html><html><head><title>Demo</title><style>*{opacity:1;background-image:none}</style></head><body>' + html + '</body></html>', { runScripts: 'outside-only', url: 'http://demo.test/p' });
  const w = dom.window;
  const box = el => {
    const b = el && el.getAttribute && el.getAttribute('data-box');
    const [x, y, ww, hh] = b ? b.split(',').map(Number) : [0, 0, 0, 0];
    return { left: x, top: y, width: ww, height: hh, right: x + ww, bottom: y + hh, x, y };
  };
  w.Element.prototype.getBoundingClientRect = function () { return box(this); };
  w.Range.prototype.getBoundingClientRect = function () { return box(this.startContainer.parentElement); };
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, configurable: true });
  w.document.elementFromPoint = () => null;
  if (!w.CSS) w.CSS = { escape: s => s };
  Object.defineProperty(w, 'innerWidth', { value: width });
  Object.defineProperty(w, 'innerHeight', { value: height });
  return { w, doc: w.document, scan: () => out(w.eval(scan.source)), audit: () => out(w.eval('(' + a11y.audit.toString() + ')()')), active: () => out(w.eval('(' + a11y.active.toString() + ')()')), focusable: () => w.eval('(' + a11y.countFocusable.toString() + ')()') };
}
const byText = (r, t) => r.items.find(i => i.text === t);

test('scan: botones, enlaces, campos, listas y casillas con su tipo y su posición', () => {
  const p = page(`
    <button data-box="10,20,80,30">Guardar</button>
    <a href="/x" data-box="10,60,60,20">Ayuda</a>
    <label for="mail">Correo</label>
    <input id="mail" value="a@b.c" data-box="10,100,200,30">
    <input type="password" placeholder="Clave" value="secreta" data-box="10,140,200,30">
    <select data-box="10,180,100,30"><option>Rojo</option><option selected>Azul</option></select>
    <input type="checkbox" name="acepto" checked data-box="10,220,20,20">
    <input type="submit" value="Enviar" data-box="10,250,80,30">
    <button disabled data-box="10,290,80,30">Borrar</button>
    <textarea placeholder="Notas" data-box="10,330,200,60"></textarea>
    <div role="tab" data-box="10,400,60,20">Inicio</div>
    <div role="menuitem" data-box="10,430,60,20">Salir</div>`);
  const r = p.scan();
  assert.strictEqual(r.title, 'Demo');
  assert.strictEqual(r.url, 'http://demo.test/p');
  assert.deepStrictEqual([r.vw, r.vh], [1000, 700]);
  assert.deepStrictEqual(byText(r, 'Guardar'), { kind: 'botón', text: 'Guardar', x: 10, y: 20, w: 80, h: 30 });
  assert.strictEqual(byText(r, 'Ayuda').kind, 'enlace');
  assert.strictEqual(byText(r, 'Correo = "a@b.c"').kind, 'campo');
  assert.strictEqual(byText(r, 'Clave').kind, 'campo', 'la contraseña no muestra su valor');
  assert.strictEqual(byText(r, 'sin nombre = "Azul"').kind, 'lista');
  assert.strictEqual(byText(r, 'acepto = "on" (marcada)').kind, 'casilla');
  assert.strictEqual(byText(r, 'Enviar').kind, 'botón');
  assert.strictEqual(byText(r, 'Borrar (deshabilitado)').kind, 'botón');
  assert.strictEqual(byText(r, 'Notas').kind, 'campo');
  assert.strictEqual(byText(r, 'Inicio').kind, 'pestaña');
  assert.strictEqual(byText(r, 'Salir').kind, 'menú');
});

test('scan: iconos sin texto toman su nombre de la clase, el alt, el título o el aria-label', () => {
  const p = page(`
    <button data-box="0,0,30,30"><i class="fa-trash"></i></button>
    <button data-box="40,0,30,30"><img src="/img/lupa.png" alt="Buscar"></button>
    <button data-box="80,0,30,30"><img src="/img/engranaje.svg?v=2"></button>
    <button data-box="120,0,30,30"><svg><title>Cerrar sesión</title></svg></button>
    <button aria-label="Menú principal" data-box="160,0,30,30"></button>
    <button data-box="200,0,30,30"><span class="material-icons">home</span></button>
    <button data-testid="btn-extra" data-box="240,0,30,30"></button>`);
  const r = p.scan();
  assert.strictEqual(byText(r, 'trash').kind, 'icono botón');
  assert.strictEqual(byText(r, 'Buscar').kind, 'icono botón');
  assert.ok(byText(r, 'engranaje'));
  assert.ok(byText(r, 'Cerrar sesión'));
  assert.strictEqual(byText(r, 'Menú principal').kind, 'icono botón');
  assert.ok(byText(r, 'home'));
  assert.ok(byText(r, 'btn-extra'));
});

test('scan: ignora lo oculto, lo diminuto y lo que está fuera de la pantalla', () => {
  const p = page(`
    <button data-box="0,0,80,30">Visible</button>
    <button style="display:none" data-box="0,40,80,30">Oculto</button>
    <button style="visibility:hidden" data-box="0,80,80,30">Invisible</button>
    <button style="opacity:0" data-box="0,120,80,30">Transparente</button>
    <button data-box="0,160,2,2">Punto</button>
    <button data-box="0,900,80,30">Abajo</button>
    <button data-box="2000,0,80,30">Derecha</button>
    <button data-box="-200,0,50,30">Izquierda</button>`);
  assert.deepStrictEqual(p.scan().items.map(i => i.text), ['Visible']);
});

test('scan: elementos con cursor pointer, textos sueltos y anidados sin duplicar', () => {
  const p = page(`
    <div style="cursor:pointer" data-box="0,0,100,30"><span style="cursor:pointer" data-box="0,0,50,30">Tarjeta</span></div>
    <p data-box="0,50,300,20">Un párrafo de texto</p>
    <p data-box="0,80,300,20">x</p>
    <p style="display:none" data-box="0,110,300,20">Párrafo oculto</p>
    <button data-box="0,140,100,30"><span data-box="0,140,100,30">Dentro</span></button>
    <a href="/y" data-box="0,180,100,30"><b data-box="0,180,100,30">Dentro</b></a>`);
  const r = p.scan();
  assert.ok(r.items.some(i => i.text === 'Tarjeta' && i.kind === 'clic'));
  assert.strictEqual(r.items.find(i => i.text === 'Un párrafo de texto').kind, 'texto');
  assert.ok(!r.items.some(i => i.text === 'x' || i.text === 'Párrafo oculto'));
  assert.strictEqual(r.items.filter(i => i.text === 'Dentro').length, 2, 'uno por botón o enlace, no repetidos');
  assert.ok(r.items.filter(i => i.text === 'Dentro').every(i => i.kind !== 'texto'));
});

test('scan: scroll vertical y componentes con shadow DOM', () => {
  const p = page('<div id="host"></div><button data-box="0,0,60,30">Normal</button>', { height: 500 });
  const sh = p.doc.getElementById('host').attachShadow({ mode: 'open' });
  sh.innerHTML = '<button data-box="100,0,80,30">En sombra</button>';
  Object.defineProperty(p.doc.documentElement, 'scrollHeight', { value: 1500, configurable: true });
  p.doc.documentElement.scrollTop = 200;
  const r = p.scan();
  assert.ok(byText(r, 'En sombra'));
  assert.ok(byText(r, 'Normal'));
  assert.strictEqual(r.scrollMax, 1000);
  assert.strictEqual(r.scrollY, 200);
});

// ---- accesibilidad
const types = r => r.issues.map(i => i.type);

test('a11y.audit: detecta imágenes, campos, controles, orden y repetidos', () => {
  const p = page(`
    <img src="a.png" data-box="0,0,50,50">
    <img src="b.png" alt="" data-box="0,0,50,50">
    <input id="n1" data-box="0,60,100,20">
    <input id="n2" placeholder="Solo placeholder" data-box="0,90,100,20">
    <input id="n3" aria-label="Con etiqueta" data-box="0,120,100,20">
    <label for="n4">Con label</label><input id="n4" data-box="0,150,100,20">
    <label>Envuelto <input data-box="0,180,100,20"></label>
    <button data-box="0,210,30,30"></button>
    <a href="/x" data-box="0,250,30,30"><img src="i.png" alt="Inicio" data-box="0,250,30,30"></a>
    <div tabindex="3" data-box="0,290,10,10">x</div>
    <h2 data-box="0,300,100,20">Sección</h2><h4 data-box="0,330,100,20">Salto</h4>
    <span id="rep" data-box="0,360,10,10">a</span><span id="rep" data-box="0,370,10,10">b</span>`);
  const r = p.audit();
  const t = types(r);
  assert.ok(t.includes('idioma') && t.includes('encabezados'));
  assert.strictEqual(t.filter(x => x === 'imagen sin alt').length, 1, 'alt vacío es válido');
  assert.ok(r.issues.some(i => i.type === 'campo sin etiqueta' && i.el.startsWith('input#n1')));
  assert.ok(r.issues.some(i => i.type === 'campo solo con placeholder' && i.el.startsWith('input#n2')));
  assert.ok(!r.issues.some(i => /input#n3|input#n4/.test(i.el)), 'aria-label y label for cuentan');
  assert.strictEqual(t.filter(x => x === 'campo sin etiqueta').length, 1, 'el input dentro de un label cuenta');
  assert.ok(r.issues.some(i => i.type === 'control sin nombre' && i.el.startsWith('button')));
  assert.ok(!r.issues.some(i => i.type === 'control sin nombre' && i.el.startsWith('a')), 'una imagen con alt da nombre al enlace');
  assert.ok(t.includes('tabindex positivo'));
  assert.ok(r.issues.some(i => i.type === 'encabezados' && /h2 a h4/.test(i.msg)));
  assert.ok(r.issues.some(i => i.type === 'encabezados' && /ningún <h1>/.test(i.msg)));
  assert.ok(r.issues.some(i => i.type === 'id duplicado' && /#rep aparece 2/.test(i.msg)));
  assert.strictEqual(r.total, r.issues.length);
});

test('a11y.audit: página correcta sin problemas y título/idioma', () => {
  const p = page('<h1 data-box="0,0,200,30" style="color:#000;background-color:#fff">Título</h1><button data-box="0,40,80,30" style="color:#000;background-color:#fff">Ok</button>');
  p.doc.documentElement.lang = 'es';
  const r = p.audit();
  assert.deepStrictEqual(r.issues, []);
  assert.ok(r.checked >= 2);
  p.doc.title = '';
  p.doc.documentElement.removeAttribute('lang');
  assert.deepStrictEqual(types(p.audit()).sort(), ['idioma', 'título']);
});

test('a11y.audit: contraste insuficiente según tamaño y fondo', () => {
  const p = page(`
    <p data-box="0,0,200,20" style="color:#999;background-color:#fff;font-size:14px">Gris claro</p>
    <p data-box="0,30,200,20" style="color:#000;background-color:#fff;font-size:14px">Negro</p>
    <p data-box="0,60,200,30" style="color:#888;background-color:#fff;font-size:30px">Grande</p>
    <p data-box="0,95,200,20" style="color:#888;background-color:#fff;font-size:14px">Mediano</p>
    <div style="background-color:#000" data-box="0,100,300,40"><p data-box="0,100,200,20" style="color:#222;font-size:14px">Sobre fondo oscuro</p></div>
    <div style="background-image:url(x.png)" data-box="0,150,300,40"><p data-box="0,150,200,20" style="color:#999;font-size:14px">Sobre imagen</p></div>
    <p data-box="0,200,200,20" style="color:rgba(0,0,0,0.2);background-color:#fff;font-size:14px">Translúcido</p>`);
  const low = p.audit().issues.filter(i => i.type === 'contraste bajo').map(i => i.el);
  assert.ok(low.some(e => e.includes('Gris claro')));
  assert.ok(!low.some(e => e.includes('Negro')));
  assert.ok(!low.some(e => e.includes('Grande')), 'texto grande necesita solo 3:1');
  assert.ok(low.some(e => e.includes('Mediano')), 'el mismo gris en texto pequeño sí falla');
  assert.ok(low.some(e => e.includes('Sobre fondo oscuro')));
  assert.ok(!low.some(e => e.includes('Sobre imagen')), 'con imagen de fondo no se puede medir');
  assert.ok(low.some(e => e.includes('Translúcido')));
  assert.match(p.audit().issues.find(i => i.el.includes('Gris claro')).msg, /Contraste 2\.\d\d:1 \(mínimo 4\.5:1\)/);
});

test('a11y: foco del teclado y elementos enfocables', () => {
  const p = page(`
    <a href="/x" data-box="0,0,40,20">Enlace</a>
    <button id="b" data-box="0,30,60,20" style="box-shadow:0 0 0 2px blue">Con anillo</button>
    <input data-box="0,60,100,20" aria-label="Campo">
    <button disabled data-box="0,90,60,20">Apagado</button>
    <button style="display:none" data-box="0,120,60,20">Oculto</button>
    <div tabindex="-1" data-box="0,150,60,20">No</div>
    <div tabindex="0" data-box="0,180,60,20">Sí</div>
    <button id="fuera" data-box="0,2000,60,20">Lejos</button>`);
  assert.strictEqual(p.focusable(), 5);
  assert.strictEqual(p.active(), null, 'sin foco');
  p.doc.getElementById('b').focus();
  assert.deepStrictEqual(p.active(), { name: 'button#b "Con anillo"', focusRing: true, inView: true });
  p.doc.querySelector('input').focus();
  const a = p.active();
  assert.strictEqual(a.focusRing, false);
  assert.match(a.name, /^input "Campo"/);
  p.doc.getElementById('fuera').focus();
  assert.strictEqual(p.active().inView, false);
});
