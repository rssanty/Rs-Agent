'use strict';
// Arranca la interfaz real (index.html + sus scripts) en jsdom con un "api" falso que registra las llamadas.
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const { PROVIDERS } = require('../src/main/agent/providers');

const INDEX = path.join(__dirname, '../src/renderer/index.html');

function providersList(withKey = 'anthropic') {
  return Object.fromEntries(Object.entries(PROVIDERS).map(([k, v]) => [k, { label: v.label, ctx: v.ctx, models: v.models, hasKey: k === withKey, keys: { names: k === withKey ? ['principal'] : [], active: k === withKey ? 'principal' : '' }, reasoning: !!v.reasoning }]));
}

async function boot({ lang = 'es', navLang = 'es-CL', overrides = {}, withKey = 'anthropic', skills = [] } = {}) {
  const calls = [], errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(String(e.message)));
  const results = { providers: providersList(withKey), skills, chats: [], agents: [], userName: { name: 'pc' }, getPrices: {}, getPerms: { reglas: '' }, mcpList: [], mcpTools: [], files: [], tree: [], bgGet: null, models: { models: ['claude-x', 'claude-y'] }, working: { models: ['claude-x'] }, speed: { ms: 120, tps: 40 }, openLogs: '', notifyTest: true, ...overrides };
  const dom = await JSDOM.fromFile(INDEX, {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      const mem = new Map();
      Object.defineProperty(w, 'localStorage', { configurable: true, value: { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), clear: () => mem.clear() } });
      w.localStorage.setItem('rs.tutorialDone', 'true');
      if (lang) w.localStorage.setItem('rs.lang', JSON.stringify(lang));
      w.api = new Proxy({ platform: 'linux' }, {
        get: (t, k) => {
          if (k in t) return t[k];
          return (...a) => { calls.push([String(k), ...a]); const r = results[k]; return typeof k === 'string' && k.startsWith('on') ? undefined : Promise.resolve(typeof r === 'function' ? r(...a) : r === undefined ? null : r); };
        }
      });
      Object.defineProperty(w.navigator, 'language', { configurable: true, value: navLang });
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() {}, addEventListener() {}, removeEventListener() {} }));
      w.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
      w.scrollTo = () => {};
      w.Element.prototype.scrollIntoView = () => {};
      w.HTMLElement.prototype.scrollTo = () => {};
    }
  });
  const w = dom.window;
  await new Promise(r => { if (w.document.readyState === 'complete') r(); else w.addEventListener('load', r); });
  await new Promise(r => setTimeout(r, 120));
  return { w, doc: w.document, calls, errors, results, $: id => w.document.getElementById(id), close: () => w.close() };
}

module.exports = { boot, providersList };
