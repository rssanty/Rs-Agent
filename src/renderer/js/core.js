// Utilidades base: DOM, almacenamiento local, iconos, estado global y tema.
const $ = id => document.getElementById(id);
const store = {
  get: (k, d) => { try { const v = localStorage.getItem('rs.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('rs.' + k, JSON.stringify(v)); } catch {} }
};
const h = (tag, cls = '', text = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

const ICONS = {
  plus: ['M12 5v14M5 12h14'],
  back: ['M19 12H5M11 5l-7 7 7 7'],
  clip: ['M21 11l-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7.5'],
  home: ['M3 11l9-8 9 8', 'M5 10v10h14V10'],
  chat: ['M21 12a8 8 0 0 1-11.5 7.2L3 21l1.8-5.5A8 8 0 1 1 21 12z'],
  spark: ['M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z'],
  folder: ['M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
  gear: ['c:12,12,3', 'M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2'],
  arrow: ['M5 12h14', 'M13 6l6 6-6 6'],
  stop: ['M7 7h10v10H7z'],
  chevron: ['M6 9l6 6 6-6'],
  pin: ['M9 4h6l-1 6 3 3H7l3-3z', 'M12 13v7'],
  pencil: ['M4 20h4L19 9l-4-4L4 16z', 'M13.5 6.5l4 4'],
  trash: ['M4 7h16', 'M10 11v6M14 11v6', 'M6 7l1 13h10l1-13', 'M9 7V4h6v3'],
  list: ['M9 6h11M9 12h11M9 18h11', 'M4 6h.01M4 12h.01M4 18h.01'],
  check: ['M5 12l5 5 9-10'],
  bot: ['M12 3v3', 'M7 8h10a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-5a3 3 0 0 1 3-3z', 'M9 13h.01M15 13h.01']
};
function icon(name, size = 18) {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  for (const [k, v] of Object.entries({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) s.setAttribute(k, v);
  for (const d of ICONS[name]) {
    if (d.startsWith('c:')) {
      const [cx, cy, r] = d.slice(2).split(',');
      const c = document.createElementNS(ns, 'circle');
      c.setAttribute('cx', cx); c.setAttribute('cy', cy); c.setAttribute('r', r);
      s.append(c);
    } else {
      const p = document.createElementNS(ns, 'path');
      p.setAttribute('d', d);
      s.append(p);
    }
  }
  return s;
}

const PROV_COLOR = { general: '#3A4BD8', anthropic: '#C2603E', openai: '#1F8A70', gemini: '#9A66E8', deepseek: '#2B50D8', nvidia: '#76B900', openrouter: '#8A8A86', custom: '#8A8A86' };
const PROV_NAME = { general: 'General', anthropic: 'Claude', openai: 'ChatGPT', gemini: 'Gemini', deepseek: 'DeepSeek', nvidia: 'NVIDIA', openrouter: 'OpenRouter', custom: 'Otro proveedor' };
const dotEl = id => { const d = h('span', 'dot'); d.style.background = PROV_COLOR[id] || '#8A8A86'; return d; };

let providers = {}, view = 'home', tab = 'chat', mode = 'build', busy = false, cur = null, skills = [], recents = [], wsPath = null, cfgSec = 'prov', lastSpeed = null;
const active = new Set(), changed = new Set(), openDirs = new Set(), acts = {};
const ids = { chat: null, work: null };
const L = () => $(tab === 'work' ? 'logWork' : 'logChat');
const scroll = () => { L().scrollTop = L().scrollHeight; };
const norm = p => String(p || '').replace(/\\/g, '/').replace(/^\.\//, '');

function setTheme(t) {
  document.documentElement.dataset.theme = t;
  try { pushNotify(); } catch {}
  store.set('theme', t);
  if (window.api.setTheme) api.setTheme(t);
  document.querySelectorAll('#themeSeg button').forEach(b => b.classList.toggle('on', b.dataset.th === t));
}
document.querySelectorAll('#themeSeg button').forEach(b => b.onclick = () => { setTheme(b.dataset.th); if (view === 'config') renderConfig(); });

// Herramientas MCP mencionables con #nombre (se refresca al arrancar y al cambiar los servidores).
let mentionList = [];
const refreshMentions = async () => { try { mentionList = await api.mcpTools(); } catch { mentionList = []; } return mentionList; };

// Estilos de la app: paleta, tipografía y bordes viven en styles/app.css bajo [data-style].
const STYLES = [
  { id: 'ambar', name: 'Rs Agent', desc: 'Cálido, con tarjetas de cristal. El estilo original.' },
  { id: 'opencode', name: 'OpenCode', desc: 'Monoespaciado, plano y con barras de acento.' },
  { id: 'grafito', name: 'Grafito', desc: 'Grises neutros con un solo acento azul.' },
  { id: 'nord', name: 'Nord', desc: 'Azul pizarra, tono frío y calmado.' }
];
const applyStyle = id => { document.documentElement.dataset.style = STYLES.some(s => s.id === id) ? id : 'ambar'; };
const setStyle = id => { applyStyle(id); store.set('style', document.documentElement.dataset.style); };
applyStyle(store.get('style', 'rs-agent'));
