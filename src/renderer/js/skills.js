// Vista y editor de skills.
function renderSkills() {
  const v = $('vSkills');
  const top = h('div', 'vtop'), hd = h('div');
  hd.append(h('h1', '', 'Skills'), h('p', 'sub', 'Instrucciones reutilizables que se activan en tus chats.'));
  const nb = h('button', 'btn primary');
  nb.append(icon('plus', 16), h('span', '', 'Nueva skill'));
  nb.onclick = () => editSkill(null);
  top.append(hd, nb);
  const grid = h('div', 'sgrid');
  for (const s of skills) {
    const c = h('div', 'card scard'), body = h('div', 'sbody'), t = h('div', 'stitle');
    t.append(icon('spark', 16), h('span', '', s.name));
    body.append(t, h('div', 'sdesc', s.desc), h('code', 'scmd', '/' + s.cmd));
    body.onclick = () => editSkill(s);
    const sw = h('button', 'switch' + (s.enabled ? ' on' : ''));
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(!!s.enabled));
    sw.setAttribute('aria-label', 'Activar ' + s.name);
    sw.append(h('span', 'knob'));
    sw.onclick = async () => {
      s.enabled = !s.enabled;
      if (s.enabled) active.add(s.id); else active.delete(s.id);
      await api.saveSkills(skills);
      renderSkills();
      renderChips();
    };
    c.append(body, sw);
    grid.append(c);
  }
  v.replaceChildren(top, grid);
}

let editing = null;
function editSkill(s) {
  editing = s;
  $('skTitle').textContent = s ? 'Editar skill' : 'Nueva skill';
  $('skName').value = s ? s.name : '';
  $('skCmd').value = s ? s.cmd : '';
  $('skDesc').value = s ? s.desc : '';
  $('skText').value = s ? s.text : '';
  $('skErr').textContent = '';
  $('skDel').hidden = !s;
  $('skillDlg').showModal();
  $('skName').focus();
}
$('skCancel').onclick = () => $('skillDlg').close();
$('skDel').onclick = async () => {
  skills = skills.filter(x => x !== editing);
  active.delete(editing.id);
  await api.saveSkills(skills);
  $('skillDlg').close();
  renderSkills();
  renderChips();
};
$('skSave').onclick = async () => {
  const name = $('skName').value.trim(), text = $('skText').value.trim();
  if (!name || !text) { $('skErr').textContent = 'Nombre e instrucciones son obligatorios.'; return; }
  let cmd = $('skCmd').value.trim().replace(/^\//, '').toLowerCase().replace(/[^a-z0-9_-]/g, '') || name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20);
  if (skills.some(x => x !== editing && x.cmd === cmd)) { $('skErr').textContent = 'Ese comando ya existe.'; return; }
  if (editing) Object.assign(editing, { name, cmd, desc: $('skDesc').value.trim(), text });
  else skills.push({ id: 's' + Date.now().toString(36), name, cmd, desc: $('skDesc').value.trim(), text, enabled: false });
  await api.saveSkills(skills);
  $('skillDlg').close();
  renderSkills();
};
