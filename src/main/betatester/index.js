const detect = require('./detect');
const session = require('./session');
const report = require('./report');
const script = require('./script');

const obj = (properties, required) => ({ type: 'object', properties, ...(required ? { required } : {}) });
const str = { type: 'string' };
const target = { item: { type: 'integer' }, cell: str };

const DEFS = [
  { name: 'test_detect', description: 'Analiza el proyecto y dice qué tipo es (web, escritorio, consola) y cómo ejecutarlo.', parameters: obj({}) },
  { name: 'test_open', description: 'Lanza el proyecto y enfoca su ventana. Web: levanta el servidor y abre una ventana del navegador. Escritorio: ejecuta y enfoca la ventana. Opcional: command, url, title. Con attach=true y title engancha una ventana que ya está abierta (con port engancha una app con depuración remota). Con session="nombre" abre otra app sin cerrar las demás (varias a la vez; cambia con test_use). Si la sesión ya tenía una app, la cierra por completo antes de abrirla de nuevo. Web y Electron se leen por DOM: ven iconos y consola. La app en prueba muestra un marco azul "Rs Studios AI". Si no abre ventana ni escribe log, vigila el proceso (hijos, CPU, puertos, red, archivos) y devuelve un informe de comportamiento.', parameters: obj({ command: str, url: str, title: str, attach: { type: 'boolean' }, port: { type: 'integer' }, session: str }) },
  { name: 'test_restart', description: 'Cierra la app por completo y la abre de nuevo con los mismos argumentos. Úsalo tras cambiar el código (también se hace solo la siguiente vez que uses una herramienta test_*).', parameters: obj({}) },
  { name: 'test_look', description: 'Captura la ventana de la app y devuelve el texto visible con su celda (columna,fila) en una cuadrícula y el número de captura (#). En Windows también lee los nombres de botones e iconos por accesibilidad. Con zoom="columna,fila" amplía esa zona para más precisión.', parameters: obj({ zoom: str, lang: str }) },
  { name: 'test_wait', description: 'Espera a que aparezca (text) o desaparezca (gone) un texto en pantalla, o simplemente N segundos (seconds, máx. 30). Úsalo tras acciones lentas: carga, red, animaciones. Devuelve la pantalla actualizada o avisa si venció el tiempo.', parameters: obj({ text: str, gone: str, seconds: { type: 'integer' } }) },
  { name: 'test_click', description: 'Hace clic en un elemento (item = número # de test_look) o en una celda (cell = "columna,fila") de la vista actual. Devuelve la pantalla actualizada.', parameters: obj({ item: { type: 'integer' }, cell: str, button: { type: 'string', enum: ['left', 'right'] }, double: { type: 'boolean' } }) },
  { name: 'test_hover', description: 'Pasa el mouse sobre un elemento (item o cell) sin hacer clic: prueba menús desplegables, tooltips y estados hover. Devuelve la pantalla actualizada.', parameters: obj(target) },
  { name: 'test_drag', description: 'Arrastra desde un elemento o celda (item o cell) hasta otro (to_item o to_cell) o un desplazamiento (dx, dy en píxeles). Sirve para sliders, reordenar listas, arrastrar y soltar y mover elementos.', parameters: obj({ ...target, to_item: { type: 'integer' }, to_cell: str, dx: { type: 'integer' }, dy: { type: 'integer' } }) },
  { name: 'test_fill', description: 'Rellena un campo (item o cell): hace clic, borra lo que había y escribe text. Con submit=true pulsa Enter al final. Con text vacío solo limpia el campo.', parameters: obj({ ...target, text: str, submit: { type: 'boolean' } }) },
  { name: 'test_select', description: 'Elige una opción (option: texto o valor) de un desplegable <select> (item o cell). En desplegables personalizados haz clic y luego clic en la opción.', parameters: obj({ ...target, option: str }, ['option']) },
  { name: 'test_upload', description: 'Sube archivos: files = rutas dentro del proyecto. Web/Electron: indica el campo (item o cell) o un selector CSS; también funciona sobre un botón que abre el selector. App nativa: indica el botón de subir (item o cell) y se maneja el diálogo Abrir del sistema (en Linux un archivo por vez; en Windows varios si están en la misma carpeta).', parameters: obj({ ...target, selector: str, files: { type: 'array', items: str } }, ['files']) },
  { name: 'test_dialog', description: 'Maneja diálogos. action="accept" o "dismiss" responde alertas/confirmaciones/prompts de JavaScript (text para responder un prompt). action="native" pasa a controlar un diálogo del sistema recién abierto (Abrir, Guardar, alertas); con file escribe esa ruta (dentro del proyecto) y pulsa Enter. action="back" vuelve a la ventana principal (también vuelve solo al cerrarse el diálogo).', parameters: obj({ action: { type: 'string', enum: ['accept', 'dismiss', 'native', 'back'] }, text: str, file: str }) },
  { name: 'test_type', description: 'Escribe texto con el teclado en la ventana de la app. Devuelve la pantalla actualizada.', parameters: obj({ text: str }, ['text']) },
  { name: 'test_key', description: 'Pulsa una tecla o combinación: enter, tab, esc, up, down, f5, ctrl+s, alt+f4, ctrl+shift+t.', parameters: obj({ keys: str }, ['keys']) },
  { name: 'test_scroll', description: 'Desplaza con la rueda del mouse (en item o cell, o en el centro de la ventana).', parameters: obj({ direction: { type: 'string', enum: ['up', 'down'] }, amount: { type: 'integer' }, item: { type: 'integer' }, cell: str }, ['direction']) },
  { name: 'test_diff', description: 'Compara la pantalla de ahora con la referencia y dice qué cambió (porcentaje, zona y celdas) y guarda una imagen con lo cambiado en rojo. mark=true guarda la pantalla actual como referencia; sin mark compara con esa referencia o, si no hay, con la última captura.', parameters: obj({ mark: { type: 'boolean' } }) },
  { name: 'test_resize', description: 'Cambia el tamaño de la ventana para probar pantallas distintas. preset: mobile (375×667), tablet (768×1024), desktop (1280×860) o reset (solo web/Electron); o width y height en píxeles.', parameters: obj({ preset: { type: 'string', enum: ['mobile', 'tablet', 'desktop', 'reset'] }, width: { type: 'integer' }, height: { type: 'integer' } }) },
  { name: 'test_perf', description: 'Mide rendimiento: tiempo de arranque, tiempos de carga de la página, memoria JS, nodos DOM, CPU y memoria de los procesos de la app. Llámalo antes y después de usar la app para ver el cambio.', parameters: obj({}) },
  { name: 'test_a11y', description: 'Revisa accesibilidad en web/Electron: imágenes sin alt, campos sin etiqueta, botones sin nombre, contraste, encabezados, ids repetidos y navegación con Tab (orden, trampas e indicador de foco). keyboard=false omite la prueba de teclado.', parameters: obj({ keyboard: { type: 'boolean' } }) },
  { name: 'test_use', description: 'Varias apps a la vez. Sin name lista las sesiones; con name cambia a esa sesión (o la crea). Las acciones siguientes se aplican a la sesión activa.', parameters: obj({ name: str }) },
  { name: 'test_record', description: 'Graba el recorrido para repetirlo después como prueba de regresión. action: start (con name), stop (guarda el guion en .agente/scripts), list o status.', parameters: obj({ action: { type: 'string', enum: ['start', 'stop', 'list', 'status'] }, name: str }) },
  { name: 'test_replay', description: 'Reproduce un guion grabado (name) y dice qué pasos pasaron o fallaron. Los test_wait con text sirven de comprobación. continue=true sigue tras un fallo.', parameters: obj({ name: str, continue: { type: 'boolean' } }, ['name']) },
  { name: 'test_console', description: 'Muestra los errores y avisos de la consola del navegador/app (excepciones, console.error, fallos de red HTTP 4xx/5xx) y la salida del proceso.', parameters: obj({}) },
  { name: 'test_report', description: 'Guarda un reporte de pruebas (resumen, recorrido y errores con pasos para reproducir) en .agente/reports. Cada error debe llevar screenshot: el número # de la captura donde se ve (de test_look), y el reporte la incrusta.', parameters: obj({ title: str, summary: str, steps: { type: 'array', items: str }, bugs: { type: 'array', items: obj({ title: str, severity: str, steps: { type: 'array', items: str }, expected: str, actual: str, screenshot: str }) } }) },
  { name: 'test_close', description: 'Cierra por completo la app de la sesión activa que abrió test_open y detiene su servidor. all=true cierra las de todas las sesiones.', parameters: obj({ all: { type: 'boolean' } }) }
];

