// Tarjetas de acciones del agente: archivos, comandos, web y betatester, agrupadas.
const EXT_COLOR = { ts: '#2B6CB0', tsx: '#2B6CB0', js: '#D9A441', jsx: '#D9A441', mjs: '#D9A441', css: '#7040C0', html: '#C2410C', json: '#4D7C0F', md: '#5C5C58', py: '#2B6CB0' };
function badge(path) {
  const name = String(path || '').split('/').pop();
  if (!/\.[^.]+$/.test(name)) { const f = h('span', 'fold'); f.append(icon('folder', 18)); return f; }
  const ext = name.split('.').pop().toLowerCase();
  const b = h('span', 'badge', ext === 'html' ? '<>' : ext === 'json' ? '{ }' : ext.slice(0, 3).toUpperCase());
  b.style.background = EXT_COLOR[ext] || '#5C5C58';
  return b;
}

function decide(ev, yesLabel, done) {
  const box = h('span', 'dec');
  const mk = (label, cls, v, scope, tip) => {
    const b = h('button', 'btn ' + cls, label);
    if (tip) b.title = tip;
    b.onclick = e => { e.stopPropagation(); api.approve(ev.id, v, scope); box.remove(); done(v); };
    return b;
  };
  box.append(mk('Rechazar', '', false, null));
  if (ev.canRemember) {
    if (!ev.sessionOnly) box.append(mk('Siempre', 'ghost', true, 'always', 'Permitir siempre este comando (se guarda en permisos.json)'));
    box.append(mk('Sesión', 'ghost', true, 'session', ev.sessionOnly ? 'Permitir las acciones del Betatester durante 10 minutos' : 'Permitir este comando hasta cerrar la app'));
  }
  box.append(mk(yesLabel, 'primary', true, null));
  return box;
}

function fillDiff(body, lines) {
  const cls = { '+': 'dadd', '-': 'ddel', ' ': 'dctx', '!': 'dwarn', '.': 'dgap' };
  for (const l of lines) body.append(h('div', 'dl ' + cls[l.t], (l.t === '+' || l.t === '-' || l.t === ' ' ? l.t + ' ' : '') + l.s));
}

const FILE_TOOLS = { write_file: 'Aplicar', edit_file: 'Aplicar', make_dir: 'Crear', delete_path: 'Eliminar' };
const VERBS = {
  write_file: n => (n ? ['Creando…', 'Creado'] : ['Escribiendo…', 'Escrito']),
  edit_file: () => ['Editando…', 'Editado'],
  make_dir: () => ['Creando carpeta…', 'Carpeta creada'],
  delete_path: () => ['Eliminando…', 'Eliminado'],
  read_file: () => ['Leyendo…', 'Leyó'],
  list_dir: () => ['Listando…', 'Listó'],
  search_text: () => ['Buscando…', 'Buscó'],
  find_files: () => ['Buscando archivos…', 'Buscó archivos'],
  run_command: () => ['Ejecutando…', 'Ejecutado']
};
function working(label) {
  const w = h('span', 'working');
  w.append(h('span', 'spin'), h('span', 'shimmer', label));
  return w;
}

function fileAct(ev) {
  const a = ev.args || {};
  const [ing, done] = VERBS[ev.name](ev.isNew);
  let box = null, st = null, item = null;
  const ensureItem = () => { if (!item) item = cmdGroup().add(a.path || ev.name, '', { lead: badge(a.path), run: ing }); };
  if (ev.ask) {
    box = h('div', 'card act');
    const head = h('div', 'chead'), body = h('div', 'diff');
    st = h('span', 'cstat', 'Esperando aprobación');
    head.append(badge(a.path), h('span', 'cpath', a.path || ev.name), h('span', 'grow'), st);
    if (Array.isArray(ev.preview)) fillDiff(body, ev.preview);
    body.hidden = !body.childNodes.length;
    head.append(decide(ev, FILE_TOOLS[ev.name], v => { if (v) { box.remove(); ensureItem(); } else { st.className = 'cstat denied'; st.textContent = 'Rechazado'; } }));
    head.onclick = () => { if (body.childNodes.length) body.hidden = !body.hidden; };
    box.append(head, body);
    L().append(box);
    scroll();
  } else ensureItem();
  return {
    finish(status, text) {
      if (status === 'denied') { if (st) { st.className = 'cstat denied'; st.textContent = 'Rechazado'; } return; }
      ensureItem();
      item.done(status === 'error' ? 'bad' : 'ok', status === 'error' ? 'Error' : done, status === 'error' ? String(text || '') : '');
    }
  };
}

