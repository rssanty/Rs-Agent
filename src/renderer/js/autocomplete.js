// Autocompletado del compositor: /skills, @archivos y #herramientas MCP.
let acState = null, acSeq = 0;
function hideAc() { acState = null; acSeq++; $('ac').hidden = true; }
function renderAc() {
  const box = $('ac');
  box.replaceChildren();
  acState.items.forEach((it, i) => {
    const row = h('div', 'aci' + (i === acState.sel ? ' on' : ''));
    row.setAttribute('role', 'option');
    if (it.kind === 'file') row.append(badge(it.path));
    else { const ic = h('span', 'ci chat'); ic.append(icon(it.kind === 'mcp' ? 'bot' : 'spark', 16)); row.append(ic); }
    row.append(h('span', 'al', it.label), h('span', 'ad', it.desc));
    row.onmousedown = e => { e.preventDefault(); acceptAc(i); };
    box.append(row);
  });
  box.hidden = false;
  box.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
}
function showAc(items, from, to) {
  if (!items.length) return hideAc();
  acState = { items, sel: 0, from, to };
  renderAc();
}
function autosize() { const t = $('input'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 160) + 'px'; }
function acceptAc(i) {
  if (!acState) return;
  const it = acState.items[i], ta = $('input');
  const caret = acState.from + it.insert.length;
  ta.value = ta.value.slice(0, acState.from) + it.insert + ta.value.slice(acState.to);
  ta.setSelectionRange(caret, caret);
  hideAc();
  autosize();
  ta.focus();
}
async function updateAc() {
  const ta = $('input'), pos = ta.selectionStart, before = ta.value.slice(0, pos);
  const my = ++acSeq;
  let m = before.match(/^\/permiso-chat\s+(\S*)$/i);
  if (m) {
    const q = m[1].toLowerCase(), from = pos - m[1].length;
    const opts = [['all', 'Permitir todo sin preguntar'], ['no', 'Volver al modo normal (preguntar)']].filter(o => o[0].startsWith(q));
    return showAc(opts.map(o => ({ kind: 'skill', label: o[0], desc: o[1], insert: o[0] })), from, pos);
  }
  m = before.match(/^\/(\S*)$/);
  if (m) {
    const q = m[1].toLowerCase();
    const builtin = 'permiso-chat'.includes(q) ? [{ kind: 'skill', label: '/permiso-chat', desc: 'all = sin preguntar · no = normal', insert: '/permiso-chat ' }] : [];
    const items = builtin.concat(skills
      .filter(s => s.cmd.includes(q) || s.name.toLowerCase().includes(q))
      .sort((a, b) => Number(b.cmd.startsWith(q)) - Number(a.cmd.startsWith(q)))
      .slice(0, 8)
      .map(s => ({ kind: 'skill', label: '/' + s.cmd, desc: s.name + (active.has(s.id) ? ' · activa' : ''), insert: '/' + s.cmd + ' ' })));
    return showAc(items, 0, pos);
  }
  m = tab === 'work' && wsPath ? before.match(/(^|\s)@([^\s@]*)$/) : null;
  if (m) {
    const q = m[2], from = pos - q.length - 1;
    const files = await api.files(q);
    if (my !== acSeq) return;
    return showAc(files.map(f => ({ kind: 'file', path: f, label: f.split('/').pop(), desc: f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '', insert: '@' + f + ' ' })), from, pos);
  }
  m = before.match(/(^|\s)#([\w.:-]*)$/);
  if (m) {
    const q = m[2].toLowerCase(), from = pos - m[2].length - 1;
    const list = await refreshMentions();
    if (my !== acSeq) return;
    const items = list
      .filter(t => !q || t.mention.toLowerCase().includes(q) || t.server.toLowerCase().includes(q))
      .sort((a, b) => Number(b.mention.toLowerCase().startsWith(q)) - Number(a.mention.toLowerCase().startsWith(q)))
      .slice(0, 8)
      .map(t => ({ kind: 'mcp', label: '#' + t.mention, desc: t.server + (t.description ? ' · ' + t.description.slice(0, 70) : ''), insert: '#' + t.mention + ' ' }));
    return showAc(items, from, pos);
  }
  hideAc();
}
$('input').onkeydown = e => {
  if (acState) {
    const n = acState.items.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); acState.sel = (acState.sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; renderAc(); return; }
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); acceptAc(acState.sel); return; }
    if (e.key === 'Escape') { e.preventDefault(); hideAc(); return; }
  }
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
};
$('input').oninput = () => { autosize(); updateAc(); };
$('input').onkeyup = e => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) updateAc(); };
$('input').onclick = updateAc;
$('input').onblur = () => setTimeout(hideAc, 120);