const NO_APPROVAL = new Set(['test_detect', 'test_look', 'test_wait', 'test_diff', 'test_perf', 'test_a11y', 'test_use', 'test_record', 'test_console', 'test_report', 'test_close']);
const ALWAYS_ASK = new Set(['test_open', 'test_restart', 'test_replay']);
// Herramientas que usan la app abierta: si cambió el código, antes se reabre sola.
const FRESHEN = new Set(['test_look', 'test_wait', 'test_click', 'test_hover', 'test_drag', 'test_fill', 'test_select', 'test_upload', 'test_dialog', 'test_type', 'test_key', 'test_scroll', 'test_diff', 'test_resize', 'test_perf', 'test_a11y']);
const RECORD = new Set(['test_open', 'test_wait', 'test_click', 'test_hover', 'test_drag', 'test_fill', 'test_select', 'test_upload', 'test_dialog', 'test_type', 'test_key', 'test_scroll', 'test_resize']);

const isTool = n => DEFS.some(d => d.name === n);
const needsApproval = n => isTool(n) && !NO_APPROVAL.has(n);
const alwaysAsk = n => ALWAYS_ASK.has(n);

function describe(name, a = {}) {
  const at = a.item != null ? 'elemento #' + a.item : 'celda ' + (a.cell || '?');
  switch (name) {
    case 'test_detect': return 'Analizar el tipo de proyecto';
    case 'test_open': {
      const ses = a.session ? ' (sesión ' + a.session + ')' : '';
      if (a.attach) {
        const who = a.port ? `el navegador o app con depuración remota en el puerto ${a.port}${a.title ? ` (ventana "${a.title}")` : ''}` : `la ventana "${a.title || '(sin título)'}"`;
        return `Enganchar ${who}: podrá leer y controlar todo lo que muestre${ses}`;
      }
      return `Lanzar y probar${a.command ? ': ' + a.command : ' el proyecto detectado'}${a.url ? ' en ' + a.url : ''}${ses}`;
    }
    case 'test_restart': return 'Cerrar la app por completo y abrirla de nuevo';
    case 'test_look': return a.zoom ? `Mirar la pantalla (zoom ${a.zoom})` : 'Mirar la pantalla';
    case 'test_wait': return a.text ? `Esperar a que aparezca "${String(a.text).slice(0, 40)}"` : a.gone ? `Esperar a que desaparezca "${String(a.gone).slice(0, 40)}"` : `Esperar ${a.seconds || 1} s`;
    case 'test_click': return `Clic ${a.button === 'right' ? 'derecho ' : ''}${a.double ? 'doble ' : ''}en ${a.item != null ? 'elemento #' + a.item : 'celda ' + (a.cell || '?')}`;
    case 'test_hover': return `Pasar el mouse sobre ${at}`;
    case 'test_drag': return `Arrastrar ${at} hasta ${a.to_item != null ? 'elemento #' + a.to_item : a.to_cell ? 'celda ' + a.to_cell : `(${a.dx || 0}, ${a.dy || 0}) px`}`;
    case 'test_fill': return `Rellenar ${at} con "${String(a.text || '').slice(0, 40)}"`;
    case 'test_select': return `Elegir "${String(a.option || '').slice(0, 40)}" en ${at}`;
    case 'test_upload': return `Subir ${[].concat(a.files || []).join(', ').slice(0, 60)}`;
    case 'test_dialog': return a.action === 'native' || !a.action ? `Controlar un diálogo del sistema${a.file ? ' y escribir ' + a.file : ''}` : a.action === 'back' ? 'Volver a la ventana principal' : `${a.action === 'accept' ? 'Aceptar' : 'Cancelar'} el diálogo`;
    case 'test_type': return `Escribir "${String(a.text || '').slice(0, 60)}"`;
    case 'test_key': return `Pulsar ${a.keys}`;
    case 'test_scroll': return `Desplazar ${a.direction === 'up' ? 'arriba' : 'abajo'} ×${a.amount || 3}`;
    case 'test_diff': return a.mark ? 'Guardar la pantalla de referencia' : 'Comparar con la pantalla de referencia';
    case 'test_resize': return a.preset ? `Cambiar el tamaño (${a.preset})` : `Cambiar el tamaño a ${a.width}×${a.height}`;
    case 'test_perf': return 'Medir el rendimiento';
    case 'test_a11y': return 'Revisar la accesibilidad';
    case 'test_use': return a.name ? `Cambiar a la sesión "${a.name}"` : 'Listar las sesiones';
    case 'test_record': return `Grabación: ${a.action || 'status'}${a.name ? ' ' + a.name : ''}`;
    case 'test_replay': return `Reproducir el guion "${a.name}"`;
    case 'test_console': return 'Leer la consola';
    case 'test_report': return 'Guardar el reporte de pruebas';
    case 'test_close': return a.all ? 'Cerrar todas las apps de prueba' : 'Cerrar la app de prueba';
    default: return name;
  }
}

