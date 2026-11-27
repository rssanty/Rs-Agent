// Ajustes: fondo, aspecto y proyectos.
const BG_DEF = { src: 'none', url: '', opacity: 100, blur: 0, dim: 0, fit: 'cover' };
let bgData = null;
const bgCfg = () => ({ ...BG_DEF, ...store.get('bg', {}) });
async function applyBg() {
  const c = bgCfg(), layer = $('bgLayer');
  let img = null;
  if (c.src === 'file') { if (bgData === null) bgData = (await api.bgGet()) || ''; img = bgData || null; }
  else if (c.src === 'url' && /^https:\/\//i.test(c.url)) img = c.url;
  document.body.classList.toggle('hasBg', !!img);
  layer.style.backgroundImage = img ? 'url("' + img.replace(/"/g, '%22') + '")' : 'none';
  layer.style.backgroundSize = c.fit === 'tile' ? 'auto' : c.fit;
  layer.style.backgroundRepeat = c.fit === 'tile' ? 'repeat' : 'no-repeat';
  layer.style.opacity = c.opacity / 100;
  layer.style.filter = c.blur ? 'blur(' + c.blur + 'px)' : 'none';
  layer.style.transform = c.blur ? 'scale(1.08)' : 'none';
  $('bgDim').style.opacity = c.dim / 100;
  return !!img;
}
function bgSet(patch) { store.set('bg', { ...bgCfg(), ...patch }); return applyBg(); }
function testImg(url) {
  return new Promise(res => { const i = new Image(); i.onload = () => res(true); i.onerror = () => res(false); i.src = url; });
}
function sliderRow(title, desc, key, min, max, unit) {
  const wrap = h('div', 'bgctl'), inp = h('input'), val = h('span', 'bgval');
  inp.type = 'range'; inp.min = min; inp.max = max; inp.step = 1;
  inp.value = bgCfg()[key];
  inp.setAttribute('aria-label', title);
  val.textContent = inp.value + unit;
  inp.oninput = () => { val.textContent = inp.value + unit; bgSet({ [key]: Number(inp.value) }); };
  wrap.append(inp, val);
  return setRow(title, desc, wrap);
}
function cfgBackground(p) {
  const c = bgCfg();
  const prev = h('div', 'bgprev');
  const refreshPrev = () => { prev.style.backgroundImage = $('bgLayer').style.backgroundImage; prev.classList.toggle('empty', !document.body.classList.contains('hasBg')); };
  refreshPrev();
  const msg = h('p', 'bgmsg');
  const say = (t, bad) => { msg.textContent = t; msg.classList.toggle('bad', !!bad); };
  const pick = h('button', 'btn', 'Elegir imagen…');
  pick.onclick = async () => {
    const r = await api.bgPick();
    if (r.canceled) return;
    if (r.error) return say(r.error, true);
    bgData = r.dataUrl;
    await bgSet({ src: 'file' });
    renderConfig();
  };
  const clear = h('button', 'btn', 'Quitar fondo');
  clear.onclick = async () => { await api.bgClear(); bgData = null; await bgSet({ src: 'none', url: '' }); renderConfig(); };
  const acts = h('div', 'bgctl');
  acts.append(prev, pick, clear);
  p.append(setRow('Fondo', 'Una imagen de tu equipo o de internet detrás de la interfaz.', acts));
  const url = h('input');
  url.type = 'url';
  url.placeholder = 'https://…/imagen.jpg';
  url.value = c.src === 'url' ? c.url : '';
  url.style.width = '260px';
  url.setAttribute('aria-label', 'URL de la imagen');
  const apply = h('button', 'btn', 'Usar URL');
  apply.onclick = async () => {
    const v = url.value.trim();
    if (!/^https:\/\//i.test(v)) return say('La dirección debe empezar con https://', true);
    say('Cargando…');
    if (!(await testImg(v))) return say('No se pudo cargar esa imagen. Revisa la dirección.', true);
    await bgSet({ src: 'url', url: v });
    say('');
    refreshPrev();
  };
  url.onkeydown = e => { if (e.key === 'Enter') apply.click(); };
  const uw = h('div', 'bgctl');
  uw.append(url, apply);
  p.append(setRow('Desde una URL', 'Enlace directo a una imagen (https).', uw), msg);
  p.append(
    sliderRow('Opacidad', 'Qué tan visible es la imagen.', 'opacity', 5, 100, '%'),
    sliderRow('Desenfoque', 'Suaviza la imagen para que el texto se lea mejor.', 'blur', 0, 24, ' px'),
    sliderRow('Velo', 'Mezcla la imagen con el color del tema.', 'dim', 0, 80, '%')
  );
  const fit = h('select');
  [['cover', 'Cubrir'], ['contain', 'Contener'], ['tile', 'Mosaico']].forEach(([v, l]) => fit.add(new Option(l, v)));
  fit.value = c.fit;
  fit.style.width = '180px';
  fit.setAttribute('aria-label', 'Ajuste de la imagen');
  fit.onchange = () => bgSet({ fit: fit.value });
  p.append(setRow('Ajuste', 'Cómo se acomoda la imagen en la ventana.', fit));
  const reset = h('button', 'btn', 'Restablecer ajustes');
  reset.onclick = async () => { await bgSet({ opacity: 100, blur: 0, dim: 0, fit: 'cover' }); renderConfig(); };
  p.append(setRow('Valores', 'Opacidad, desenfoque, velo y ajuste vuelven a su valor inicial.', reset));
}

function cfgLook(p) {
  p.append(h('h1', '', 'Apariencia'), h('p', 'sub', 'Estilo, tema y fondo de la interfaz.'));
  const root = document.documentElement.dataset, grid = h('div', 'stygrid');
  for (const s of STYLES) {
    const b = h('button', 'sty' + (s.id === root.style ? ' on' : ''));
    b.setAttribute('aria-pressed', String(s.id === root.style));
    const pv = h('div', 'pv'), rl = h('div', 'pv-rl'), sd = h('div', 'pv-sd'), mn = h('div', 'pv-mn');
    pv.dataset.style = s.id;
    pv.dataset.theme = root.theme;
    rl.append(h('i'), h('i'), h('i'));
    for (let i = 0; i < 4; i++) sd.append(h('b'));
    mn.append(h('div', 'pv-b1', 'Listo'), h('div', 'pv-b2', 'Sigue'), h('div', 'pv-in'));
    pv.append(rl, sd, mn);
    b.append(pv, h('strong', '', s.name), h('small', '', s.desc));
    b.onclick = () => { setStyle(s.id); renderConfig(); };
    grid.append(b);
  }
  p.append(h('div', 'stytitle', 'Estilo de la app'), h('p', 'stysub', 'Colores, tipografía y bordes. Todos funcionan en claro y oscuro.'), grid);
  const seg = h('div', 'seg');
  seg.style.width = '240px';
  [['light', 'Claro'], ['dark', 'Oscuro']].forEach(([t, l]) => {
    const b = h('button', document.documentElement.dataset.theme === t ? 'on' : '', l);
    b.onclick = () => { setTheme(t); renderConfig(); };
    seg.append(b);
  });
  p.append(setRow('Tema', 'Claro u oscuro.', seg));
  cfgBackground(p);
}

function cfgFolders(p) {
  p.append(h('h1', '', 'Proyectos'), h('p', 'sub', 'Permisos y cambios del proyecto abierto.'));
  const perm = h('button', 'btn', 'Editar permisos');
  perm.onclick = openPerms;
  const undo = h('button', 'btn', 'Deshacer último cambio');
  undo.onclick = doUndo;
  p.append(setRow('Reglas de permisos', 'Se guardan en .agente/permisos.json dentro de la carpeta.', perm), setRow('Deshacer', 'Revierte el último cambio de archivos del chat de trabajo.', undo));
}
