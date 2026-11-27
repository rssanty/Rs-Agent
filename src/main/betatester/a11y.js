'use strict';
// Accesibilidad. audit, active y countFocusable se ejecutan DENTRO de la página (vía CDP): deben ser autocontenidas.

function audit() {
  const issues = [], seen = new Set();
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  const sel = el => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    else if (typeof el.className === 'string' && el.className.trim()) s += '.' + el.className.trim().split(/\s+/)[0];
    const t = clean(el.innerText || el.getAttribute('aria-label') || el.alt || '').slice(0, 30);
    return t ? s + ' "' + t + '"' : s;
  };
  const add = (type, el, msg) => {
    const k = type + (el ? sel(el) : msg);
    if (issues.length < 80 && !seen.has(k)) { seen.add(k); issues.push({ type, el: el ? sel(el) : '', msg }); }
  };
  const hidden = el => {
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    return cs.display === 'none' || cs.visibility === 'hidden' || (r.width === 0 && r.height === 0) || !!el.closest('[aria-hidden="true"]');
  };
  const name = el => clean(el.getAttribute('aria-label') || (el.getAttribute('aria-labelledby') && (document.getElementById(el.getAttribute('aria-labelledby')) || {}).innerText) || el.innerText || el.value || el.title || (el.querySelector('img[alt]') && el.querySelector('img[alt]').alt) || (el.querySelector('svg title') && el.querySelector('svg title').textContent));

  if (!document.documentElement.lang) add('idioma', null, 'El <html> no tiene atributo lang.');
  if (!clean(document.title)) add('título', null, 'La página no tiene <title>.');

  document.querySelectorAll('img').forEach(i => { if (!i.hasAttribute('alt') && i.getAttribute('role') !== 'presentation' && !hidden(i)) add('imagen sin alt', i, 'Falta el atributo alt.'); });

  document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]),select,textarea').forEach(el => {
    if (hidden(el)) return;
    const id = el.id, labelled = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.title || (id && document.querySelector('label[for="' + id.replace(/"/g, '') + '"]')) || el.closest('label');
    if (!labelled) add(el.placeholder ? 'campo solo con placeholder' : 'campo sin etiqueta', el, el.placeholder ? 'El placeholder no sustituye a una etiqueta.' : 'No tiene label, aria-label ni title.');
  });

  document.querySelectorAll('button,a[href],[role=button],[role=link],input[type=submit],input[type=button]').forEach(el => {
    if (!hidden(el) && !name(el)) add('control sin nombre', el, 'Botón o enlace sin texto accesible (icono sin aria-label).');
  });

  document.querySelectorAll('[tabindex]').forEach(el => { if (Number(el.getAttribute('tabindex')) > 0) add('tabindex positivo', el, 'Altera el orden natural del teclado.'); });

  const hs = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(h => !hidden(h));
  if (!hs.some(h => h.tagName === 'H1')) add('encabezados', null, 'No hay ningún <h1>.');
  let last = 0;
  hs.forEach(h => { const n = Number(h.tagName[1]); if (last && n > last + 1) add('encabezados', h, 'Salta de h' + last + ' a h' + n + '.'); last = n; });

  const ids = new Map();
  document.querySelectorAll('[id]').forEach(e => ids.set(e.id, (ids.get(e.id) || 0) + 1));
  ids.forEach((n, id) => { if (n > 1) add('id duplicado', null, '#' + id + ' aparece ' + n + ' veces.'); });

  const parse = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const mix = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const bgOf = el => {
    const chain = [];
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.backgroundImage !== 'none') return null;
      const c = parse(cs.backgroundColor);
      if (c && c.a > 0) { chain.push(c); if (c.a >= 1) break; }
    }
    let bg = { r: 255, g: 255, b: 255, a: 1 };
    for (let i = chain.length - 1; i >= 0; i--) bg = mix(chain[i], bg);
    return bg;
  };
  let checked = 0, low = 0;
  const done = new Set();
  const w = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
  while (w.nextNode() && checked < 400) {
    const n = w.currentNode, el = n.parentElement;
    if (!el || done.has(el) || !clean(n.textContent) || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(el.tagName) || hidden(el)) continue;
    done.add(el);
    const cs = getComputedStyle(el), fg = parse(cs.color), bg = bgOf(el);
    if (!fg || !bg) continue;
    checked++;
    const f = mix(fg, bg), l1 = lum(f), l2 = lum(bg), ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const px = parseFloat(cs.fontSize), big = px >= 24 || (px >= 18.66 && Number(cs.fontWeight) >= 700), need = big ? 3 : 4.5;
    if (ratio < need) { low++; add('contraste bajo', el, 'Contraste ' + ratio.toFixed(2) + ':1 (mínimo ' + need + ':1).'); }
  }
  return { issues, checked, low, total: issues.length };
}

function active() {
  const e = document.activeElement;
  if (!e || e === document.body || e === document.documentElement) return null;
  const cs = getComputedStyle(e), r = e.getBoundingClientRect();
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  let n = e.tagName.toLowerCase();
  if (e.id) n += '#' + e.id;
  const t = clean(e.getAttribute('aria-label') || e.innerText || e.value || e.placeholder || e.title || '').slice(0, 30);
  return { name: t ? n + ' "' + t + '"' : n, focusRing: (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (!!cs.boxShadow && cs.boxShadow !== 'none'), inView: r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth };
}

function countFocusable() {
  return [...document.querySelectorAll('a[href],button:not([disabled]),input:not([type=hidden]):not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter(el => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; }).length;
}

function format(res, kb) {
  const L = ['Accesibilidad:'];
  if (!res.issues.length) L.push(`- Sin problemas detectados (${res.checked} textos revisados de contraste).`);
  else {
    const by = {};
    for (const i of res.issues) (by[i.type] = by[i.type] || []).push(i);
    L.push(`- ${res.issues.length} problema(s) en ${Object.keys(by).length} categoría(s) (${res.checked} textos revisados de contraste):`);
    for (const [t, l] of Object.entries(by)) {
      L.push(`  · ${t}: ${l.length}`);
      for (const i of l.slice(0, 4)) L.push(`      ${i.el ? i.el + ' — ' : ''}${i.msg}`);
      if (l.length > 4) L.push(`      … y ${l.length - 4} más`);
    }
  }
  if (kb) {
    L.push('', 'Navegación con teclado (Tab):');
    L.push(`- Elementos enfocables: ${kb.total} · alcanzados con Tab: ${kb.seq.length}${kb.seq.length < kb.total ? ' (hay elementos a los que no se llega con el teclado)' : ''}`);
    if (kb.trap) L.push(`- Posible trampa de foco en ${kb.trap}: el foco no avanza.`);
    const noRing = kb.seq.filter(s => !s.focusRing);
    if (noRing.length) L.push(`- Sin indicador de foco visible (${noRing.length}): ` + noRing.slice(0, 5).map(s => s.name).join(', ') + (noRing.length > 5 ? '…' : ''));
    const off = kb.seq.filter(s => !s.inView);
    if (off.length) L.push(`- Foco fuera de la pantalla (${off.length}): ` + off.slice(0, 3).map(s => s.name).join(', '));
    L.push('- Orden: ' + kb.seq.slice(0, 12).map(s => s.name).join(' → ') + (kb.seq.length > 12 ? ' …' : ''));
  }
  return L.join('\n');
}

module.exports = { audit, active, countFocusable, format };
