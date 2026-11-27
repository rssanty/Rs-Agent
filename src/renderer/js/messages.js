// Mensajes: Markdown ligero, mensajes del usuario (con adjuntos y menciones) y de la IA.
const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+?\*\*)|(__[^_\n]+?__)|(\*[^*\s][^*\n]*?\*)|(\[[^\]\n]+\]\(https?:\/\/[^)\s]+\))|(https?:\/\/[^\s<>"')\]]+)/g;
function mdLink(text, url) {
  const a = h('a', 'mdl', text);
  a.href = url;
  a.title = url;
  a.onclick = e => { e.preventDefault(); if (window.api.openUrl) api.openUrl(url); };
  return a;
}
function mdInline(parent, s) {
  let last = 0, m;
  const re = new RegExp(INLINE.source, 'g');
  while ((m = re.exec(s))) {
    if (m.index > last) parent.append(document.createTextNode(s.slice(last, m.index)));
    const t = m[0];
    if (m[1]) parent.append(h('code', 'ic', t.slice(1, -1)));
    else if (m[2] || m[3]) { const b = h('strong'); mdInline(b, t.slice(2, -2)); parent.append(b); }
    else if (m[4]) { const i = h('em'); mdInline(i, t.slice(1, -1)); parent.append(i); }
    else if (m[5]) { const k = /^\[([^\]]+)\]\((.+)\)$/.exec(t); parent.append(mdLink(k[1], k[2])); }
    else parent.append(mdLink(t, t));
    last = m.index + t.length;
  }
  if (last < s.length) parent.append(document.createTextNode(s.slice(last)));
}
function mdBlocks(text) {
  const box = h('div', 'txt md');
  const lines = text.replace(/\r/g, '').split('\n');
  let para = [], list = null, quote = [];
  const flushPara = () => {
    if (!para.length) return;
    const p = h('p');
    para.forEach((ln, i) => { if (i) p.append(h('br')); mdInline(p, ln); });
    box.append(p);
    para = [];
  };
  const flushQuote = () => {
    if (!quote.length) return;
    const q = h('blockquote');
    quote.forEach((ln, i) => { if (i) q.append(h('br')); mdInline(q, ln); });
    box.append(q);
    quote = [];
  };
  const flushAll = () => { flushPara(); flushQuote(); list = null; };
  for (const ln of lines) {
    let m;
    if (!ln.trim()) { flushAll(); continue; }
    if ((m = /^\s{0,3}(#{1,4})\s+(.*)$/.exec(ln))) { flushAll(); const hd = h('h' + (m[1].length + 2)); mdInline(hd, m[2]); box.append(hd); continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(ln)) { flushAll(); box.append(h('hr')); continue; }
    if ((m = /^\s*>\s?(.*)$/.exec(ln))) { flushPara(); list = null; quote.push(m[1]); continue; }
    const ul = /^\s*[-*•]\s+(.*)$/.exec(ln), ol = /^\s*(\d+)[.)]\s+(.*)$/.exec(ln);
    if (ul || ol) {
      flushPara(); flushQuote();
      const kind = ol ? 'ol' : 'ul';
      if (!list || list.tagName.toLowerCase() !== kind) { list = h(kind); if (ol && ol[1] !== '1') list.start = Number(ol[1]); box.append(list); }
      const li = h('li');
      mdInline(li, ul ? ul[1] : ol[2]);
      list.append(li);
      continue;
    }
    flushQuote(); list = null;
    para.push(ln);
  }
  flushAll();
  return box;
}
function setAi(el, raw) {
  raw = raw.replace(/\[?[^\n]*?\(?https?:\/\/image\.pollinations\.ai\/[^\s)\]]*\)?\]?/g, '').replace(/\n{3,}/g, '\n\n');
  el.replaceChildren();
  raw.split('```').forEach((part, i) => {
    if (i % 2) { const nl = part.indexOf('\n'); el.append(h('pre', 'code', nl >= 0 ? part.slice(nl + 1).replace(/\n$/, '') : part)); }
    else if (part.trim()) el.append(mdBlocks(part.replace(/^\n+|\n+$/g, '')));
  });
}
const MENTION_RE = /(^|\s)(#[\w.:-]+)/g;
// Parte el texto en nodos, resaltando los #menciones que corresponden a una herramienta MCP.
function mentionNodes(text) {
  const names = new Set(mentionList.flatMap(t => [t.mention, t.slug, t.serverKey + '.' + t.slug].map(x => x.toLowerCase())));
  const out = [];
  let last = 0;
  for (const m of text.matchAll(MENTION_RE)) {
    const tag = m[2].replace(/[.,:;]+$/, '');
    if (!names.has(tag.slice(1).toLowerCase().replace(/:/g, '.'))) continue;
    const start = m.index + m[1].length;
    out.push(document.createTextNode(text.slice(last, start)), h('span', 'mention', tag));
    last = start + tag.length;
  }
  out.push(document.createTextNode(text.slice(last)));
  return out;
}
function addUserMsg(text, files) {
  const d = h('div', 'msg user');
  if (files && files.length) {
    const box = h('div', 'atts');
    for (const f of files) {
      if (f.data && f.mime) {
        const im = document.createElement('img');
        im.className = 'attimg';
        im.src = 'data:' + f.mime + ';base64,' + f.data;
        im.alt = f.name;
        im.title = f.name;
        im.onclick = () => im.classList.toggle('big');
        box.append(im);
      } else {
        const c = h('span', 'fcard');
        c.title = f.name;
        c.append(badge(f.name), h('span', '', f.name));
        box.append(c);
      }
    }
    d.append(box);
  }
  if (text) d.append(...mentionNodes(text));
  L().append(d);
  scroll();
  return d;
}
function addMsg(cls, text) {
  const d = h('div', cls === 'note' ? 'note' : 'msg ' + cls);
  if (cls === 'ai') setAi(d, text); else d.textContent = text;
  L().append(d);
  scroll();
  return d;
}
