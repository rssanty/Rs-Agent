// Ajustes: estructura, uso, general y proveedores.
function renderConfig() {
  const v = $('vConfig');
  const menu = h('div', 'cmenu'), pane = h('div', 'cpane');
  [['gen', 'General'], ['prov', 'Proveedores'], ['use', 'Uso y costos'], ['look', 'Apariencia'], ['fold', 'Proyectos'], ['mcp', 'MCP'], ['keys', 'Atajos']].forEach(([id, label]) => {
    const b = h('button', 'cm' + (cfgSec === id ? ' on' : ''), label);
    b.onclick = () => { cfgSec = id; renderConfig(); };
    menu.append(b);
  });
  ({ gen: cfgGeneral, prov: cfgProviders, use: cfgUsage, look: cfgLook, fold: cfgFolders, mcp: cfgMcp, keys: cfgKeys })[cfgSec](pane);
  const back = h('button', 'cback');
  const label = { chat: 'Volver al chat', work: 'Volver al proyecto', skills: 'Volver a Skills', agent: 'Volver a Agent' }[backView] || 'Volver al inicio';
  back.append(icon('back', 18), h('span', '', label));
  back.setAttribute('aria-label', 'Volver');
  back.onclick = () => go(VIEWS[backView] && backView !== 'config' ? backView : 'home');
  pane.prepend(back);
  v.replaceChildren(menu, pane);
}

function switchEl(on, label, fn) {
  const sw = h('button', 'switch' + (on ? ' on' : ''));
  sw.setAttribute('role', 'switch');
  sw.setAttribute('aria-checked', String(on));
  sw.setAttribute('aria-label', label);
  sw.append(h('span', 'knob'));
  sw.onclick = () => { fn(!on); renderConfig(); };
  return sw;
}
function setRow(title, desc, control) {
  const r = h('div', 'card setrow'), d = h('div');
  d.append(h('strong', '', title), h('p', '', desc));
  r.append(d, control);
  return r;
}

function numRow(title, desc, key, def, min, max, step) {
  const inp = h('input');
  inp.type = 'number';
  inp.min = min;
  inp.max = max;
  inp.step = step;
  inp.value = store.get(key, def);
  inp.style.width = '130px';
  inp.onchange = () => {
    const n = Math.min(max, Math.max(min, parseInt(inp.value)));
    const v = Number.isNaN(n) ? def : n;
    inp.value = v;
    store.set(key, v);
  };
  return setRow(title, desc, inp);
}

async function cfgUsage(p) {
  p.append(h('h1', '', 'Uso y costos'), h('p', 'sub', 'Define el precio de cada modelo (USD por millón de tokens) para estimar el costo de tus chats. Sin precio, solo se muestran los tokens.'));
  const rows = Object.entries(await api.getPrices()).map(([key, v]) => ({ key, in: v.in, out: v.out }));
  const box = h('div'), status = h('span', 'astat');
  const ex = h('div', 'card setrow exrow');
  ex.append(h('strong', '', 'Ejemplo (solo ilustrativo, no se guarda)'), h('code', 'scmd', 'openai:modelo-ejemplo    entrada 1.00    salida 4.00'), h('p', '', 'Usa proveedor:* para aplicar el mismo precio a todos los modelos de un proveedor.'));
  const draw = () => {
    box.replaceChildren();
    if (rows.length) {
      const hd = h('div', 'prr hd');
      ['Proveedor:modelo', 'Entrada $/M', 'Salida $/M', ''].forEach(t => hd.append(h('span', '', t)));
      box.append(hd);
    }
    rows.forEach((r, i) => {
      const line = h('div', 'prr'), k = h('input');
      k.value = r.key;
      k.placeholder = 'proveedor:modelo';
      k.oninput = () => { r.key = k.value.trim(); };
      const num = field => { const n = h('input'); n.type = 'number'; n.min = 0; n.step = 'any'; n.value = r[field]; n.oninput = () => { r[field] = n.value; }; return n; };
      const del = h('button', 'btn ghost', 'Quitar');
      del.onclick = () => { rows.splice(i, 1); draw(); };
      line.append(k, num('in'), num('out'), del);
      box.append(line);
    });
  };
  draw();
  const add = h('button', 'btn', 'Añadir fila');
  add.onclick = () => { rows.push({ key: '', in: '', out: '' }); draw(); };
  const cur = h('button', 'btn', 'Usar modelo actual');
  cur.onclick = () => { rows.push({ key: $('provider').value + ':' + $('model').value.trim(), in: '', out: '' }); draw(); };
  const save = h('button', 'btn primary', 'Guardar');
  save.onclick = async () => {
    const obj = {};
    for (const r of rows) { if (!r.key && r.in === '' && r.out === '') continue; obj[r.key] = { in: Number(r.in), out: Number(r.out) }; }
    const res = await api.setPrices(obj);
    status.className = 'astat' + (res.error ? ' bad' : '');
    status.textContent = res.error || 'Guardado ✓';
  };
  const bar = h('div', 'aacts');
  bar.style.marginTop = '12px';
  bar.append(add, cur, save, status);
  p.append(ex, box, bar);
}

