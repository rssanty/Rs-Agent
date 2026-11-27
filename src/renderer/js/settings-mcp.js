// Ajustes: servidores MCP.
const MCP_EXAMPLE = { name: 'memoria', type: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-memory'], env: {}, headers: {}, enabled: true, auto: false };
const mcpNewId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
function mcpSwitch(on, label, onClick) {
  const sw = h('button', 'switch' + (on ? ' on' : ''));
  sw.setAttribute('role', 'switch');
  sw.setAttribute('aria-checked', String(!!on));
  sw.setAttribute('aria-label', label);
  sw.append(h('span', 'knob'));
  sw.onclick = () => { const v = onClick(); sw.classList.toggle('on', v); sw.setAttribute('aria-checked', String(v)); };
  return sw;
}
async function cfgMcp(p) {
  p.append(h('h1', '', 'MCP'), h('p', 'sub', 'Conecta servidores MCP para darle más herramientas al agente. Cada llamada pide tu permiso, salvo en los servidores donde actives "Sin preguntar".'));
  const box = h('div');
  p.append(box);
  const r = await api.mcpList();
  mcpDraw(box, r.servers, r.status);
}
async function mcpPersist(box, list) {
  box.replaceChildren(h('p', 'sub', 'Conectando…'));
  const r = await api.mcpSave(list);
  const cur = r.error ? await api.mcpList() : r;
  mcpDraw(box, cur.servers, cur.status);
  if (r.error) box.prepend(h('p', 'sub bad', r.error));
}
function mcpDraw(box, servers, status) {
  refreshMentions();
  box.replaceChildren();
  for (const s of servers) {
    const t = status.find(x => x.id === s.id);
    let info = !s.enabled ? 'Desactivado' : !t || t.status === 'starting' ? 'Conectando…' : t.status === 'auth' ? '🔒 Requiere iniciar sesión' : t.status === 'ready' ? '✓ ' + t.tools.length + ' herramientas' : '✗ ' + t.error.split('\n')[0];
    if (t && t.status === 'ready' && t.auth && !t.signed) info += ' · requiere iniciar sesión';
    if (t && t.signed) info += ' · sesión iniciada';
    const where = s.type === 'http' ? s.url : [s.command, ...(s.args || [])].join(' ');
    const ctl = h('div', 'mctl');
    const edit = h('button', 'btn', 'Editar');
    edit.onclick = () => mcpForm(box, servers, status, s);
    const del = h('button', 'btn', 'Quitar');
    del.onclick = () => mcpPersist(box, servers.filter(x => x !== s));
    if (s.type === 'http' && s.enabled) {
      const lg = h('button', 'btn', t && t.signed ? 'Cerrar sesión' : 'Iniciar sesión');
      lg.onclick = async () => {
        lg.disabled = true;
        if (t && t.signed) { const r = await api.mcpLogout(s.id); mcpDraw(box, r.servers, r.status); return; }
        lg.textContent = 'Esperando al navegador…';
        const r = await api.mcpLogin(s.id);
        if (r.error) { const r0 = await api.mcpList(); mcpDraw(box, r0.servers, r0.status); box.prepend(h('p', 'sub bad', r.error)); } else mcpDraw(box, r.servers, r.status);
      };
      ctl.append(lg);
    }
    ctl.append(mcpSwitch(s.enabled, 'Activar ' + s.name, () => { s.enabled = !s.enabled; mcpPersist(box, servers); return s.enabled; }), edit, del);
    const row = setRow(s.name, (where.length > 70 ? where.slice(0, 67) + '…' : where) + ' · ' + info, ctl);
    if (t && t.tools.length) row.title = t.tools.join(', ');
    box.append(row);
  }
  const add = h('button', 'btn primary', 'Añadir servidor');
  add.onclick = () => mcpForm(box, servers, status, null);
  const ex = h('button', 'btn', 'Añadir ejemplo (memoria)');
  ex.onclick = () => mcpPersist(box, [...servers, { ...MCP_EXAMPLE, id: mcpNewId() }]);
  const bar = h('div', 'mctl');
  bar.append(add, ex);
  box.append(bar);
}
function mcpForm(box, servers, status, cur) {
  const s = cur ? { ...cur } : { id: mcpNewId(), name: '', type: 'stdio', command: '', args: [], env: {}, url: '', headers: {}, enabled: true, auto: false };
  box.replaceChildren();
  const card = h('div', 'card mcpform');
  const field = (label, el) => { const w = h('label', 'mfield'); w.append(h('span', '', label), el); card.append(w); return w; };
  const inp = (v, ph) => { const i = h('input'); i.value = v || ''; if (ph) i.placeholder = ph; return i; };
  const area = (v, ph, rows) => { const a = h('textarea'); a.rows = rows; a.value = v || ''; if (ph) a.placeholder = ph; return a; };
  const name = inp(s.name, 'ej. memoria');
  const type = h('select');
  [['stdio', 'Local (comando)'], ['http', 'Remoto (URL)']].forEach(([v, l]) => { const o = document.createElement('option'); o.value = v; o.textContent = l; type.append(o); });
  type.value = s.type;
  const cmd = inp(s.command, 'npx');
  const args = area((s.args || []).join('\n'), 'Un argumento por línea', 3);
  const env = area(Object.entries(s.env || {}).map(([k, v]) => k + '=' + v).join('\n'), 'CLAVE=valor (una por línea)', 2);
  const url = inp(s.url, 'https://servidor.com/mcp');
  const hdr = area(Object.entries(s.headers || {}).map(([k, v]) => k + ': ' + v).join('\n'), 'Authorization: Bearer ...', 2);
  field('Nombre', name); field('Tipo', type);
  const loc = [field('Comando', cmd), field('Argumentos', args), field('Variables de entorno', env)];
  const rem = [field('URL', url), field('Cabeceras', hdr)];
  const sync = () => { loc.forEach(w => { w.hidden = type.value !== 'stdio'; }); rem.forEach(w => { w.hidden = type.value !== 'http'; }); };
  type.onchange = sync;
  sync();
  const arow = h('div', 'mfield mrow');
  arow.append(h('span', '', 'Sin preguntar (aprobar sus herramientas automáticamente)'), mcpSwitch(s.auto, 'Sin preguntar', () => { s.auto = !s.auto; return s.auto; }));
  card.append(arow);
  const err = h('p', 'sub bad');
  const save = h('button', 'btn primary', 'Guardar');
  const cancel = h('button', 'btn', 'Cancelar');
  cancel.onclick = () => mcpDraw(box, servers, status);
  save.onclick = async () => {
    const out = { ...s, name: name.value.trim(), type: type.value, command: cmd.value.trim(), url: url.value.trim() };
    out.args = args.value.split('\n').map(x => x.trim()).filter(Boolean);
    out.env = {};
    for (const l of env.value.split('\n')) { const i = l.indexOf('='); if (i > 0) out.env[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
    out.headers = {};
    for (const l of hdr.value.split('\n')) { const i = l.indexOf(':'); if (i > 0) out.headers[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
    const list = cur ? servers.map(x => (x.id === cur.id ? out : x)) : [...servers, out];
    err.textContent = '';
    save.disabled = true;
    save.textContent = 'Conectando…';
    const r = await api.mcpSave(list);
    if (r.error) { err.textContent = r.error; save.disabled = false; save.textContent = 'Guardar'; return; }
    mcpDraw(box, r.servers, r.status);
  };
  const btns = h('div', 'mctl');
  btns.append(save, cancel);
  card.append(err, btns);
  box.append(card);
}
