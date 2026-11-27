// Panel de resultados (herramientas MCP y futuras) y enrutado de acciones.
let turnMcp = [], rpToken = 0, rpUrls = [], mvReady = null, thumbHook = null;
const linkify = text => {
  const box = h('div', 'mrtext');
  String(text).split(/(https?:\/\/[^\s"'<>)\]]+)/).forEach((part, i) => {
    if (i % 2) {
      const a = h('a', '', part);
      a.href = part;
      a.onclick = e => { e.preventDefault(); api.openUrl(part); };
      box.append(a);
    } else if (part) box.append(document.createTextNode(part));
  });
  return box;
};
function resNode(v, depth = 0, key = '') {
  if (v && typeof v === 'object' && depth < 5) {
    const arr = Array.isArray(v);
    const box = h('div', arr ? 'rl' : 'ro');
    const ents = arr ? v.slice(0, 50).map(x => [null, x]) : Object.entries(v);
    for (const [k, x] of ents) {
      if (x === null || x === '' || (Array.isArray(x) && !x.length)) continue;
      const row = h('div', arr ? 'ri' : 'rk');
      if (k !== null) row.append(h('span', 'rkey', k.replace(/_/g, ' ') + ': '));
      row.append(resNode(x, depth + 1, k || ''));
      box.append(row);
    }
    if (arr && v.length > 50) box.append(h('div', 'dim', '… y ' + (v.length - 50) + ' más'));
    return box;
  }
  if (typeof v === 'boolean') return h('span', '', v ? 'Sí' : 'No');
  if (typeof v === 'number' && /(_at|date|time|fecha)$/i.test(key) && v > 1e11 && v < 1e14) return h('span', '', new Date(v).toLocaleString('es'));
  return typeof v === 'string' ? linkify(v) : h('span', '', typeof v === 'object' ? JSON.stringify(v) : String(v));
}
const loadMV = () => mvReady || (mvReady = import('../vendor/model-viewer.min.mjs').catch(e => { mvReady = null; throw e; }));
const pathOf = u => { try { return new URL(u).pathname; } catch { return ''; } };
const fname = u => { const n = pathOf(u).split('/').pop() || 'modelo.glb'; try { return decodeURIComponent(n); } catch { return n; } };
function urlsIn(v, out, depth = 0) {
  if (typeof v === 'string') { for (const m of v.matchAll(/https?:\/\/[^\s"'<>\\)\]]+/g)) out.add(m[0].replace(/[.,;]+$/, '')); }
  else if (v && typeof v === 'object' && depth < 8) for (const x of Object.values(v)) urlsIn(x, out, depth + 1);
  return out;
}
const b64Blob = (b64, type) => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type }); };
async function toPng(blob) {
  if (blob.type === 'image/png') return blob;
  const bm = await createImageBitmap(blob), c = document.createElement('canvas');
  c.width = bm.width; c.height = bm.height;
  c.getContext('2d').drawImage(bm, 0, 0);
  return new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('No se pudo convertir'))), 'image/png'));
}
const extOf = m => ({ 'image/jpeg': 'jpg', 'image/svg+xml': 'svg' }[m] || (String(m).split('/')[1] || 'png'));
// Imagen con botones Copiar y Descargar debajo. src: URL o { data, mime }.
function imgBlock(src, name) {
  const sec = h('div', 'rpsec rpimgbox'), im = document.createElement('img'), bar = h('div', 'rpbar');
  const cp = h('button', 'btn', 'Copiar'), dl = h('button', 'btn', 'Descargar');
  const get = async () => {
    if (typeof src !== 'string') return { blob: b64Blob(src.data, src.mime), mime: src.mime };
    const r = await api.resFetch(src);
    if (r.error) throw new Error(r.error);
    const mime = String(r.type).split(';')[0] || 'image/png';
    return { blob: b64Blob(r.data, mime), mime, data: r.data };
  };
  const flash = (b, t, ok) => { b.textContent = t; setTimeout(() => { b.textContent = b === cp ? 'Copiar' : 'Descargar'; }, ok ? 1500 : 2500); };
  cp.onclick = async () => {
    try { const { blob } = await get(); await navigator.clipboard.write([new ClipboardItem({ 'image/png': toPng(blob) })]); flash(cp, '¡Copiada!', true); }
    catch { flash(cp, 'No se pudo copiar'); }
  };
  dl.onclick = async () => {
    try {
      const { blob, mime, data } = await get();
      const r = await api.resSave(name + (/\.\w{2,4}$/.test(name) ? '' : '.' + extOf(mime)), data || (typeof src === 'string' ? '' : src.data) || await new Promise(ok => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(',')[1]); f.readAsDataURL(blob); }));
      if (r.error) throw new Error(r.error);
      if (!r.canceled) flash(dl, '¡Guardada!', true);
    } catch { flash(dl, 'No se pudo guardar'); }
  };
  im.className = 'rpimg';
  im.alt = name;
  if (typeof src === 'string') { im.src = src; im.onclick = () => api.openUrl(src); im.onerror = () => sec.remove(); }
  else { im.src = 'data:' + src.mime + ';base64,' + src.data; im.style.cursor = 'default'; }
  bar.append(cp, dl);
  sec.append(im, bar);
  if (thumbHook) thumbHook(im.src);
  return sec;
}
// El servicio de imágenes pone su logo en la franja inferior: se pide un 7 % más de alto y se recorta esa franja.
async function cropData(b64, mime) {
  const bm = await createImageBitmap(b64Blob(b64, mime || 'image/png'));
  const hh = Math.round(bm.height * 0.93), c = document.createElement('canvas');
  c.width = bm.width; c.height = hh;
  c.getContext('2d').drawImage(bm, 0, 0, bm.width, hh, 0, 0, bm.width, hh);
  return { data: c.toDataURL('image/png').split(',')[1], mime: 'image/png' };
}
function closeResPanel() {
  rpToken++;
  rpUrls.forEach(u => URL.revokeObjectURL(u));
  rpUrls = [];
  $('resPanel').hidden = true;
  $('rpBody').replaceChildren();
}
$('rpClose').onclick = closeResPanel;
async function mountModel(box, url, tok) {
  try {
    const [r] = await Promise.all([api.resFetch(url), loadMV()]);
    if (tok !== rpToken) return;
    if (r.error) throw new Error(r.error);
    const bin = atob(r.data), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const burl = URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' }));
    rpUrls.push(burl);
    const mv = document.createElement('model-viewer');
    mv.className = 'rpmodel';
    mv.setAttribute('src', burl);
    mv.setAttribute('alt', fname(url));
    mv.setAttribute('camera-controls', '');
    mv.setAttribute('auto-rotate', '');
    mv.setAttribute('shadow-intensity', '1');
    mv.setAttribute('interaction-prompt', 'none');
    mv.addEventListener('error', () => box.replaceChildren(h('p', 'sub bad', 'No se pudo mostrar el modelo 3D.')));
    box.className = '';
    box.replaceChildren(mv);
  } catch (e) {
    if (tok === rpToken) { box.className = ''; box.replaceChildren(h('p', 'sub bad', 'No se pudo cargar el modelo 3D: ' + e.message)); }
  }
}
function showMcpPanel(saved) {
  const items = saved || turnMcp;
  if (!saved) turnMcp = [];
  if (!items.length) return;
  closeResPanel();
  const tok = rpToken, urls = new Set(), embedded = [];
  let thumbUrl = null, thumbSet = null;
  thumbHook = saved ? null : src => { if (!thumbUrl) { thumbUrl = src; if (thumbSet) thumbSet(src); thumbHook = null; } };
  let detail = null;
  for (const it of items) {
    const t = String(it.text || '');
    if (!t.trim() || t === '(sin contenido)') continue;
    for (const m of t.matchAll(/img:(i\d+)\]/g)) embedded.push(m[1]);
    let v;
    try { v = JSON.parse(t); } catch { v = t; }
    urlsIn(v, urls);
    const obj = !!v && typeof v === 'object';
    if (obj || !detail || !(detail.v && typeof detail.v === 'object')) detail = { v };
  }
  const all = [...urls];
  const models = all.filter(u => /\.glb$/i.test(pathOf(u))).slice(0, 3);
  const isImg = u => /\.(png|jpe?g|webp|gif|svg)$/i.test(pathOf(u)) || /^https:\/\/image\.pollinations\.ai\/prompt\//i.test(u);
  const imgs = all.filter(isImg).slice(0, 6);
  const links = all.filter(u => !models.includes(u) && !imgs.includes(u)).slice(0, 8);
  const body = $('rpBody');
  for (const u of models) {
    const sec = h('div', 'rpsec'), box = h('div', 'rpload', 'Cargando modelo 3D…');
    const open = h('button', 'btn', 'Abrir en el navegador');
    open.onclick = () => api.openUrl(u);
    sec.append(h('div', 'rplabel', fname(u)), box, open);
    body.append(sec);
    mountModel(box, u, tok);
  }
  for (const id of embedded) {
    api.resImg(id).then(r => { if (tok === rpToken && !r.error) (r.crop ? cropData(r.data, r.mime) : Promise.resolve(r)).then(src => { if (tok === rpToken) body.prepend(imgBlock(src, 'imagen-' + id)); }).catch(() => {}); if (!r.error) $('resPanel').hidden = false; });
  }
  for (const u of imgs) body.append(imgBlock(u, fname(u)));
  if (links.length) {
    const box = h('div', 'rplinks');
    for (const u of links) {
      const a = h('a', '', u);
      a.href = u;
      a.onclick = e => { e.preventDefault(); api.openUrl(u); };
      box.append(a);
    }
    body.append(box);
  }
  if (detail && !embedded.length) {
    const d = document.createElement('details');
    d.open = !models.length && !imgs.length;
    d.append(h('summary', '', 'Detalles'), detail.v && typeof detail.v === 'object' ? resNode(detail.v) : linkify(detail.v));
    body.append(d);
  }
  if (!body.childNodes.length && !embedded.length) return;
  if (!saved) {
    const nImg = embedded.length + imgs.length, nMod = models.length;
    const title = nImg ? (nImg > 1 ? nImg + ' imágenes generadas' : 'Imagen generada') : nMod ? 'Modelo 3D' : 'Resultado de la herramienta';
    const card = h('div', 'card rescard'), thumb = h('div', 'rcthumb'), info = h('div', 'rcinfo'), btn = h('button', 'btn primary', 'Ver resultado');
    const fill = src => { const im = document.createElement('img'); im.src = src; im.alt = ''; thumb.replaceChildren(im); };
    thumb.append(icon('spark', 20));
    if (thumbUrl) fill(thumbUrl); else thumbSet = fill;
    info.append(h('span', 'rct', title), h('span', 'rcs', 'Se abre en el panel de la derecha'));
    const open = () => showMcpPanel(items);
    btn.onclick = e => { e.stopPropagation(); open(); };
    card.onclick = open;
    card.append(thumb, info, btn);
    L().append(card);
    scroll();
  }
  $('rpTitle').textContent = 'Resultado';
  $('resPanel').hidden = false;
}
function mcpAct(ev) {
  const parts = String(ev.name).split('__'), server = parts[1] || 'mcp', tool = parts.slice(2).join('__');
  const isM = String(ev.name).startsWith('mcp__'), title = isM ? server + ' › ' + tool : ev.name;
  const argTxt = ev.args && Object.keys(ev.args).length ? JSON.stringify(ev.args) : '';
  let row = null, rstat = null, item = null;
  const ensureItem = () => { if (!item) item = cmdGroup().add(title, argTxt.slice(0, 300)); };
  if (ev.ask) {
    row = h('div', 'card crow act');
    const top = h('div', 'ctop'), info = h('div', 'cinfo');
    rstat = h('span', 'cstat', 'Esperando aprobación');
    if (isM) info.append(h('span', 'dim', server + ' ›'), h('code', 'cmd', tool)); else info.append(h('span', 'dim', 'Herramienta'), h('code', 'cmd', ev.name));
    top.append(info, h('span', 'grow'), rstat, decide(ev, 'Permitir', v => { if (v) { row.remove(); ensureItem(); } else { rstat.className = 'cstat error'; rstat.textContent = 'Rechazado'; } }));
    row.append(top);
    if (argTxt) row.append(h('div', 'csub', argTxt.length > 300 ? argTxt.slice(0, 297) + '…' : argTxt));
    L().append(row);
    scroll();
  } else ensureItem();
  return {
    finish(status, text) {
      if (status === 'denied') { if (rstat) { rstat.className = 'cstat error'; rstat.textContent = 'Rechazado'; } return; }
      ensureItem();
      let t = String(text || '').replace(/^Error: /, '');
      if (status === 'ok') { try { t = JSON.stringify(JSON.parse(t), null, 2); } catch {} }
      item.done(status === 'ok' ? 'ok' : 'bad', status === 'ok' ? 'Listo' : 'Error', t.length > 8000 ? t.slice(0, 8000) + '\n…' : t);
    }
  };
}

const panelTool = n => String(n).startsWith('mcp__') || !(n === 'run_command' || n === 'fetch_url' || FILE_TOOLS[n] || VERBS[n] || String(n).startsWith('test_'));
function makeAct(ev) {
  if (panelTool(ev.name)) return mcpAct(ev);
  if (String(ev.name).startsWith('test_')) return testAct(ev);
  if (ev.name === 'run_command') return cmdAct(ev);
  if (ev.name === 'fetch_url') return webAct(ev);
  if (FILE_TOOLS[ev.name]) return fileAct(ev);
  return miniAct(ev);
}