const pushNotify = () => api.notifySet({ on: store.get('notify', true), onlyBg: store.get('notifyBg', true), style: store.get('notifyStyle', 'own'), theme: document.documentElement.dataset.theme });
if (api.onSound) api.onSound(k => sfx(k));
function cfgGeneral(p) {
  p.append(h('h1', '', 'General'), h('p', 'sub', 'Comportamiento del agente.'));
  const lg = h('select');
  [['auto', 'Automático'], ['es', 'Español'], ['en', 'English']].forEach(([v, t]) => lg.add(new Option(t, v)));
  lg.value = store.get('lang', 'auto');
  lg.style.width = '220px';
  lg.setAttribute('aria-label', 'Idioma');
  lg.onchange = () => { store.set('lang', lg.value); I18N.apply(); };
  p.append(setRow('Idioma', 'Idioma de la interfaz. Los mensajes con datos variables pueden seguir en español.', lg));
  p.append(setRow('Aprobar ediciones solas', 'Crear y editar archivos sin pedir permiso. Eliminar y ejecutar comandos siempre preguntan.', switchEl(store.get('autoEdits', false), 'Aprobar ediciones solas', v => store.set('autoEdits', v))));
  p.append(setRow('Sonidos', 'Avisos sonoros al aprobar, ejecutar, terminar o fallar.', switchEl(store.get('sound', true), 'Sonidos', v => { store.set('sound', v); if (v) sfx('ok'); })));
  p.append(setRow('Notificaciones del sistema', 'Avisa cuando termina, falta tu permiso o se detiene por un error.', switchEl(store.get('notify', true), 'Notificaciones', v => { store.set('notify', v); pushNotify(); })));
  p.append(setRow('Solo si la ventana no está activa', 'No avisa mientras estás mirando la app.', switchEl(store.get('notifyBg', true), 'Solo en segundo plano', v => { store.set('notifyBg', v); pushNotify(); })));
  const ns = h('select');
  [['own', 'Aviso propio (recomendado)'], ['system', 'Windows'], ['both', 'Ambos']].forEach(([v, t]) => ns.add(new Option(t, v)));
  ns.value = store.get('notifyStyle', 'own');
  ns.style.width = '220px';
  ns.setAttribute('aria-label', 'Estilo de aviso');
  ns.onchange = () => { store.set('notifyStyle', ns.value); pushNotify(); };
  p.append(setRow('Estilo del aviso', 'El propio siempre se ve y suena; el de Windows depende de su configuración.', ns));
  const nt = h('button', 'btn', 'Probar aviso');
  nt.onclick = async () => { if (!(await api.notifyTest())) nt.textContent = 'No disponible en este sistema'; };
  p.append(setRow('Probar notificación', 'Muestra un aviso de ejemplo ahora mismo.', nt));
  const lb = h('button', 'btn', 'Abrir registro');
  lb.onclick = async () => { const e = await api.openLogs(); lb.textContent = e ? 'No se pudo abrir' : 'Abierto ✓'; setTimeout(() => { lb.textContent = 'Abrir registro'; }, 2500); };
  p.append(setRow('Registro de errores', 'Abre la carpeta con el registro de errores de la app. Adjúntalo al reportar un problema.', lb));
  const tb = h('button', 'btn', 'Ver tutorial');
  tb.onclick = () => window.startTutorial && window.startTutorial();
  p.append(setRow('Tutorial', 'Repite el recorrido de bienvenida.', tb));
  const sel = h('select');
  [['auto', 'Auto'], ['low', 'Bajo'], ['medium', 'Medio'], ['high', 'Alto']].forEach(([v, t]) => sel.add(new Option(t, v)));
  sel.value = $('effort').value;
  sel.style.width = '140px';
  sel.onchange = () => { $('effort').value = sel.value; store.set('effort', sel.value); };
  p.append(setRow('Esfuerzo de razonamiento', 'Solo aplica a modelos que lo soportan.', sel));
  p.append(numRow('Límite de pasos por turno', 'Máximo de llamadas al modelo antes de detenerse. El agente avisa al alcanzarlo.', 'maxSteps', 25, 1, 100, 1), numRow('Compactar chat desde (tokens)', 'Cuando el historial estimado supera este valor, se resume lo antiguo y se conservan los últimos turnos. 0 lo desactiva.', 'compactAt', 60000, 0, 1000000, 1000));
}

