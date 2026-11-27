// Compositor: adjuntos, arrastrar/pegar, chips y envío.
let attached = [];
// /permiso-chat all: aprueba todo sin preguntar en esa pestaña, hasta cambiarlo o abrir otro chat.
const permAll = { chat: false, work: false };
const MAX_FILE = 15 * 1024 * 1024, MAX_FILES = 8;
let readingFiles = 0;
function addFiles(list) {
  for (const f of Array.from(list || [])) {
    if (attached.length + readingFiles >= MAX_FILES) { addMsg('err', 'Máximo ' + MAX_FILES + ' archivos por mensaje.'); break; }
    if (f.size > MAX_FILE) { addMsg('err', f.name + ': pesa más de 15 MB.'); continue; }
    readingFiles++;
    const r = new FileReader();
    r.onload = () => { readingFiles--; attached.push({ name: f.name || 'archivo', mime: f.type || '', data: String(r.result).split(',')[1] || '' }); renderChips(); };
    r.onerror = () => { readingFiles--; addMsg('err', 'No se pudo leer ' + f.name); };
    r.readAsDataURL(f);
  }
}
const canAttach = () => view === 'chat' || view === 'work';
$('attach').append(icon('clip', 20));
$('attach').onclick = () => $('fileIn').click();
$('fileIn').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
$('input').addEventListener('paste', e => {
  const fl = e.clipboardData && e.clipboardData.files;
  if (fl && fl.length) { e.preventDefault(); addFiles(fl); }
});
document.addEventListener('dragover', e => { e.preventDefault(); if (canAttach()) document.body.classList.add('dragging'); });
document.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
document.addEventListener('drop', e => {
  e.preventDefault();
  document.body.classList.remove('dragging');
  if (canAttach() && e.dataTransfer && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
});

function renderChips() {
  const box = $('chips');
  box.replaceChildren();
  for (const s of skills) {
    if (!active.has(s.id)) continue;
    const c = h('span', 'chip');
    const x = h('button', 'chipx', '×');
    x.setAttribute('aria-label', 'Quitar skill');
    x.onclick = () => { active.delete(s.id); renderChips(); };
    c.append(icon('spark', 14), h('span', '', 'Skill: ' + s.name), x);
    box.append(c);
  }
  attached.forEach((a, i) => {
    const c = h('span', 'chip');
    if (/^image\/(png|jpe?g|webp|gif)$/.test(a.mime)) {
      const im = document.createElement('img');
      im.src = 'data:' + a.mime + ';base64,' + a.data;
      im.alt = '';
      c.append(im);
    } else c.append(badge(a.name));
    const x = h('button', 'chipx', '×');
    x.setAttribute('aria-label', 'Quitar archivo');
    x.onclick = () => { attached.splice(i, 1); renderChips(); };
    c.append(h('span', '', a.name.length > 28 ? a.name.slice(0, 25) + '…' : a.name), x);
    box.append(c);
  });
  if (tab === 'work') for (const f of [...changed].slice(-6)) {
    const c = h('span', 'chip');
    c.append(badge(f), h('span', '', f.split('/').pop()));
    box.append(c);
  }
  if (permAll[tab]) {
    const c = h('span', 'chip warn');
    const x = h('button', 'chipx', '×');
    x.setAttribute('aria-label', 'Volver a pedir permisos');
    x.onclick = () => { permAll[tab] = false; renderChips(); addMsg('note', 'Permisos: modo normal.'); };
    c.append(icon('spark', 14), h('span', '', 'Permisos: todo permitido'), x);
    box.append(c);
  }
  box.hidden = !box.childNodes.length;
}

function send() {
  let text = $('input').value.trim();
  if ((!text && !attached.length) || busy) return;
  const pm = text.match(/^\/permiso-chat(?:\s+(\S+))?\s*$/i);
  if (pm && !attached.length) {
    const v = (pm[1] || '').toLowerCase();
    $('input').value = '';
    $('input').style.height = 'auto';
    hideAc();
    if (v === 'all' || v === 'no') {
      permAll[tab] = v === 'all';
      renderChips();
      addMsg('note', v === 'all' ? 'Permisos: TODO permitido. No pediré aprobación para nada (siguen bloqueadas las reglas "block" de permisos.json y las direcciones privadas). Escribe /permiso-chat no para volver al modo normal.' : 'Permisos: modo normal. Volveré a pedir aprobación.');
    } else addMsg('note', 'Uso: /permiso-chat all (sin preguntar) o /permiso-chat no (normal). Ahora: ' + (permAll[tab] ? 'all' : 'no') + '.');
    return;
  }
  const m = text.match(/^\/(\S+)\s*/);
  if (m) {
    const s = skills.find(x => x.cmd === m[1]);
    if (s) { active.add(s.id); text = text.slice(m[0].length).trim(); renderChips(); }
    if (!text && !attached.length) { $('input').value = ''; return; }
  }
  $('input').value = '';
  $('input').style.height = 'auto';
  hideAc();
  turnMcp = [];
  const files = attached;
  attached = [];
  renderChips();
  addUserMsg(text, files.map(a => (/^image\/(png|jpe?g|webp|gif)$/.test(a.mime) ? { name: a.name, mime: a.mime, data: a.data } : { name: a.name })));
  sfx('send');
  setBusy(true);
  api.send(text, { files, provider: $('provider').value, model: $('model').value.trim(), effort: $('effort').value, mode, tab, autoAll: permAll[tab] === true, autoEdits: store.get('autoEdits', false), customUrl: $('customUrl').value.trim(), skills: [...active], maxSteps: store.get('maxSteps', 25), compactAt: store.get('compactAt', 60000) });
}
