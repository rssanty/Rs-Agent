// Árbol de archivos del proyecto.
let treeTimer = null;
const refreshTree = () => { clearTimeout(treeTimer); treeTimer = setTimeout(() => { if (tab === 'work') renderTree(); }, 250); };

async function renderTree() {
  const t = $('tree');
  renderWsChip();
  if (!wsPath) {
    const e = h('div', 'tempty'), b = h('button', 'btn primary', 'Abrir proyecto');
    b.onclick = pickFolder;
    e.append(h('div', '', 'Elige un proyecto para trabajar con el agente.'), b);
    t.replaceChildren(e);
    return;
  }
  const list = h('div'), foot = h('button', 'btn', 'Cambiar proyecto');
  const nm = wsPath.split(/[\\/]/).filter(Boolean).pop() || wsPath;
  const head = h('div', 'tname');
  head.append(icon('folder', 18), h('span', '', nm));
  const hp = h('div', 'tpath', wsPath);
  hp.title = wsPath;
  list.id = 'tlist';
  foot.onclick = pickFolder;
  t.replaceChildren(head, hp, list, foot);
  await loadDir('', list, 0);
  if (!list.childElementCount) list.append(h('div', 'tnone', 'Carpeta vacía'));
}

async function loadDir(rel, container, depth) {
  const r = await api.tree(rel);
  for (const e of r.entries) {
    const p = rel ? rel + '/' + e.name : e.name;
    const row = h('div', 'trow');
    row.style.paddingLeft = 10 + depth * 16 + 'px';
    if (e.dir) {
      const f = h('span', 'fold'), ch = h('span', 'tchev' + (openDirs.has(p) ? ' open' : ''));
      f.append(icon('folder', 17));
      ch.append(icon('chevron', 13));
      row.append(ch, f, h('span', 'n', e.name));
    } else {
      row.append(h('span', 'tchev ph'), badge(e.name), h('span', 'n', e.name));
      if (changed.has(p)) row.append(h('span', 'cdot'));
    }
    container.append(row);
    if (e.dir) {
      const sub = h('div');
      container.append(sub);
      row.onclick = async () => {
        if (openDirs.has(p)) { openDirs.delete(p); sub.replaceChildren(); row.firstChild.classList.remove('open'); }
        else { openDirs.add(p); row.firstChild.classList.add('open'); await loadDir(p, sub, depth + 1); }
      };
      if (openDirs.has(p)) await loadDir(p, sub, depth + 1);
    }
  }
}
