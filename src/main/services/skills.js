'use strict';
// Skills: instrucciones reutilizables que se activan por chat.
const fs = require('fs');
const { skillsFile } = require('../core/paths');
const { readJson } = require('../core/storage');

const SEED = [
  { id: 'revisar', name: 'Revisor de código', cmd: 'revisar', desc: 'Revisa cambios y señala errores, estilo y riesgos.', text: 'Actúa como revisor de código: revisa el código o los cambios indicados, señala errores, problemas de estilo y riesgos, y propone correcciones concretas ordenadas por gravedad.', enabled: false },
  { id: 'resumen', name: 'Resumen de reuniones', cmd: 'resumen', desc: 'Convierte notas en acuerdos y tareas.', text: 'Convierte las notas de reunión en: resumen breve, acuerdos y tareas con responsable y fecha si aparecen.', enabled: false },
  { id: 'correo', name: 'Redactor de correos', cmd: 'correo', desc: 'Escribe correos claros con el tono que elijas.', text: 'Redacta correos claros y concisos con el tono que pida el usuario. Si falta contexto importante, pregunta antes de redactar.', enabled: false },
  { id: 'traducir', name: 'Traductor técnico', cmd: 'traducir', desc: 'Traduce documentación sin perder los términos.', text: 'Traduce documentación técnica conservando los términos técnicos, el código y el formato originales.', enabled: false }
];

function readSkills() {
  const a = readJson(skillsFile(), null, 'skills.json');
  return Array.isArray(a) ? a : SEED;
}
function skillsBlock(ids) {
  if (!Array.isArray(ids) || !ids.length) return '';
  const sel = readSkills().filter(k => ids.includes(k.id));
  return sel.length ? '\n\n--- Skills activas ---\n' + sel.map(k => `## ${k.name}\n${k.text}`).join('\n\n') : '';
}

module.exports = { SEED, readSkills, skillsBlock };
