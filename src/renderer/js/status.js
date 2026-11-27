// Estado del turno: uso de tokens, indicador de pensando, ocupado y sonidos.
const usageByTab = { chat: null, work: null };
const fmtTok = n => (n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n));
function setUsage(u) {
  const el = $('usage');
  if (!u) { el.hidden = true; return; }
  const parts = [];
  if (u.turn) parts.push('Turno ' + (u.turn.est ? '~' : '') + fmtTok(u.turn.input) + '↑ ' + fmtTok(u.turn.output) + '↓');
  parts.push('Total ' + fmtTok(u.total.input) + '↑ ' + fmtTok(u.total.output) + '↓');
  if (u.total.cost != null) parts.push('$' + u.total.cost.toFixed(u.total.cost < 1 ? 4 : 2));
  el.textContent = parts.join(' · ');
  el.title = 'Tokens de entrada (↑) y salida (↓); "~" indica estimación. El costo usa tu tabla de precios en Configuración > Uso y costos.';
  el.hidden = false;
}

let thinkEl = null;
function showThinking() {
  if (thinkEl && thinkEl.isConnected) return;
  thinkEl = h('div', 'thinking');
  const d = h('span', 'dots');
  d.append(h('span'), h('span'), h('span'));
  thinkEl.append(d, h('span', 'shimmer', 'Pensando…'));
  L().append(thinkEl);
  scroll();
}
function hideThinking() { thinkEl?.remove(); thinkEl = null; }
function setBusy(b) {
  busy = b;
  $('send').hidden = b;
  $('stop').hidden = !b;
  if (b) showThinking(); else hideThinking();
}

let actx = null;
const SFX = {
  send: [[660, 0, .06]],
  read: [[880, 0, .035]],
  ok: [[523, 0, .07], [784, .07, .1]],
  run: [[440, 0, .05], [587, .06, .09]],
  del: [[392, 0, .09], [262, .09, .15]],
  ask: [[660, 0, .09], [660, .15, .09]],
  err: [[220, 0, .13, 'square'], [165, .15, .2, 'square']],
  done: [[523, 0, .1], [659, .1, .1], [784, .2, .2]],
  tutStart: [[392, 0, .12], [523, .1, .12], [659, .2, .12], [784, .3, .32]],
  tutNext: [[587, 0, .06], [880, .05, .1]],
  tutBack: [[587, 0, .06], [440, .05, .1]],
  tutDone: [[523, 0, .1], [659, .1, .1], [784, .2, .1], [1047, .3, .4]]
};
function sfx(name) {
  if (!store.get('sound', true)) return;
  try {
    actx ||= new AudioContext();
    if (actx.state === 'suspended') actx.resume();
    const t0 = actx.currentTime;
    for (const [f, s, d, type] of SFX[name]) {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = type || 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + s);
      g.gain.linearRampToValueAtTime(type ? 0.035 : 0.06, t0 + s + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + s + d);
      o.connect(g).connect(actx.destination);
      o.start(t0 + s);
      o.stop(t0 + s + d + 0.02);
    }
  } catch {}
}
$('send').onclick = send;
$('stop').onclick = () => { api.stop(); if (typeof clearPending === 'function') clearPending(); setTimeout(() => { if (busy) setBusy(false); }, 5000); };
