// Vistas, navegación lateral, arranque (init) y menús de la barra.
const VIEWS = { home: 'vHome', chat: 'vChat', work: 'vChat', skills: 'vSkills', agent: 'vAgent', config: 'vConfig' };
let backView = 'home';
function go(v) {
  if (v === 'config' && view !== 'config') backView = view;
  if (view === 'agent' && v !== 'agent') flushAgent();
  if ((v === 'chat' || v === 'work') && busy && (v === 'work' ? 'work' : 'chat') !== tab) return;
  view = v;
  for (const id of new Set(Object.values(VIEWS))) $(id).hidden = id !== VIEWS[v];
  if (v === 'chat' || v === 'work') { tab = v === 'work' ? 'work' : 'chat'; applyTab(); }
  syncChrome();
  renderNav();
  if (v === 'home') renderHome();
  if (v === 'skills') renderSkills();
  if (v === 'agent') renderAgent();
  if (v === 'config') renderConfig();
}

function syncChrome() {
  const inChat = view === 'chat' || view === 'work';
  document.querySelectorAll('.chatonly').forEach(e => { e.hidden = !inChat; });
  document.querySelectorAll('.workonly').forEach(e => { e.hidden = !(inChat && tab === 'work'); });
  if (!inChat) { $('pop').hidden = true; $('modeMenu').hidden = true; }
}

function renderWsChip() {
  const name = wsPath ? wsPath.split(/[\\/]/).filter(Boolean).pop() || wsPath : 'Sin proyecto';
  $('wsChip').replaceChildren(icon('folder', 16), h('span', '', name));
  $('wsChip').title = wsPath || 'Elige un proyecto';
}

function applyTab() {
  $('logChat').hidden = tab !== 'chat';
  $('logWork').hidden = tab !== 'work';
  $('tree').hidden = tab !== 'work';
  cur = null;
  hideAc();
  syncChrome();
  renderChips();
  renderPill();
  renderWsChip();
  setUsage(usageByTab[tab]);
  if (tab === 'work') renderTree();
}

const NAV_ITEMS = [['home', 'Inicio', 'home'], ['skills', 'Skills', 'spark'], ['agent', 'Agent', 'bot']];
function navBtn(v, label, ic) {
  const b = h('button', 'nav' + (view === v ? ' on' : ''));
  b.append(icon(ic), h('span', '', label));
  b.onclick = () => { setDrawer(false); go(v); };
  return b;
}
function railBtn(v, label, ic) {
  const b = h('button', 'rbtn' + (view === v ? ' on' : ''));
  b.append(icon(ic));
  b.title = label;
  b.setAttribute('aria-label', label);
  if (view === v) b.setAttribute('aria-current', 'page');
  b.onclick = () => { setDrawer(false); go(v); };
  return b;
}
function renderNav() {
  $('railNav').replaceChildren(...NAV_ITEMS.map(([v, l, i]) => railBtn(v, l, i)));
  $('navCfg').replaceChildren(navBtn('config', 'Configuración', 'gear'));
}

async function init() {
  refreshMentions();
  setTheme(store.get('theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  if (api.platform === 'darwin') document.body.classList.add('mac');
  mode = store.get('mode', 'build');
  renderMode();
  $('newChat').append(icon('plus'), h('span', '', 'Nuevo chat'));
  $('newWork').append(icon('folder', 16), h('span', '', 'Nuevo proyecto'));
  $('send').append(icon('arrow'));
  $('stop').append(icon('stop'));
  providers = await api.providers();
  skills = await api.skills();
  skills.forEach(s => { if (s.enabled) active.add(s.id); });
  $('provider').replaceChildren();
  for (const [k, v] of Object.entries(providers)) $('provider').add(new Option(v.label + (v.hasKey ? '' : ' (sin key)'), k));
  const pref = store.get('provider', null);
  $('provider').value = providers[pref] ? pref : Object.keys(providers).find(k => providers[k].hasKey) || 'anthropic';
  $('customUrl').value = store.get('customUrl', '');
  $('effort').value = store.get('effort', 'auto');
  syncProvider();
  renderNav();
  go('home');
  loadChats();
  if (!store.get('tutorialDone', false)) setTimeout(() => window.startTutorial && window.startTutorial(), 700);
}

function renderPill() {
  const id = $('provider').value;
  const b = $('pill');
  const hit = lastSpeed && lastSpeed.provider === id ? lastSpeed.results.find(x => x.model === $('model').value && !x.error) : null;
  b.replaceChildren(dotEl(id), h('span', 't', (PROV_NAME[id] || id) + ' · ' + ($('model').value || 'sin modelo')), ...(hit ? [h('span', 'lat', hit.ms + ' ms')] : []), icon('chevron', 16));
}
const setDrawer = open => { document.body.classList.toggle('sideOpen', open); $('burger').setAttribute('aria-expanded', String(open)); };
$('burger').onclick = e => { e.stopPropagation(); setDrawer(!document.body.classList.contains('sideOpen')); };
$('side').addEventListener('click', e => { if (!e.target.closest('.phead,.ract,.racts,.renamer') && e.target.closest('.rec,#newChat,#newWork,#nav button,#navCfg button')) setDrawer(false); }, true);
document.addEventListener('click', e => { if (document.body.classList.contains('sideOpen') && e.target.isConnected && !$('side').contains(e.target) && !$('rail').contains(e.target)) setDrawer(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('sideOpen')) setDrawer(false); });
$('rNew').append(icon('plus'));
$('rNew').onclick = () => $('newChat').click();

$('pill').onclick = e => {
  e.stopPropagation();
  const pop = $('pop'), r = $('pill').getBoundingClientRect();
  if (pop.hidden) {
    pop.style.top = 'auto';
    pop.style.left = Math.max(8, Math.min(r.left, innerWidth - 356)) + 'px';
    pop.style.bottom = (innerHeight - r.top + 8) + 'px';
    pop.style.maxHeight = Math.max(200, r.top - 20) + 'px';
  }
  pop.hidden = !pop.hidden;
};
document.addEventListener('click', e => {
  if (!$('pop').hidden && !$('pop').contains(e.target)) $('pop').hidden = true;
  if (!$('modeMenu').hidden && !$('modeMenu').contains(e.target)) $('modeMenu').hidden = true;
});