const sleep = (ms, signal) => new Promise((res, rej) => {
  const err = () => Object.assign(new Error('Detenido.'), { name: 'AbortError' });
  if (signal && signal.aborted) return rej(err());
  const t = setTimeout(res, ms);
  if (signal) signal.addEventListener('abort', () => { clearTimeout(t); rej(err()); }, { once: true });
});

async function visibleText(ctx) {
  const S = session.S;
  if (S.mode === 'cdp' && S.cdp && !S.cdp.closed && !S.cdp.dialog) {
    try { return String(await S.cdp.eval('document.body ? document.body.innerText : ""')); } catch {}
  }
  return session.look({}, ctx);
}

async function wait(a, ctx) {
  const want = a.text ? String(a.text).toLowerCase() : null;
  const gone = a.gone ? String(a.gone).toLowerCase() : null;
  const secs = Math.min(30, Math.max(1, parseInt(a.seconds) || (want || gone ? 10 : 1)));
  if (!want && !gone) { await sleep(secs * 1000, ctx.signal); return 'Esperé ' + secs + ' s.\n\n' + await session.look({}, ctx); }
  const end = Date.now() + secs * 1000;
  let ok = false;
  while (Date.now() < end) {
    const t = (await visibleText(ctx)).toLowerCase();
    if (want ? t.includes(want) : !t.includes(gone)) { ok = true; break; }
    await sleep(700, ctx.signal);
  }
  const head = ok ? (want ? `Apareció "${a.text}".` : `Desapareció "${a.gone}".`) : `Tiempo agotado (${secs} s): ${want ? `"${a.text}" no apareció` : `"${a.gone}" sigue visible`}. Posible error: anótalo en el reporte.`;
  return head + '\n\n' + await session.look({}, ctx);
}

