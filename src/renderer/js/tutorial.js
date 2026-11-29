
(() => {
  const cfg = sec => () => { cfgSec = sec; go('config'); };
  const row = text => () => [...document.querySelectorAll('.cpane .setrow')].find(r => r.querySelector('strong')?.textContent.includes(text));
  const STEPS = [
    { icon: true, chap: 'Bienvenida', title: '¡Bienvenido a Rs-Agent-Ai!', text: 'Un agente de IA que conversa y trabaja sobre tus proyectos con el modelo que elijas. Este recorrido explica todo: chat, adjuntos, proyectos, skills, agentes, herramientas MCP y cada ajuste. Puedes saltarlo y repetirlo desde Configuración.' },

    { chap: 'Inicio', view: 'home', target: '#vHome .pgrid', title: 'Tus proveedores', text: 'Cada tarjeta es un proveedor (Claude, ChatGPT, Gemini, DeepSeek, NVIDIA, OpenRouter…). Verás "Conectado" si ya tiene clave; con "Chatear" empiezas, y con "Añadir clave" vas a Configuración. "Otro proveedor" acepta cualquier API compatible con URL base + clave.' },
    { chap: 'Inicio', view: 'home', target: '#vHome .two', title: 'Chat o proyecto', text: 'Dos formas de trabajar: un chat normal para conversar, o un proyecto, donde el agente puede leer y editar los archivos de una carpeta de tu equipo.' },

    { chap: 'Menú lateral', drawer: true, target: '#burger', title: 'El menú ☰', text: 'Abre tus sesiones, el tema y la Configuración. Se cierra solo al elegir algo.' },
    { chap: 'Menú lateral', drawer: true, target: '#newChat', title: 'Nuevo chat', text: 'Una conversación simple, sin acceso a archivos. Ideal para preguntas, ideas, textos o código suelto.' },
    { chap: 'Menú lateral', drawer: true, target: '#newWork', title: 'Nuevo proyecto', text: 'Elige una carpeta y el agente trabaja dentro de ella. Cada proyecto guarda sus chats por separado, y puedes tener todos los que quieras.' },
    { chap: 'Menú lateral', drawer: true, target: '#recents', title: 'Proyectos y chats recientes', text: 'Cada proyecto muestra sus chats debajo. Haz clic en el proyecto para ocultarlos o mostrarlos. Al pasar el mouse aparecen: fijar (sube al principio), eliminar (pide confirmación; no borra tus archivos) y + (nuevo chat en ese proyecto). Los chats sueltos van aparte.' },
    { chap: 'Menú lateral', drawer: true, target: '#themeSeg', title: 'Tema claro u oscuro', text: 'Cámbialo en cualquier momento. Se recuerda para la próxima vez.' },
    { chap: 'Menú lateral', drawer: true, target: '#navCfg', title: 'Configuración', text: 'Aquí están todos los ajustes. Los veremos uno por uno más adelante.' },

    { chap: 'Chat', view: 'chat', target: '#pill', title: 'Modelo activo', text: 'Muestra proveedor y modelo en uso, con su tiempo de respuesta si ya lo mediste. Haz clic para cambiarlos.' },
    { chap: 'Chat', view: 'chat', pop: true, target: '#pop', title: 'Proveedor, clave y modelo', text: 'Elige el proveedor y el modelo. La lista muestra solo los modelos que de verdad funcionan, del más rápido al más lento y con su tiempo. El botón ↻ la vuelve a verificar; la verificación se guarda 6 horas.' },
    { chap: 'Chat', view: 'chat', pop: true, target: '#speedBtn', title: 'Medir velocidad', text: 'Compara qué tan rápido responde cada modelo y deja marcado el más veloz, para que elijas con datos.' },
    { chap: 'Chat', view: 'chat', pop: true, target: '#effort', title: 'Esfuerzo de razonamiento', text: 'Auto, Bajo, Medio o Alto. Más esfuerzo piensa más antes de responder (más lento y con más tokens). Solo aplica a modelos que lo soportan.' },
    { chap: 'Chat', view: 'chat', target: '#input', title: 'Escribe tu mensaje', text: 'Enter envía y Shift+Enter hace un salto de línea. Escribe "/" para activar una skill. En proyectos, escribe "@" para mencionar un archivo de la carpeta y que el agente lo lea.' },
    { chap: 'Chat', view: 'chat', target: '#attach', title: 'Adjuntar archivos', text: 'Con el clip (o arrastrando y pegando con Ctrl+V) envías imágenes, PDF, Word, Excel, PowerPoint, texto, código o cualquier otro archivo. El modelo ve las imágenes y los PDF, lee el texto y los documentos, y el resto se guarda para que el agente lo abra.' },
    { chap: 'Chat', view: 'chat', target: '#input', type: 'Lista mis proyectos con #', title: 'Herramientas MCP con #', text: 'Escribe \"#\" y elige una herramienta de tus servidores MCP en el autocompletado: el agente la usará para tu petición y la verás resaltada en tu mensaje.' },
    { chap: 'Chat', view: 'chat', target: '#send', title: 'Enviar y detener', text: 'La flecha envía. Mientras el modelo responde, el botón cambia a detener para cortar la respuesta cuando quieras.' },
    { chap: 'Chat', view: 'chat', target: '#ctools', title: 'Consumo en vivo', text: 'La etiqueta con flechas muestra los tokens del turno y el total del chat (↑ enviados, ↓ recibidos). Si defines precios en "Uso y costos", también ves el costo estimado.' },
    { chap: 'Chat', view: 'chat', target: '#logs', title: 'Lo que hace el agente', text: 'Crear carpetas, escribir o leer archivos, ejecutar comandos y usar herramientas MCP se agrupan en un solo bloque \"Ejecutó N acciones\". Haz clic para ver cada paso y su salida. Las aprobaciones aparecen aparte para que decidas antes de ejecutar.' },
    { chap: 'Chat', view: 'chat', target: '#resPanel', title: 'Panel de resultados', text: 'Las herramientas MCP muestran su resultado en un panel a la derecha: visor 3D para archivos .glb, imágenes, enlaces y los detalles completos. Se abre solo al terminar la tarea y se cierra con la ×.' },

    { chap: 'Proyectos', view: 'work', target: '#tree', title: 'Árbol de archivos', text: 'Muestra la carpeta del proyecto. Abre y cierra carpetas con la flecha; un punto de color marca los archivos que el agente cambió. "Cambiar proyecto" abre otra carpeta.' },
    { chap: 'Proyectos', view: 'work', target: '#modeWrap', title: 'Modos del agente', text: 'Plan: solo lee y propone un plan, sin tocar nada. Builder: edita archivos y ejecuta comandos. Betatester: prueba el proyecto y reporta errores (te pide permiso antes de controlar la app).' },
    { chap: 'Proyectos', view: 'work', target: '#undo', title: 'Deshacer', text: 'Revierte el último cambio de archivos hecho por el agente. Puedes pulsarlo varias veces para ir hacia atrás.' },
    { chap: 'Proyectos', view: 'work', target: '#permBtn', title: 'Permisos', text: 'Reglas por proyecto, guardadas en .agente/permisos.json. Decides qué puede hacer el agente solo y qué debe preguntarte. Eliminar archivos y ejecutar comandos siempre piden permiso.' },

    { chap: 'Skills', view: 'skills', target: '#vSkills .sgrid', title: 'Skills', text: 'Instrucciones reutilizables. Cada tarjeta tiene un comando (por ejemplo /resumen): escríbelo en el chat para usarla. El interruptor la deja activa en todos tus chats; haz clic en la tarjeta para editarla.' },
    { chap: 'Skills', view: 'skills', target: '#vSkills .btn.primary', title: 'Crear una skill', text: 'Con "Nueva skill" defines nombre, comando y las instrucciones que quieres reutilizar.' },

    { chap: 'Agent', view: 'agent', target: '#vAgent .agentbtn', title: 'Archivos del agente', text: 'Empieza con general.md, que vale para todos los proveedores. Después cada proveedor tiene el suyo. Un punto marca los que tienen contenido.' },
    { chap: 'Agent', view: 'agent', target: '#agentText', title: 'Escribe tus instrucciones', text: 'Por ejemplo: responder siempre en español o explicar antes de borrar. Se guarda solo mientras escribes y se aplica a todos tus chats: primero general.md y luego el del proveedor activo. Si queda vacío, se desactiva.' },
    { chap: 'Agent', view: 'agent', target: '#vAgent .aacts', title: 'Guardar y abrir carpeta', text: 'Ves el estado de guardado, puedes guardar al instante y abrir la carpeta donde viven estos archivos .md.' },

    { chap: 'Configuración', cfg: 'gen', target: '.cmenu', title: 'Siete secciones', text: 'General, Proveedores, Uso y costos, Apariencia, Proyectos, MCP y Atajos. Vamos una por una.' },
    { chap: 'Configuración', cfg: 'gen', target: '.cback', title: 'Volver', text: 'Esta flecha te devuelve al chat, al proyecto o al inicio, según desde dónde abriste Configuración.' },
    { chap: 'Configuración · General', cfg: 'gen', target: row('Aprobar ediciones'), title: 'Aprobar ediciones solas', text: 'El agente crea y edita archivos sin pedir permiso cada vez. Eliminar y ejecutar comandos siguen preguntando siempre.' },
    { chap: 'Configuración · General', cfg: 'gen', target: row('Sonidos'), title: 'Sonidos', text: 'Pequeños avisos sonoros al aprobar, ejecutar, terminar o fallar.' },
    { chap: 'Configuración · General', cfg: 'gen', target: row('Notificaciones del sistema'), title: 'Notificaciones', text: 'Te avisa cuando termina, cuando falta tu permiso o cuando se detiene por un error. Puedes limitarlo a cuando la ventana no está activa, elegir el estilo (propio, de Windows o ambos) y probarlo.' },
    { chap: 'Configuración · General', cfg: 'gen', target: row('Esfuerzo de razonamiento'), title: 'Esfuerzo por defecto', text: 'El mismo control del selector de modelo, para dejarlo fijo. Solo aplica a modelos que lo soportan.' },
    { chap: 'Configuración · General', cfg: 'gen', target: row('Idioma'), title: 'Idioma', text: 'Cambia el idioma de la interfaz: automático (según tu sistema), español o inglés. Los mensajes con datos variables pueden seguir en español.' },
    { chap: 'Configuración · General', cfg: 'gen', target: row('Registro de errores'), title: 'Registro de errores', text: 'Si algo falla, la app guarda el detalle en un archivo de registro. Este botón abre su carpeta; adjúntalo al reportar un problema.' },
    { chap: 'Configuración · Proveedores', cfg: 'prov', target: '.cpane', title: 'Claves de API', text: 'Pega tu clave en cada proveedor. Se guardan cifradas en este equipo y puedes guardar varias por proveedor. "Probar" comprueba que funcione. En "Custom" usas cualquier servicio compatible con su URL base.' },
    { chap: 'Configuración · Uso y costos', cfg: 'use', target: '.cpane', title: 'Precios por modelo', text: 'Escribe cuánto cuesta cada modelo (USD por millón de tokens, entrada y salida) y la app estima el costo de tus chats. Usa proveedor:* para aplicar el mismo precio a todos los modelos de un proveedor.' },
    { chap: 'Configuración · Apariencia', cfg: 'look', target: '.stygrid', title: 'Estilo de la app', text: 'Elige entre Ámbar (el original), OpenCode, Grafito y Nord. Cada uno cambia colores, tipografía y bordes, y todos funcionan en claro y oscuro.' },
    { chap: 'Configuración · Apariencia', cfg: 'look', target: row('Tema'), title: 'Tema', text: 'Claro u oscuro, igual que en el menú lateral.' },
    { chap: 'Configuración · Apariencia', cfg: 'look', target: row('Fondo'), title: 'Fondo personalizado', text: 'Pon una imagen de tu equipo o de internet detrás de la interfaz. Ajusta cómo se acomoda, su opacidad, el desenfoque y el velo para que el texto siga legible, y restablece los valores cuando quieras.' },
    { chap: 'Configuración · Proyectos', cfg: 'fold', target: '.cpane', title: 'Permisos y cambios', text: 'Edita las reglas de permisos del proyecto abierto y deshaz el último cambio de archivos desde aquí también.' },
    { chap: 'Configuración · MCP', cfg: 'mcp', target: '.cpane', title: 'Servidores MCP', text: 'Conecta herramientas externas. "Añadir ejemplo" prueba una al instante; un servidor local se lanza con un comando y uno remoto con una URL (con "Iniciar sesión" si pide cuenta). Cada llamada pide tu permiso, salvo que actives "Sin preguntar" en ese servidor.' },
    { chap: 'Configuración · Atajos', cfg: 'keys', target: '.cpane .list', title: 'Atajos de teclado', text: 'Enter envía, Shift+Enter salta de línea, /comando activa una skill, @archivo menciona un archivo y #herramienta una herramienta MCP. En este tutorial: Enter o → avanza, ← vuelve y Esc sale.' },

    { icon: true, confetti: true, chap: 'Final', title: '¡Todo listo!', text: 'Ya conoces toda la app. Conecta un proveedor, abre un proyecto y escribe tu primer mensaje. Puedes repetir este recorrido en Configuración → General → Ver tutorial.' }
  ];

  
  const EXTRA = {
    'Tus proveedores': { ex: 'Con "Otro proveedor" puedes usar, por ejemplo, https://api.groq.com/openai/v1 + tu clave, o un servidor propio.' },
    'Chat o proyecto': { ex: ['Chat: «Explícame qué es una API REST».', 'Proyecto: «Agrega un botón de modo oscuro a mi página».'] },
    'Proyectos y chats recientes': { ex: 'Proyecto «mi-tienda» → chats «Carrito», «Pagos» y «Bug del login», cada uno con su propia conversación.' },
    'Esfuerzo de razonamiento': { ex: ['Bajo: «Corrige este error de ortografía».', 'Alto: «Diseña la arquitectura de un sistema de pagos».'] },
    'Adjuntar archivos': { ex: ['Imagen: «¿Qué ves en esta captura de pantalla?»', 'Excel: «Resume las ventas por mes y dime cuál fue el mejor».'] },
    'Herramientas MCP con #': { ex: '«Muéstrame mis proyectos con #list_projects» (el nombre exacto depende de tu servidor).' },
    'Lo que hace el agente': { ex: 'Ejecutó 6 acciones · última: server.js → clic → ves cada carpeta creada, archivo escrito y comando.' },
    'Servidores MCP': { ex: ['Prueba rápida: pulsa «Añadir ejemplo (memoria)».', 'Remoto sin cuenta: https://mcp.deepwiki.com/mcp'] },
    'Estilo de la app': { ex: 'OpenCode: letra monoespaciada y barras de acento, cómodo para trabajar de noche.' },
    'Escribe tu mensaje': { type: 'Resume este texto en 3 puntos clave', ex: ['Skill: /resumen pega aquí el texto', 'Archivo (en proyectos): «Revisa @src/app.js y busca errores»'] },
    'Modos del agente': { ex: ['Plan: «¿Cómo migro utils.js a TypeScript?» → te da el plan, no toca nada.', 'Builder: «Migra utils.js a TypeScript» → lo hace.', 'Betatester: «Prueba el login y dime qué falla».'] },
    'Deshacer': { ex: 'El agente borró un helper que sí hacía falta → pulsa Deshacer y el archivo vuelve a estar como antes.' },
    'Permisos': { ex: 'No tocar .env, preguntar antes de editar package.json y trabajar libre dentro de src/.' },
    'Skills': { ex: ['/resumen → «Resume el texto en 3 puntos y una conclusión».', '/revisar → «Revisa el código buscando errores y mejoras».'] },
    'Escribe tus instrucciones': { ex: 'Responde siempre en español, explica los cambios antes de aplicarlos y usa nombres de variables en inglés.' },
    'Aprobar ediciones solas': { ex: 'Activado: «Crea un README.md» se hace sin preguntar. «Borra la carpeta tmp» sigue pidiendo tu permiso.' },
    'Idioma': { ex: 'Elige English y toda la pantalla cambia al instante, sin reiniciar.' },
    'Registro de errores': { ex: 'Un error inesperado aparece en pantalla → abres la carpeta y envías app.log para que lo revisen.' },
    'Notificaciones': { ex: 'Lanzas una tarea larga, cambias a otra ventana y recibes el aviso en cuanto termina o necesita tu permiso.' },
    'Precios por modelo': { ex: 'Si un modelo cuesta 3 USD por millón de tokens de entrada y 15 de salida, escríbelos y verás cuánto cuesta cada chat.' },
    'Fondo personalizado': { ex: 'Una foto de tu ciudad con opacidad 40 %, desenfoque 8 y velo 30 % se ve bonita y deja el texto legible.' },
    '¡Todo listo!': { ex: ['Prueba: «Explícame cómo funciona esta app».', 'O abre una carpeta y pide: «Dame un resumen de este proyecto».'] }
  };
  STEPS.forEach(st => Object.assign(st, EXTRA[st.title] || {}));
  let i = 0, typer = null, demoText = '', root = null, hole = null, card = null, onKey = null, onResize = null;

  const q = s => document.querySelector(s);
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const targetEl = st => (typeof st.target === 'function' ? st.target() : st.target ? q(st.target) : null);


  function clearDemo() {
    clearInterval(typer);
    typer = null;
    const inp = $('input');
    if (demoText && inp && inp.value === demoText.slice(0, inp.value.length)) { inp.value = ''; inp.dispatchEvent(new Event('input')); }
    demoText = '';
  }
  function demoType(text) {
    const inp = $('input');
    if (!inp || inp.value) return;
    demoText = text;
    let n = 0;
    typer = setInterval(() => {
      n++;
      inp.value = text.slice(0, n);
      inp.dispatchEvent(new Event('input'));
      if (n >= text.length) { clearInterval(typer); typer = null; }
    }, 38);
  }

  function prep(st) {
    clearDemo();
    try { if (!st.pop) $('pop').hidden = true; } catch {}
    try { setDrawer(!!st.drawer); } catch {}
    if (st.cfg) cfg(st.cfg)();
    else if (st.view) go(st.view);
    if (st.pop) { try { if ($('pop').hidden) $('pill').click(); } catch {} }
    if (st.type) setTimeout(() => { if (root && STEPS[i] === st) demoType(st.type); }, 700);
  }

  function place() {
    const st = STEPS[i], el = targetEl(st);
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    const r = el && el.getBoundingClientRect();
    if (!r || !r.width || !r.height) {
      hole.style.cssText = 'left:50%;top:50%;width:0;height:0';
      card.style.cssText = 'left:50%;top:50%;transform:translate(-50%,-50%);width:' + Math.min(400, innerWidth - 24) + 'px';
      return;
    }
    const pad = 8;
    hole.style.cssText = `left:${r.left - pad}px;top:${r.top - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px`;
    const cw = Math.min(380, innerWidth - 24), ch = card.offsetHeight || 220;
    let left, top;
    if (r.height > innerHeight * .5 || r.width > innerWidth * .6) { left = innerWidth - cw - 24; top = innerHeight - ch - 24; }
    else if (r.right + cw + 24 < innerWidth) { left = r.right + 20; top = r.top; }
    else if (r.left - cw - 24 > 0) { left = r.left - cw - 20; top = r.top; }
    else { left = r.left; top = r.top - ch - 20 < 12 ? r.bottom + 20 : r.top - ch - 20; }
    left = Math.max(12, Math.min(left, innerWidth - cw - 12));
    top = Math.max(12, Math.min(top, innerHeight - ch - 12));
    card.style.cssText = `left:${left}px;top:${top}px;width:${cw}px`;
  }

  function confetti() {
    if (reduce()) return;
    const colors = ['#F2B35E', '#4C63F0', '#8EA2FF', '#FFFFFF', '#2F3DD6'];
    for (let n = 0; n < 46; n++) {
      const c = h('span', 'tutconf');
      c.style.cssText = `left:${50 + (Math.random() - .5) * 20}%;background:${colors[n % colors.length]};--dx:${(Math.random() - .5) * 90}vw;--dy:${40 + Math.random() * 45}vh;--rot:${Math.random() * 720}deg;animation-delay:${Math.random() * .25}s`;
      root.append(c);
      setTimeout(() => c.remove(), 2400);
    }
  }

  function render() {
    const st = STEPS[i], last = i === STEPS.length - 1;
    prep(st);
    card.replaceChildren();
    card.classList.remove('in');
    if (st.icon) { const l = h('img', 'tutlogo'); l.src = 'assets/logo.png'; l.alt = ''; card.append(l); }
    const back = h('button', 'btn', 'Atrás'), next = h('button', 'btn primary', last ? '¡Empezar!' : i === 0 ? 'Comenzar' : 'Siguiente'), skip = h('button', 'tutskip', 'Saltar');
    back.hidden = i === 0;
    skip.hidden = last;
    back.onclick = () => go2(-1);
    next.onclick = () => go2(1);
    skip.onclick = () => finish();
    const bar = h('div', 'tutbar'), fill = h('span');
    fill.style.width = Math.round((i / (STEPS.length - 1)) * 100) + '%';
    bar.append(fill);
    const rw = h('div', 'tutrow');
    rw.append(skip, h('span', 'grow'), back, next);
    const exs = st.ex ? [].concat(st.ex) : [];
    const exBox = h('div', 'tutex');
    if (exs.length) { exBox.append(h('div', 'tutexl', 'Ejemplo')); exs.forEach(t => exBox.append(h('div', 'tutexi', t))); }
    card.append(h('div', 'tutcount', st.chap + ' · ' + (i + 1) + '/' + STEPS.length), h('h2', '', st.title), h('p', '', st.text));
    if (exs.length) card.append(exBox);
    card.append(bar, rw);
    setTimeout(() => { place(); card.classList.add('in'); next.focus({ preventScroll: true }); }, 280);
    if (st.confetti) confetti();
  }

  function go2(d) {
    const n = i + d;
    if (n < 0) return;
    if (n >= STEPS.length) return finish();
    i = n;
    sfx(d > 0 ? (i === STEPS.length - 1 ? 'tutDone' : 'tutNext') : 'tutBack');
    render();
  }

  function finish() {
    clearDemo();
    store.set('tutorialDone', true);
    try { $('pop').hidden = true; setDrawer(false); } catch {}
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    root.classList.add('out');
    setTimeout(() => { root.remove(); root = null; }, 260);
    go('home');
  }

  window.startTutorial = () => {
    if (root) return;
    i = 0;
    root = h('div', 'tut');
    root.id = 'tut';
    hole = h('div', 'tuthole');
    card = h('div', 'tutcard');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', 'Tutorial');
    root.append(hole, card);
    document.body.append(root);
    onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(); }
      else if (e.key === 'Enter' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); go2(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); go2(-1); }
    };
    onResize = () => place();
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    sfx('tutStart');
    render();
  };
})();
