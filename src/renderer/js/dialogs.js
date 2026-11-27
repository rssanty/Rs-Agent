// Diálogos: claves, permisos y deshacer cambios.
function cfgKeys(p) {
  p.append(h('h1', '', 'Atajos'), h('p', 'sub', 'Teclas del chat.'));
  const list = h('div', 'card list');
  [['Enviar mensaje', 'Enter'], ['Salto de línea', 'Shift + Enter'], ['Activar una skill', '/comando']].forEach(([a, k]) => {
    const r = h('div', 'krow');
    r.append(h('span', '', a), h('kbd', '', k));
    list.append(r);
  });
  p.append(list);
}

async function openPerms() {
  const r = await api.getPerms();
  if (r.error) { go('work'); return addMsg('err', r.error); }
  $('permText').value = r.text;
  $('permErr').textContent = '';
  $('permDlg').showModal();
}
async function doUndo() {
  if (busy) return;
  const r = await api.undo();
  go('work');
  addMsg('note', r.error || (r.none ? 'No hay cambios para deshacer.' : 'Deshecho: ' + r.tool + ' ' + r.rel));
  renderTree();
}
$('undo').onclick = doUndo;
$('permBtn').onclick = openPerms;
$('permCancel').onclick = () => $('permDlg').close();
$('permSave').onclick = async () => {
  const r = await api.setPerms($('permText').value);
  if (r.error) { $('permErr').textContent = r.error; return; }
  $('permDlg').close();
  addMsg('note', 'Permisos guardados.');
};

$('keyBtn').onclick = () => {
  const k = providers[$('provider').value].keys;
  $('keyTitle').textContent = 'API keys de ' + providers[$('provider').value].label + (k.names.length ? ' (' + k.names.length + ' guardadas)' : '');
  $('keyName').value = 'key ' + (k.names.length + 1);
  $('keyInput').value = '';
  $('keyDel').hidden = !k.names.length;
  $('keyDlg').showModal();
  $('keyInput').focus();
};
$('keyCancel').onclick = () => $('keyDlg').close();
$('keySave').onclick = async () => {
  const key = $('keyInput').value.trim();
  const name = $('keyName').value.trim() || 'principal';
  if (key) { await api.setKey($('provider').value, name, key); await refreshProviders(); loadModels(); }
  $('keyDlg').close();
};
$('keyDel').onclick = async () => {
  const k = providers[$('provider').value].keys;
  if (k.active) { await api.delKey($('provider').value, k.active); await refreshProviders(); }
  $('keyDlg').close();
};
$('keyInput').onkeydown = e => { if (e.key === 'Enter') $('keySave').click(); };