// Guarda el texto de los elementos usados (los números # cambian entre ejecuciones).
function stepMeta(name, a) {
  const items = (session.S.view && session.S.view.items) || [];
  const txt = id => { const it = items.find(i => i.id === Number(id)); return it ? it.text : null; };
  const m = { tool: name, args: { ...a } };
  if (a.item != null) m.text = txt(a.item);
  if (a.to_item != null) m.toText = txt(a.to_item);
  return m;
}

async function replay(a, ctx) {
  if (script.recording()) throw new Error('Detén la grabación (test_record stop) antes de reproducir.');
  const steps = script.load(ctx.root, a.name);
  const lines = [];
  let failed = 0, i = 0;
  const resolve = async st => {
    const args = { ...st.args };
    if (st.text || st.toText) {
      await session.look({}, ctx);
      const items = (session.S.view && session.S.view.items) || [];
      const find = t => items.find(x => x.text.toLowerCase() === String(t).toLowerCase());
      if (st.text) { const it = find(st.text); if (!it) throw new Error(`no encontré "${st.text}" en pantalla`); args.item = it.id; }
      if (st.toText) { const it = find(st.toText); if (!it) throw new Error(`no encontré "${st.toText}" en pantalla`); args.to_item = it.id; }
    }
    return args;
  };
  for (const st of steps) {
    i++;
    let args = st.args;
    try {
      args = await resolve(st);
      const out = await run(st.tool, args, ctx);
      const bad = st.tool === 'test_wait' && /^Tiempo agotado/.test(out);
      lines.push(`${bad ? '✗' : '✓'} ${i}. ${describe(st.tool, args)}${bad ? ' — ' + out.split('\n')[0] : ''}`);
      if (bad) { failed++; if (!a.continue) break; }
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      failed++;
      lines.push(`✗ ${i}. ${describe(st.tool, args)} — ${String(e.message).split('\n')[0]}`);
      if (!a.continue) break;
    }
  }
  const done = lines.length;
  let out = `Guion "${a.name}": ${failed ? failed + ' paso(s) fallaron' : 'todos los pasos pasaron'} (${done} de ${steps.length} ejecutados).\n` + lines.join('\n');
  if (failed) out += '\nRegistra el fallo en test_report con el número de captura.';
  try { out += '\n\nPantalla final:\n' + await session.look({}, ctx); } catch (e) { if (e.name === 'AbortError') throw e; }
  return out;
}

