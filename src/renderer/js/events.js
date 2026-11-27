// Eventos del agente (stream, acciones, uso) y arranque.
const MUTATING = ['write_file', 'edit_file', 'make_dir', 'delete_path'];
// Al detener o terminar, las tarjetas de permiso pendientes pierden sus botones.
function clearPending() {
  document.querySelectorAll('.dec').forEach(d => d.remove());
  document.querySelectorAll('.cstat').forEach(c => { if (/^Esperando aprobación/.test(c.textContent)) { c.className = 'cstat error'; c.textContent = 'Cancelado'; } });
}
api.onEvent(ev => {
  if (ev.type === 'thinking') { if (busy) showThinking(); }
  else if (ev.type === 'delta') {
    hideThinking();
    cur ||= { el: addMsg('ai', ''), raw: '' };
    cur.raw += ev.text;
    setAi(cur.el, cur.raw);
    scroll();
  }
  else if (ev.type === 'assistant_end') { if (cur && !cur.raw.trim()) cur.el.remove(); cur = null; }
  else if (ev.type === 'notice') addMsg('note', ev.text);
  else if (ev.type === 'keys') refreshProviders();
  else if (ev.type === 'usage') { usageByTab[tab] = { turn: ev.turn, total: ev.total }; setUsage(usageByTab[tab]); }
  else if (ev.type === 'chat') { ids[tab] = ev.id; loadChats(); }
  else if (ev.type === 'error') { clearPending(); hideThinking(); addMsg('err', ev.text); setBusy(false); if (ev.text !== 'Detenido.') sfx('err'); loadChats(); }
  else if (ev.type === 'done') { clearPending(); showMcpPanel(); setBusy(false); sfx('done'); loadChats(); }
  else if (ev.type === 'action') {
    hideThinking();
    acts[ev.id] = makeAct(ev);
    if (ev.ask) sfx('ask');
  }
  else if (ev.type === 'action_done') {
    const a = acts[ev.id];
    if (a) a.finish(ev.status, ev.text);
    if (ev.status === 'denied') clearPending();
    if (ev.status === 'ok' && panelTool(ev.name)) turnMcp.push({ name: ev.name, text: ev.text });
    if (ev.status === 'error') sfx('err');
    else if (ev.status === 'ok') {
      if (ev.name === 'run_command') sfx(/^exit=0\b/.test(ev.text || '') ? 'run' : 'err');
      else if (ev.name === 'delete_path') sfx('del');
      else if (['read_file', 'list_dir', 'search_text', 'find_files', 'test_look', 'test_detect'].includes(ev.name)) sfx('read');
      else sfx('ok');
    }
    if (ev.status === 'ok' && MUTATING.includes(ev.name)) {
      if (ev.path && ev.name !== 'delete_path') changed.add(norm(ev.path));
      renderChips();
      refreshTree();
    }
  }
});

applyBg();
pushNotify();
init();