function provRow(id) {
  const pr = providers[id], r = h('div', 'card prow'), name = h('div', 'pname'), mid = h('div', 'pmid');
  name.append(dotEl(id), h('span', '', PROV_NAME[id]));
  if (pr.keys.names.length) {
    const sel = h('select');
    pr.keys.names.forEach(n => sel.add(new Option('🔑 ' + n, n)));
    sel.value = pr.keys.active;
    sel.style.width = '130px';
    sel.onchange = async () => { await api.useKey(id, sel.value); await refreshProviders(); };
    mid.append(sel);
  }
  if (id === 'custom') {
    const u = h('input');
    u.placeholder = 'URL base .../chat/completions';
    u.value = store.get('customUrl', '');
    u.onchange = () => { store.set('customUrl', u.value.trim()); $('customUrl').value = u.value.trim(); };
    mid.append(u);
  }
  const inp = h('input');
  inp.type = 'password';
  inp.placeholder = 'Pega tu API key';
  inp.autocomplete = 'off';
  const save = h('button', 'btn', 'Guardar');
  save.onclick = async () => {
    const k = inp.value.trim();
    if (!k) return;
    await api.setKey(id, pr.keys.names.length ? 'key ' + (pr.keys.names.length + 1) : 'principal', k);
    await refreshProviders();
  };
  inp.onkeydown = e => { if (e.key === 'Enter') save.click(); };
  mid.append(inp, save);
  const st = h('div', 'pst' + (pr.hasKey ? ' ok' : ''));
  st.append(h('span', 'sd' + (pr.hasKey ? ' on' : '')), h('span', '', pr.hasKey ? 'Conectado' : 'Sin clave'));
  const test = h('button', 'btn', 'Probar');
  test.onclick = async () => {
    st.className = 'pst';
    st.replaceChildren(h('span', '', 'Probando…'));
    const res = await api.models(id, store.get('customUrl', ''));
    st.className = 'pst ' + (res.error ? 'bad' : 'ok');
    st.replaceChildren(h('span', '', res.error ? String(res.error).slice(0, 60) : 'Conectado · ' + res.models.length + ' modelos'));
  };
  const del = h('button', 'btn ghost', 'Quitar');
  del.hidden = !pr.hasKey;
  del.onclick = async () => { await api.delKey(id, pr.keys.active); await refreshProviders(); };
  const act = h('div', 'pact');
  act.append(test, del);
  r.append(name, st, act, mid);
  return r;
}
function cfgProviders(p) {
  p.append(h('h1', '', 'Proveedores'), h('p', 'sub', 'Las claves se guardan cifradas en este equipo. Puedes guardar varias por proveedor.'));
  for (const id of Object.keys(providers)) p.append(provRow(id));
}