async function dispatch(name, a, ctx) {
  switch (name) {
    case 'test_open': return session.open(a, ctx);
    case 'test_look': return session.look(a, ctx);
    case 'test_click': return session.click(a, ctx);
    case 'test_hover': return session.hover(a, ctx);
    case 'test_drag': return session.drag(a, ctx);
    case 'test_fill': return session.fill(a, ctx);
    case 'test_select': return session.select(a, ctx);
    case 'test_upload': return session.upload(a, ctx);
    case 'test_dialog': return session.dialog(a, ctx);
    case 'test_type': return session.type(a, ctx);
    case 'test_key': return session.key(a, ctx);
    case 'test_scroll': return session.scroll(a, ctx);
    case 'test_wait': return wait(a, ctx);
    case 'test_diff': return session.diff(a, ctx);
    case 'test_resize': return session.resize(a, ctx);
    case 'test_perf': return session.perf(a, ctx);
    case 'test_a11y': return session.a11yCheck(a, ctx);
    default: throw new Error('Herramienta desconocida: ' + name);
  }
}

async function run(name, a = {}, ctx) {
  if (name === 'test_detect') return detect.describe(detect.detect(ctx.root));
  if (name === 'test_console') return session.consoleReport();
  if (name === 'test_report') return report.write(ctx.root, a, session.shots(), session.consoleText());
  if (name === 'test_close') return a.all ? session.closeAll(ctx) : session.close(false, ctx.signal);
  if (name === 'test_use') return session.useSession(a, ctx);
  if (name === 'test_restart') return session.restart(ctx);
  if (name === 'test_record') return script.control(a, ctx.root);
  if (name === 'test_replay') return replay(a, ctx);
  const meta = script.recording() && RECORD.has(name) ? stepMeta(name, a) : null;
  if (FRESHEN.has(name)) { const f = await session.freshen(ctx); if (f) return f; }
  const out = await dispatch(name, a, ctx);
  if (meta) script.add(meta);
  return out;
}

// Llamar cuando el agente cambia archivos del proyecto: la app abierta se cerrará y abrirá de nuevo sola.
const codeChanged = p => { if (!/^[.\\/]*\.agente([\\/]|$)/.test(String(p || ''))) session.markDirty(); };

module.exports = { DEFS, isTool, needsApproval, alwaysAsk, describe, run, codeChanged, shutdown: session.shutdown };
