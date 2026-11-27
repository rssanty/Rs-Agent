// Lista de chats, recientes, inicio y apertura de chats.
function dateLabel(ts) {
  const d = new Date(ts), n = new Date();
  const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const diff = Math.round((day(n) - day(d)) / 864e5);
  if (diff <= 0) return 'Hoy';
  if (diff === 1) return 'Ayer';
  if (diff < 7) { const w = d.toLocaleDateString('es', { weekday: 'short' }).replace('.', ''); return w[0].toUpperCase() + w.slice(1); }
  return d.toLocaleDateString('es', { day: 'numeric', month: 'short' });
}

async function loadChats() {
  recents = await api.chats(null);
  renderRecents();
  if (view === 'home') renderHome();
}
const typeIcon = (t, size = 16) => { const s = h('span', 'ci ' + (t === 'work' ? 'work' : 'chat')); s.append(icon(t === 'work' ? 'folder' : 'chat', size)); return s; };

function renderRecents() {
  const box = $('recents');
  box.replaceChildren();
  const group = (label, list) => {
    if (!list.length) return;
    box.append(h('div', 'secT', label));
    list.forEach(c => box.append(recRow(c)));
  };
  group('FIJADOS', recents.filter(c => c.pinned));
  const rest = recents.filter(c => !c.pinned);
  const projects = new Map();
  rest.filter(c => c.tab === 'work' && c.workspace).forEach(c => { if (!projects.has(c.workspace)) projects.set(c.workspace, []); projects.get(c.workspace).push(c); });
  if (wsPath && !projects.has(wsPath)) projects.set(wsPath, []);
  if (projects.size) box.append(h('div', 'secT', 'PROYECTOS'));
  const closed = new Set(store.get('closedProjects', []));
  const pinnedP = new Set(store.get('pinnedProjects', []));
  const ordered = [...projects].sort((a, b) => pinnedP.has(b[0]) - pinnedP.has(a[0]));
  for (const [p, list] of ordered) {
    const nm = p.split(/[\\/]/).filter(Boolean).pop() || p, shut = closed.has(p);
    const head = h('div', 'rec phead' + (p === wsPath ? ' cur' : '') + (shut ? ' shut' : ''));
    const chev = h('span', 'pchev');
    chev.append(icon('chevron', 14));
    const t = h('span', 'rt', nm);
    t.title = p;
    const add = h('button', 'ract');
    add.title = 'Nuevo chat en ' + nm;
    add.setAttribute('aria-label', 'Nuevo chat en ' + nm);
    add.append(icon('plus', 14));
    add.onclick = e => { e.stopPropagation(); newInProject(p); };
    const isPin = pinnedP.has(p);
    const pin = h('button', 'ract');
    pin.title = isPin ? 'Desfijar proyecto' : 'Fijar proyecto';
    pin.setAttribute('aria-label', pin.title);
    pin.append(icon('pin', 14));
    pin.onclick = e => {
      e.stopPropagation();
      if (isPin) pinnedP.delete(p); else pinnedP.add(p);
      store.set('pinnedProjects', [...pinnedP]);
      renderRecents();
    };
    const del = h('button', 'ract');
    del.title = 'Eliminar proyecto';
    del.setAttribute('aria-label', 'Eliminar proyecto');
    del.append(icon('trash', 14));
    del.onclick = e => {
      e.stopPropagation();
      if (del.dataset.arm) return removeProject(p, list);
      del.dataset.arm = '1';
      del.classList.add('arm');
      del.replaceChildren(h('span', '', '¿Borrar?'));
      setTimeout(() => {
        if (!del.isConnected) return;
        delete del.dataset.arm;
        del.classList.remove('arm');
        del.replaceChildren(icon('trash', 14));
      }, 3000);
    };
    const acts = h('span', 'racts');
    acts.append(pin, del, add);
    head.append(chev, typeIcon('work', 16), t, h('span', 'pcount', String(list.length)));
    if (isPin) { const pi = h('span', 'pinned'); pi.append(icon('pin', 12)); head.append(pi); }
    head.append(acts);
    head.onclick = () => {
      if (shut) closed.delete(p); else closed.add(p);
      store.set('closedProjects', [...closed]);
      renderRecents();
    };
    box.append(head);
    if (shut) continue;
    const kids = h('div', 'pkids');
    list.forEach(c => {
      const r = recRow(c);
      r.firstChild.replaceWith(typeIcon('chat', 14));
      kids.append(r);
    });
    if (!list.length) kids.append(h('div', 'pempty', 'Sin chats todavía'));
    box.append(kids);
  }
  const plain = rest.filter(c => !(c.tab === 'work' && c.workspace));
  group(projects.size ? 'CHATS' : 'RECIENTES', plain);
  if (!recents.length) box.append(h('div', 'secT', 'SIN CHATS TODAVÍA'));
}

function recRow(c) {
  const row = h('div', 'rec' + (c.id === ids[c.tab] ? ' on' : ''));
  const t = h('span', 'rt', c.title || 'Sin título');
  const acts = h('span', 'racts');
  const btn = (name, label, fn) => {
    const b = h('button', 'ract');
    b.title = label;
    b.setAttribute('aria-label', label);
    b.append(icon(name, 14));
    b.onclick = e => { e.stopPropagation(); fn(b); };
    return b;
  };
  acts.append(
    btn('pin', c.pinned ? 'Desfijar' : 'Fijar', async () => { await api.pinChat(c.id, !c.pinned); loadChats(); }),
    btn('pencil', 'Renombrar', () => startRename(t, c)),
    btn('trash', 'Eliminar', b => armDelete(b, c))
  );
  row.append(typeIcon(c.tab), t);
  if (c.pinned) { const p = h('span', 'pinned'); p.append(icon('pin', 12)); row.append(p); }
  row.append(acts);
  row.onclick = () => openChat(c.id);
  return row;
}

