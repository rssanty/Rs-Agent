// Traducción de la interfaz (español ↔ inglés) sin tocar cada pantalla: cambia textos y atributos
// que coinciden exactamente con el diccionario, y vigila los cambios del DOM para traducir lo que se cree después.
const I18N = (() => {
  const ATTRS = ['placeholder', 'title', 'aria-label'];
  const textRec = new WeakMap(); // nodo de texto → { src, out }
  const attrRec = new WeakMap(); // elemento → { atributo: { src, out } }
  let lang = 'es', observer = null, busy = false;

  const dict = () => (typeof I18N_EN !== 'undefined' ? I18N_EN : {});
  const detect = () => {
    const s = (typeof store !== 'undefined' && store.get('lang', 'auto')) || 'auto';
    if (s === 'es' || s === 'en') return s;
    return /^es/i.test(navigator.language || 'es') ? 'es' : 'en';
  };

  // Traduce conservando los espacios de los extremos.
  function tr(s, to) {
    if (to !== 'en') return s;
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
    const en = Object.prototype.hasOwnProperty.call(dict(), m[2]) ? dict()[m[2]] : null;
    return en == null ? s : m[1] + en + m[3];
  }

  function doText(n) {
    let rec = textRec.get(n);
    if (!rec || n.nodeValue !== rec.out) rec = { src: n.nodeValue, out: n.nodeValue }; // texto nuevo puesto por la app
    const out = tr(rec.src, lang);
    if (n.nodeValue !== out) n.nodeValue = out;
    rec.out = out;
    textRec.set(n, rec);
  }

  function doAttrs(el) {
    let recs = attrRec.get(el);
    for (const a of ATTRS) {
      if (!el.hasAttribute(a)) continue;
      const cur = el.getAttribute(a);
      if (!recs) { recs = {}; attrRec.set(el, recs); }
      let r = recs[a];
      if (!r || cur !== r.out) r = { src: cur, out: cur };
      const out = tr(r.src, lang);
      if (cur !== out) el.setAttribute(a, out);
      r.out = out;
      recs[a] = r;
    }
  }

  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) return doText(root);
    if (root.nodeType !== 1) return;
    if (/^(SCRIPT|STYLE)$/.test(root.tagName)) return;
    doAttrs(root); // también el placeholder y el título de campos de texto
    if (/^(TEXTAREA|CODE|PRE)$/.test(root.tagName)) return; // su contenido es del usuario, no de la interfaz
    for (const c of root.childNodes) walk(c);
  }

  function run(fn) { busy = true; try { fn(); } finally { busy = false; } }

  function apply() {
    lang = detect();
    document.documentElement.lang = lang;
    run(() => { walk(document.body); });
    if (!observer) {
      observer = new MutationObserver(list => {
        if (busy || lang !== 'en') return;
        run(() => {
          for (const m of list) {
            if (m.type === 'childList') m.addedNodes.forEach(walk);
            else if (m.type === 'characterData') doText(m.target);
            else if (m.type === 'attributes') doAttrs(m.target);
          }
        });
        observer.takeRecords();
      });
      observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    }
  }

  const t = s => tr(s, lang);
  return { apply, t, tr, get lang() { return lang; } };
})();
