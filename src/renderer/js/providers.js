// Proveedores, claves y lista de modelos.
async function refreshProviders() {
  providers = await api.providers();
  for (const o of $('provider').options) o.text = providers[o.value].label + (providers[o.value].hasKey ? '' : ' (sin key)');
  refreshKeySel();
  renderPill();
  if (view === 'config') renderConfig();
  if (view === 'home') renderHome();
}

function refreshKeySel() {
  const k = providers[$('provider').value].keys;
  const s = $('keySel');
  s.replaceChildren();
  if (!k.names.length) s.add(new Option('sin keys', ''));
  k.names.forEach(n => s.add(new Option('🔑 ' + n, n)));
  s.value = k.active;
}
$('keySel').onchange = async () => {
  if (!$('keySel').value) return;
  await api.useKey($('provider').value, $('keySel').value);
  await refreshProviders();
  loadModels();
};

function lockModel(lock) {
  const i = $('model');
  i.readOnly = lock;
  i.classList.toggle('locked', lock);
  i.placeholder = lock ? 'elige un modelo de la lista' : 'escribe el modelo';
}
const fmtMs = ms => (ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(1) + ' s');
function fillList(models, label) {
  const items = models.map(m => (typeof m === 'string' ? { model: m } : m));
  const l = $('modelList');
  l.replaceChildren();
  l.add(new Option(label || (items.length ? items.length + ' modelos' : 'sin modelos'), ''));
  items.forEach(x => l.add(new Option(x.ms ? x.model + ' · ' + fmtMs(x.ms) : x.model, x.model)));
  l.value = items.some(x => x.model === $('model').value) ? $('model').value : '';
  lockModel(items.length > 0);
}
$('modelList').onchange = () => { if ($('modelList').value) { $('model').value = $('modelList').value; renderPill(); } };
$('model').oninput = renderPill;
$('effort').onchange = () => store.set('effort', $('effort').value);

function syncProvider() {
  const id = $('provider').value;
  const p = providers[id];
  store.set('provider', id);
  fillList(p.models);
  $('model').value = p.models[0] || '';
  $('effort').disabled = !p.reasoning;
  $('customUrl').hidden = id !== 'custom';
  refreshKeySel();
  renderPill();
  loadModels();
}
let modelSeq = 0, probeSeq = 0;
api.onModels(d => {
  if (d.provider === $('provider').value && probeSeq === modelSeq) fillList(d.models, 'Verificando… ' + d.models.length + ' funcionan');
});
async function loadModels(force) {
  const id = $('provider').value;
  if (!providers[id].hasKey) return;
  const seq = ++modelSeq, ck = id + '|' + $('customUrl').value.trim();
  const r = await api.models(id, $('customUrl').value.trim());
  if (seq !== modelSeq || id !== $('provider').value) return;
  if (r.error) return addMsg('err', 'No se pudo listar modelos: ' + r.error);
  const cache = store.get('okModels3', {}), hit = cache[ck];
  if (force !== true && hit && Date.now() - hit.t < 6 * 3600e3) {
    const ok = hit.list.filter(x => r.models.includes(x.model));
    if (ok.length) return fillList(ok, ok.length + ' modelos que funcionan');
  }
  fillList([], 'Verificando ' + r.models.length + ' modelos…');
  probeSeq = seq;
  const w = await api.working(id, r.models, $('customUrl').value.trim());
  if (seq !== modelSeq || id !== $('provider').value) return;
  if (w.error || !w.models.length) return fillList(r.models);
  cache[ck] = { t: Date.now(), list: w.models };
  store.set('okModels3', cache);
  fillList(w.models, w.models.length + ' modelos que funcionan (más rápido primero)');
}
$('refreshModels').onclick = () => loadModels(true);
$('speedBtn').onclick = async () => {
  const id = $('provider').value;
  const list = [...$('modelList').options].map(o => o.value).filter(Boolean);
  const box = $('speedBox');
  if (!list.length) return;
  box.hidden = false;
  box.replaceChildren(h('div', 'dim', 'Midiendo ' + Math.min(list.length, 8) + ' modelos…'));
  const r = await api.speed(id, list, $('customUrl').value.trim());
  box.replaceChildren();
  if (r.error) return box.append(h('div', 'dim', r.error));
  lastSpeed = { provider: id, results: r.results.map(x => ({ ...x })) };
  renderPill();
  r.results.sort((a, b) => (a.ms ?? 1e9) - (b.ms ?? 1e9)).forEach(x => {
    const row = h('div', 'srow');
    row.append(h('span', 'sm', x.model), h('span', 'sv', x.error ? 'error ' + x.error : x.ms + ' ms' + (x.tps ? ' · ' + x.tps + ' tok/s' : '')));
    if (!x.error) row.onclick = () => { $('model').value = x.model; renderPill(); };
    box.append(row);
  });
};
$('customUrl').onchange = () => { store.set('customUrl', $('customUrl').value.trim()); loadModels(); };
$('provider').onchange = syncProvider;
