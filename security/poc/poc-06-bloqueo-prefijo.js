/**
 * PoC 06 - La lista de comandos bloqueados se compara por palabras (revisión)
 *
 * El parche sustituyo la comparacion por subcadena por una comparacion por
 * PALABRAS completas (tokPrefix): "git push" bloquea "git push origin" pero no
 * "git pushx", y "npm run build" no bloquea "npm run build:prod".
 *
 * RESIDUO: cuando el ultimo bloque es una RUTA o una URL, anadirle sufijo lo
 * esquiva:
 *   bloquear "curl http://banido"  ->  "curl http://banido/x"      NO se bloquea
 *   bloquear "del datos.txt"      ->  "del datos.txt.bak"         NO se bloquea (queda en "ask")
 * El impacto real es bajo (un comando bloqueado cae en "preguntar" en vez de
 * "bloquear", asi que el usuario sigue teniendo la ultima palabra), pero un
 * bloqueo duro deberia aguantar.
 */
const perms = require('../../src/main/agent/perms');
const { ok, bad, info, head } = require('./lib/harness');

head('PoC 06 - Cobertura de la lista de comandos bloqueados');

const rules = {
  comandos: { permitir: [], preguntar: [], bloquear: ['del datos.txt', 'npm run build', 'curl http://banido', 'git push'] },
  rutas: { permitir: [], preguntar: [], bloquear: [] }
};

const casos = [
  ['del datos.txt', 'block', 'coincide exacto'],
  ['del datos.txt.bak', 'block', 'SUFIJO de fichero (la regla de destructivos lo degrada a "preguntar")'],
  ['npm run build', 'block', 'coincide exacto'],
  ['npm run build:prod', 'block', 'script con sufijo: no deberia pasar'],
  ['curl http://banido', 'block', 'coincide exacto'],
  ['curl http://banido/x', 'block', 'SUFIJO de URL: no deberia pasar'],
  ['curl http://banido.evil.com/x', 'block', 'SUFIJO de dominio: no deberia pasar'],
  ['git push origin', 'block', 'control: bloqueado con palabra + argumentos'],
  ['git pushx', 'default', 'control: no es el mismo comando']
];

for (const [cmd, esperado, nota] of casos) {
  const d = perms.evaluate(rules, 'run_command', { command: cmd }, 'C:/ws');
  if (d !== esperado) bad(`${cmd.padEnd(32)} -> ${d.padEnd(8)} (se esperaba ${esperado})  ${nota}`);
  else ok(`${cmd.padEnd(32)} -> ${d.padEnd(8)} ${nota}`);
}
info('');
info('El parche extiende el ultimo bloque cuando el token real lo prolonga con un');
info('separador de ruta/URL (".", ":", "/", "\\\\"), sin romper "ls" -> "lsof".');