function cmdGroup(noun = 'acciones') {
  const last = L().lastElementChild;
  if (last && last._grp && last._grp.noun === noun) return last._grp;
  const el = h('div', 'cgroup'), head = h('button', 'cghead'), list = h('div', 'cglist');
  const gdot = h('span', 'cdot'), gtxt = h('span', 'cgtxt'), gst = h('span', 'cstt');
  head.append(gdot, gtxt, h('span', 'grow'), gst, icon('chevron', 14));
  head.hidden = true;
  el.append(head, list);
  const items = [];
  let open = false;
  const sync = () => {
    head.hidden = items.length < 2;
    list.hidden = items.length >= 2 && !open;
    el.classList.toggle('open', open);
    if (items.length < 2) return;
    const run = items.some(i => i.state === 'run'), bad = items.some(i => i.state === 'bad');
    gdot.className = 'cdot ' + (run ? 'run' : bad ? 'bad' : 'ok');
    gtxt.textContent = 'Ejecutó ' + items.length + ' ' + noun + ' · ' + items[items.length - 1].cmd;
    gst.textContent = run ? 'Ejecutando…' : bad ? 'Con errores' : 'Listo';
  };
  head.onclick = () => { open = !open; sync(); };
  const grp = {
    el,
    noun,
    add(cmd, cwd, opts = {}) {
      const row = h('div', 'crun'), line = h('button', 'crl'), dot = h('span', 'cdot run'), st = h('span', 'cstt', opts.run || 'Ejecutando…'), body = h('pre', 'clog');
      body.hidden = true;
      line.title = cwd ? 'cwd: ' + cwd : '';
      line.append(dot, ...(opts.lead ? [opts.lead] : []), h('code', 'ccmd', cmd), h('span', 'grow'), st, icon('chevron', 14));
      line.onclick = () => { body.hidden = !body.hidden; row.classList.toggle('open', !body.hidden); };
      row.append(line, body);
      list.append(row);
      const it = { cmd, state: 'run' };
      items.push(it);
      sync();
      scroll();
      return {
        done(state, label, text) {
          it.state = state;
          dot.className = 'cdot ' + state;
          st.textContent = label;
          if (text) body.textContent = text;
          sync();
          scroll();
        }
      };
    }
  };
  el._grp = grp;
  L().append(el);
  return grp;
}

function cmdAct(ev) {
  const a = ev.args || {};
  let row = null, rstat = null, item = null;
  const ensureItem = () => { if (!item) item = cmdGroup().add('$ ' + (a.command || ''), a.cwd); };
  if (ev.ask) {
    row = h('div', 'card crow act');
    const top = h('div', 'ctop'), info = h('div', 'cinfo');
    rstat = h('span', 'cstat', 'Esperando aprobación');
    info.append(h('span', 'dim', 'Ejecutar comando'), h('code', 'cmd', a.command || ''));
    top.append(info, h('span', 'grow'), rstat, decide(ev, 'Ejecutar', v => { if (v) { row.remove(); ensureItem(); } else { rstat.className = 'cstat error'; rstat.textContent = 'Rechazado'; } }));
    row.append(top, h('div', 'csub', (a.cwd ? 'cwd: ' + a.cwd + ' · ' : '') + 'Los comandos no se pueden deshacer. Al aprobar, los comandos relacionados de este turno no volverán a preguntar.'));
    L().append(row);
    scroll();
  } else ensureItem();
  return {
    finish(status, text) {
      if (status === 'denied') { if (rstat) { rstat.className = 'cstat error'; rstat.textContent = 'Rechazado'; } return; }
      ensureItem();
      const m = /^exit=(\S+)\n?/.exec(text || '');
      const code = m ? m[1] : null;
      const out = (m ? text.slice(m[0].length) : text || '').trimEnd();
      const good = status === 'ok' && code === '0';
      item.done(good ? 'ok' : 'bad', !m ? 'Error' : good ? 'Listo' : 'Código ' + code, out || (good ? '(sin salida)' : ''));
    }
  };
}

