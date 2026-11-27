// Modos de trabajo, proyectos y chats nuevos.
const MODES = [
  { id: 'plan', name: 'Plan', desc: 'Solo lee y propone un plan', icon: 'list' },
  { id: 'build', name: 'Builder', desc: 'Edita archivos y ejecuta comandos', icon: 'pencil' },
  { id: 'test', name: 'Betatester', desc: 'Prueba el proyecto y reporta errores', icon: 'check' }
];
function renderMode() {
  const m = MODES.find(x => x.id === mode) || MODES[1];
  $('modeBtn').replaceChildren(icon(m.icon, 16), h('span', '', m.name), icon('chevron', 14));
  $('modeMenu').replaceChildren(...MODES.map(o => {
    const b = h('button', 'mitem' + (o.id === mode ? ' on' : ''));
    b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', String(o.id === mode));
    const t = h('div', 'mt');
    t.append(icon(o.icon, 16), h('strong', '', o.name));
    b.append(t, h('span', 'md', o.desc));
    b.onclick = () => { mode = o.id; store.set('mode', mode); $('modeMenu').hidden = true; renderMode(); };
    return b;
  }));
}
$('modeBtn').onclick = e => { e.stopPropagation(); $('modeMenu').hidden = !$('modeMenu').hidden; };

async function pickFolder() {
  const p = await api.pickFolder();
  if (!p) return;
  wsPath = p;
  $('logWork').replaceChildren();
  closeResPanel();
  ids.work = null;
  usageByTab.work = null;
  changed.clear();
  openDirs.clear();
  go('work');
  renderTree();
  loadChats();
}

async function removeProject(p, list) {
  if (busy) return;
  const ids2 = list.map(c => c.id);
  for (const id of ids2) await api.delChat(id);
  if (ids2.includes(ids.work) || wsPath === p) {
    ids.work = null;
    usageByTab.work = null;
    $('logWork').replaceChildren();
  closeResPanel();
    if (wsPath === p) { wsPath = null; renderTree(); }
  }
  store.set('pinnedProjects', store.get('pinnedProjects', []).filter(x => x !== p));
  store.set('closedProjects', store.get('closedProjects', []).filter(x => x !== p));
  loadChats();
}

async function newInProject(p) {
  if (busy) return;
  if (!(await api.setWorkspace(p))) return addMsg('err', 'El proyecto ya no existe.');
  wsPath = p;
  $('logWork').replaceChildren();
  closeResPanel();
  ids.work = null;
  usageByTab.work = null;
  changed.clear();
  openDirs.clear();
  go('work');
  renderTree();
  loadChats();
}

async function newChat(t) {
  if (busy) return;
  if (t === 'work' && !wsPath) return pickFolder();
  await api.reset(t);
  permAll[t] = false;
  ids[t] = null;
  usageByTab[t] = null;
  $(t === 'work' ? 'logWork' : 'logChat').replaceChildren();
  closeResPanel();
  if (t === 'work') changed.clear();
  go(t);
  loadChats();
}
$('newChat').onclick = () => newChat('chat');
$('newWork').onclick = () => { if (!busy) pickFolder(); };