function startRename(t, c) {
  const inp = h('input', 'renamer');
  inp.value = c.title || '';
  inp.maxLength = 80;
  t.replaceWith(inp);
  inp.focus();
  inp.select();
  let done = false;
  const finish = async save => {
    if (done) return;
    done = true;
    const v = inp.value.trim();
    if (save && v && v !== c.title) await api.renameChat(c.id, v);
    loadChats();
  };
  inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false); };
  inp.onblur = () => finish(true);
  inp.onclick = e => e.stopPropagation();
}

function armDelete(b, c) {
  if (b.dataset.arm) return removeChat(c);
  b.dataset.arm = '1';
  b.classList.add('arm');
  b.replaceChildren(h('span', '', '¿Borrar?'));
  setTimeout(() => {
    if (!b.isConnected) return;
    delete b.dataset.arm;
    b.classList.remove('arm');
    b.replaceChildren(icon('trash', 14));
  }, 3000);
}

async function removeChat(c) {
  const active = ['chat', 'work'].filter(k => ids[k] === c.id);
  await api.delChat(c.id);
  for (const k of active) { ids[k] = null; usageByTab[k] = null; $(k === 'work' ? 'logWork' : 'logChat').replaceChildren(); }
  if (active.length && busy) setBusy(false);
  loadChats();
}

async function openChat(id) {
  if (busy) return;
  const r = await api.openChat(id);
  if (r.error) return addMsg('err', r.error);
  ids[r.tab] = r.id;
  permAll[r.tab] = false;
  usageByTab[r.tab] = r.usage && (r.usage.input || r.usage.output) ? { turn: null, total: r.usage } : null;
  if (r.tab === 'work') { wsPath = r.workspace; changed.clear(); openDirs.clear(); }
  go(r.tab === 'work' ? 'work' : 'chat');
  L().replaceChildren();
  for (const v of r.view) {
    if (v.kind === 'act') {
      makeAct({ id: null, name: v.name, args: v.args, ask: false, preview: null }).finish(v.status, v.text);
      if (v.status === 'ok' && (v.name === 'write_file' || v.name === 'edit_file') && v.args && v.args.path) changed.add(norm(v.args.path));
    } else if (v.kind === 'user') addUserMsg(v.text, v.files);
    else addMsg(v.kind, v.text);
  }
  if (providers[r.provider]) {
    $('provider').value = r.provider;
    syncProvider();
    if (r.model) { $('model').value = r.model; renderPill(); }
  }
  renderChips();
  if (r.tab === 'work') renderTree();
  loadChats();
}

async function startWith(id) {
  if (busy) return;
  $('provider').value = id;
  syncProvider();
  await api.reset('chat');
  permAll.chat = false;
  ids.chat = null;
  usageByTab.chat = null;
  $('logChat').replaceChildren();
  go('chat');
  loadChats();
}

function renderHome() {
  const v = $('vHome');
  v.replaceChildren(h('h1', '', '¿Con qué modelo quieres empezar?'), h('p', 'sub', 'Tus claves se guardan solo en este equipo.'));
  const grid = h('div', 'pgrid');
  for (const [id, p] of Object.entries(providers)) {
    if (id === 'custom') continue;
    const c = h('div', 'card pcard'), t = h('div', 'ptitle'), st = h('div', 'pstat' + (p.hasKey ? ' ok' : ''));
    t.append(dotEl(id), h('span', '', PROV_NAME[id]));
    st.append(h('span', 'sd' + (p.hasKey ? ' on' : '')), h('span', '', p.hasKey ? 'Conectado' : 'Sin clave'));
    const b = h('button', 'btn', p.hasKey ? 'Chatear' : 'Añadir clave');
    b.onclick = () => { if (p.hasKey) startWith(id); else { cfgSec = 'prov'; go('config'); } };
    c.append(t, st, b);
    grid.append(c);
  }
  const other = h('div', 'card pcard dashed');
  other.append(icon('plus', 22), h('div', '', 'Otro proveedor'), h('div', 'dim', 'URL base + clave'));
  other.onclick = () => { cfgSec = 'prov'; go('config'); };
  grid.append(other);
  const two = h('div', 'two');
  const f = h('div', 'card'), fb = h('button', 'btn', 'Abrir proyecto');
  const ft = h('div', 'ctitle'); ft.append(icon('folder', 18), h('span', '', 'Trabajar en un proyecto'));
  fb.onclick = pickFolder;
  f.append(ft, h('p', 'dim', 'Abre un proyecto y crea varios chats dentro de él para leer y editar sus archivos.'), fb);
  const s = h('div', 'card'), sb = h('button', 'btn', 'Gestionar skills');
  const st2 = h('div', 'ctitle'); st2.append(icon('spark', 18), h('span', '', 'Skills'));
  sb.onclick = () => go('skills');
  s.append(st2, h('p', 'dim', 'Activa instrucciones reutilizables en tus chats.'), sb);
  two.append(f, s);
  v.append(grid, two);
  if (recents.length) {
    const list = h('div', 'card list');
    for (const c of recents.slice(0, 5)) {
      const r = h('div', 'lrow');
      r.append(typeIcon(c.tab), h('span', 't', c.title || 'Sin título'), h('span', 'dim', (PROV_NAME[c.provider] || '') + ' · ' + dateLabel(c.updated)));
      r.onclick = () => openChat(c.id);
      list.append(r);
    }
    v.append(h('h2', '', 'Continuar donde lo dejaste'), list);
  }
}
