'use strict';
// Guiones repetibles: graba el recorrido del Betatester y lo reproduce como prueba de regresión.
const fs = require('fs');
const path = require('path');

let rec = null;
const clean = n => String(n || 'recorrido').replace(/[^\w.-]+/g, '_').slice(0, 60) || 'recorrido';
const dir = root => path.join(root, '.agente', 'scripts');
const rel = (root, f) => path.relative(root, f).split(path.sep).join('/');

const recording = () => !!rec;
const add = step => { if (rec) rec.steps.push(step); };

function list(root) {
  try { return fs.readdirSync(dir(root)).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)); } catch { return []; }
}

function load(root, name) {
  const f = path.join(dir(root), clean(name) + '.json');
  if (!fs.existsSync(f)) { const l = list(root); throw new Error(`No existe el guion "${name}".` + (l.length ? ' Disponibles: ' + l.join(', ') : ' Aún no hay guiones grabados.')); }
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  if (!j || !Array.isArray(j.steps)) throw new Error('Guion inválido: ' + name);
  return j.steps;
}

function control(a, root) {
  const act = a.action || 'status';
  if (act === 'start') {
    rec = { name: clean(a.name), steps: [] };
    return `Grabando "${rec.name}". Lo que hagas con test_* (abrir, clics, texto, esperas…) se guarda. Usa test_wait con text para dejar comprobaciones. Termina con test_record action stop.`;
  }
  if (act === 'stop') {
    if (!rec) throw new Error('No hay ninguna grabación activa.');
    const r = rec; rec = null;
    fs.mkdirSync(dir(root), { recursive: true });
    const f = path.join(dir(root), r.name + '.json');
    fs.writeFileSync(f, JSON.stringify({ name: r.name, created: new Date().toISOString(), steps: r.steps }, null, 2));
    return `Guion guardado en ${rel(root, f)} (${r.steps.length} pasos). Reprodúcelo con test_replay name "${r.name}" para repetir la prueba.`;
  }
  if (act === 'list') { const l = list(root); return l.length ? 'Guiones: ' + l.join(', ') : 'No hay guiones grabados.'; }
  return rec ? `Grabando "${rec.name}": ${rec.steps.length} pasos hasta ahora.` : 'No hay grabación activa.';
}

module.exports = { recording, add, load, list, control };
