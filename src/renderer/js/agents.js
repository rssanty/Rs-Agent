// Editor de instrucciones por proveedor (agentes).
let agentSel = 'general', agentTimer = null, agentStatus = null;
async function flushAgent() {
  if (!agentTimer) return;
  clearTimeout(agentTimer);
  agentTimer = null;
  const ta = $('agentText');
  if (ta) await api.saveAgent(agentSel, ta.value);
}
async function renderAgent() {
  const v = $('vAgent');
  const list = await api.agents();
  const menu = h('div', 'cmenu'), pane = h('div', 'apane');
  for (const a of list) {
    const b = h('button', 'cm agentbtn' + (agentSel === a.id ? ' on' : '')), info = h('div', 'ainfo');
    info.append(h('span', 'an', PROV_NAME[a.id]), h('span', 'af', a.file));
    b.append(dotEl(a.id), info);
    if (a.size) b.append(h('span', 'hasc'));
    b.onclick = async () => { await flushAgent(); agentSel = a.id; renderAgent(); };
    menu.append(b);
  }
  const cur = list.find(a => a.id === agentSel) || list[0];
  const text = await api.getAgent(cur.id);
  const head = h('div', 'ahead'), tt = h('div');
  tt.append(h('h1', '', cur.file), h('p', 'sub', cur.id === 'general'
    ? 'Instrucciones para todos los proveedores y todos tus chats. Se aplican antes que las de cada proveedor. Si queda vacío, se desactiva.'
    : 'Instrucciones para ' + PROV_NAME[cur.id] + ' en todos tus chats, además de general.md. Si queda vacío, se desactiva. También se lee el archivo del proyecto (' + (providers[cur.id] ? providers[cur.id].ctx : 'AGENTS.md') + ') dentro de cada carpeta.'));
  head.append(tt);
  const acts = h('div', 'aacts');
  agentStatus = h('span', 'astat', 'Guardado');
  const save = h('button', 'btn primary', 'Guardar');
  const open = h('button', 'btn', 'Abrir carpeta');
  open.onclick = () => api.openAgents();
  acts.append(agentStatus, open, save);
  head.replaceChildren(tt, acts);
  const ta = h('textarea');
  ta.id = 'agentText';
  ta.spellcheck = false;
  ta.value = text;
  ta.placeholder = '# Instrucciones\n\nEjemplo:\n- Responde siempre en español.\n- Sé conciso y muestra el código en bloques.\n- Antes de borrar archivos, explica por qué.';
  const commit = async () => {
    clearTimeout(agentTimer);
    agentTimer = null;
    await api.saveAgent(cur.id, ta.value);
    agentStatus.textContent = 'Guardado ✓';
    const btn = [...$('vAgent').querySelectorAll('.agentbtn')][list.findIndex(a => a.id === cur.id)];
    if (btn) { btn.querySelector('.hasc')?.remove(); if (ta.value.trim()) btn.append(h('span', 'hasc')); }
  };
  ta.oninput = () => {
    agentStatus.textContent = 'Guardando…';
    clearTimeout(agentTimer);
    agentTimer = setTimeout(commit, 700);
  };
  save.onclick = commit;
  pane.append(head, ta, h('div', 'acount', ''));
  v.replaceChildren(menu, pane);
}