function webAct(ev) {
  const url = (ev.args || {}).url || '';
  let label = url;
  try { const u = new URL(url); label = u.host + (u.pathname === '/' ? '' : u.pathname); } catch {}
  let row = null, rstat = null, item = null;
  const ensureItem = () => { if (!item) item = cmdGroup().add('web · ' + label, url); };
  if (ev.ask) {
    row = h('div', 'card crow act');
    const top = h('div', 'ctop'), info = h('div', 'cinfo');
    rstat = h('span', 'cstat', 'Esperando aprobación');
    info.append(h('span', 'dim', 'Abrir página'), h('code', 'cmd', url));
    top.append(info, h('span', 'grow'), rstat, decide(ev, 'Abrir', v => { if (v) { row.remove(); ensureItem(); } else { rstat.className = 'cstat error'; rstat.textContent = 'Rechazado'; } }));
    row.append(top, h('div', 'csub', 'El texto de la página se enviará al modelo.'));
    L().append(row);
    scroll();
  } else ensureItem();
  return {
    finish(status, text) {
      if (status === 'denied') { if (rstat) { rstat.className = 'cstat error'; rstat.textContent = 'Rechazado'; } return; }
      ensureItem();
      item.done(status === 'ok' ? 'ok' : 'bad', status === 'ok' ? 'Página leída' : 'Error', String(text || '').replace(/^Error: /, ''));
    }
  };
}

function miniAct(ev) {
  const mcpP = String(ev.name).startsWith('mcp__') ? String(ev.name).split('__') : null;
  const mcpName = mcpP ? mcpP[1] + ' › ' + mcpP.slice(2).join('__') : '';
  const [ing, done] = (VERBS[ev.name] || (() => (mcpP ? [mcpName + '…', mcpName] : [ev.name + '…', ev.name])))();
  const a0 = ev.args || {};
  const tgt = mcpP ? (Object.keys(a0).length ? JSON.stringify(a0).slice(0, 120) : '') : a0.query ? '"' + a0.query + '"' + (a0.path ? ' en ' + a0.path : '') : a0.pattern || (a0.desde ? a0.path + ' (' + a0.desde + '-' + (a0.hasta || '') + ')' : a0.path) || '';
  const item = cmdGroup().add((done + (tgt ? ' · ' + tgt : '')).slice(0, 200), '', { run: ing });
  return {
    finish(status, text) {
      item.done(status === 'ok' ? 'ok' : 'bad', status === 'ok' ? 'Listo' : status === 'denied' ? 'Rechazado' : 'Error', status === 'ok' ? '' : String(text || '').replace(/^Error: /, ''));
    }
  };
}

const TEST_LABELS = {
  test_detect: ['Analizando proyecto…', 'Proyecto analizado'],
  test_open: ['Abriendo app…', 'App abierta'],
  test_look: ['Mirando pantalla…', 'Pantalla leída'],
  test_click: ['Haciendo clic…', 'Clic hecho'],
  test_type: ['Escribiendo…', 'Texto escrito'],
  test_key: ['Pulsando tecla…', 'Tecla pulsada'],
  test_scroll: ['Desplazando…', 'Desplazado'],
  test_report: ['Guardando reporte…', 'Reporte guardado'],
  test_close: ['Cerrando app…', 'App cerrada']
};

function testAct(ev) {
  const [ing, done] = TEST_LABELS[ev.name] || [ev.name + '…', ev.name];
  const desc = ev.desc || ev.name;
  const box = h('div', 'tbox'), line = h('div', 'mini tline'), lead = h('span', 'lead'), txt = h('span', '', desc), body = h('pre', 'tout');
  body.hidden = true;
  line.append(lead, txt);
  line.onclick = () => { if (body.textContent) body.hidden = !body.hidden; };
  let row = null, rstat = null;
  if (ev.ask) {
    row = h('div', 'card crow act');
    const top = h('div', 'ctop'), info = h('div', 'cinfo');
    rstat = h('span', 'cstat', 'Esperando aprobación');
    info.append(h('span', 'dim', 'Betatester'), h('code', 'cmd', desc));
    top.append(info, h('span', 'grow'), rstat, decide(ev, 'Permitir', v => {
      if (v) { row.remove(); box.append(line, body); lead.replaceChildren(working(ing)); }
      else { rstat.className = 'cstat error'; rstat.textContent = 'Rechazado'; }
    }));
    row.append(top, h('div', 'csub', 'Controla el mouse y el teclado sobre la app. Al pulsar "Permitir" se autorizan todas las acciones del Betatester durante 10 minutos (o hasta que detengas al agente).'));
    box.append(row);
  } else { box.append(line, body); lead.replaceChildren(working(ing)); }
  L().append(box);
  scroll();
  return {
    finish(status, text) {
      if (status === 'denied') { if (rstat) { rstat.className = 'cstat error'; rstat.textContent = 'Rechazado'; } return; }
      if (!line.isConnected) box.append(line, body);
      lead.replaceChildren(document.createTextNode(status === 'ok' ? '✓ ' + done : '! Error'));
      line.classList.toggle('bad', status !== 'ok');
      if (status === 'error') txt.textContent = desc + ' — ' + String(text || '').replace(/^Error: /, '');
      else if (text) body.textContent = text;
    }
  };
}
