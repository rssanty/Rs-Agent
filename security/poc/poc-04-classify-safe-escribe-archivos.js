/**
 * PoC 04 - classify() "safe" => escritura de archivos sin aprobacion  [REVISION: PARCHEADO]
 *
 * El parche endurece readOnlySeg():
 *   find : bloquea ademas -fls, -fprintf, -okdir
 *   sort : bloquea --output y --compress-program (antes solo -o)
 *   git  : bloquea --output, --exec-path, --upload-pack, --pager, --ext-diff,
 *          --textconv, -o y -c/--config (git -c core.pager=... ejecuta codigo)
 *
 * Este PoC comprueba que NINGUN payload de escritura sigue clasificado como "safe"
 * (que es lo que hace que main.js no pida permiso).
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const perms = require('../../src/main/agent/perms');
const { ok, bad, info, head } = require('./lib/harness');

head('PoC 04 - classify() "safe" => escritura de archivos sin aprobacion');

const payloads = [
  'git diff --no-index --output=salida.txt a.txt b.txt',
  'git log --output=salida.txt',
  'git -c core.pager="calc" log',
  'git log --ext-diff',
  'sort --output=salida.txt',
  'sort -o salida.txt',
  'find . -fls salida.txt',
  'find . -fprintf salida.txt %p',
  'cat notas.txt'
];

let fallos = 0;
for (const cmd of payloads) {
  const cls = perms.classify(cmd);
  const needs = !(('default' === 'allow') || false || ('default' === 'default' && cls.safe));
  const escribe = /--output|(-o\s)|-fls|-fprintf/.test(cmd);
  if (escribe && cls.safe) { bad(`SIGUE SIENDO "safe": ${cmd}  -> ${JSON.stringify(cls)}`); fallos++; }
  else ok(`safe=${String(cls.safe).padEnd(5)} needs=${String(needs).padEnd(5)} :: ${cmd}`);
}
info('');
info(fallos ? fallos + ' payload(s) de escritura siguen sin pedir permiso.' : 'Ningun payload de escritura se ejecuta sin permiso.');

// Comprobacion extra: la regla generica de main.js (decision "allow") tampoco debe aplicar.
const rules = { comandos: { permitir: [], preguntar: [], bloquear: [] }, rutas: { permitir: [], preguntar: [], bloquear: [] } };
info('evaluate("git diff --no-index --output=x") = ' + perms.evaluate(rules, 'run_command', { command: 'git diff --no-index --output=x a b' }, 'C:/ws'));
