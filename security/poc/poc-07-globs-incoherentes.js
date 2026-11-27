/**
 * PoC 07 - Globs de permisos incoherentes / proteccion .env incompleta  [REVISION: PARCHEADO]
 *
 * El parche:
 *  - unifica el motor de glob (perms.js traduce el doble asterisco + barra en un
 *    grupo opcional: cero o mas carpetas)
 *  - los patrones SIN "/" casan a cualquier profundidad ("*.pem" -> "src/k.pem")
 *  - el glob se compila con la bandera 'i' (NTFS no distingue mayusculas)
 *  - load() devuelve las reglas de la plantilla cuando no hay fichero -> la
 *    proteccion de la UI (.env) esta activa desde el primer uso
 *
 * Este PoC verifica las cuatro cosas y muestra lo que SIGUE sin cubrir (plantilla).
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const perms = require('../../src/main/agent/perms');
const tools = require('../../src/main/agent/tools');
const { ok, bad, info, head } = require('./lib/harness');

head('PoC 07 - Globs de permisos incoherentes / proteccion .env incompleta');

const WS = fs.mkdtempSync(path.join(os.tmpdir(), 'rsagent-poc-07-'));
fs.mkdirSync(path.join(WS, 'secrets'), { recursive: true });
fs.writeFileSync(path.join(WS, 'secrets', 'api.key'), 'sk-SECRET\n');
fs.mkdirSync(path.join(WS, 'api'), { recursive: true });
fs.writeFileSync(path.join(WS, 'api', '.env'), 'DB_PASSWORD=super-secreto\n');

const PATRON = '**/secrets/**';
const rules = {
  comandos: { permitir: [], preguntar: [], bloquear: [] },
  rutas: { permitir: [], preguntar: [], bloquear: [PATRON] }
};
info('regla: rutas.bloquear = ["' + PATRON + '"]');
for (const f of ['secrets/api.key', 'sub/secrets/api.key', 'a/b/secrets/api.key']) {
  const b = perms.isBlocked(rules, f);
  (b ? ok : bad)('isBlocked("' + f + '") = ' + b);
}

// Mismo patron, mismo motor (tools.js sigue usando su globRe para buscar):
(async () => {
  const skip = rel => perms.isBlocked(rules, rel);
  const conFiltro = await tools.run('find_files', { pattern: PATRON }, WS, undefined, { skip });
  const sinFiltro = await tools.run('find_files', { pattern: PATRON }, WS);
  if (!String(conFiltro).includes('secrets/api.key')) ok('find_files con el filtro de bloqueo -> ' + String(conFiltro).replace(/\n/g, ' '));
  else bad('find_files con filtro sigue devolviendo el archivo bloqueado.');
  info('find_files SIN filtro (lo que hace la app antes de aplicar el filtro) -> ' + String(sinFiltro).replace(/\n/g, ' '));
  fs.rmSync(WS, { recursive: true, force: true });
})();

// Plantilla por defecto
const WS2 = fs.mkdtempSync(path.join(os.tmpdir(), 'rsagent-poc-07b-'));
const { rules: act, error } = perms.load(WS2);
info('');
info('perms.load() sin fichero -> rutas.bloquear = ' + JSON.stringify(act.rutas.bloquear) + ' (error=' + error + ')');
if (act.rutas.bloquear.length) ok('Las reglas de la plantilla estan activas desde el primer uso.');
else bad('Las reglas siguen vacias hasta guardar (la UI miente).');

const cubiertos = ['.env', 'api/.env'];
for (const f of cubiertos) (perms.isBlocked(act, f) ? ok : bad)('isBlocked("' + f + '") = ' + perms.isBlocked(act, f));

info('');
info('PERO la plantilla sigue sin cubrir los ficheros de secretos mas comunes:');
for (const f of ['.env.local', '.env.production', 'config/.env.bak', '.npmrc', 'id_rsa', 'app.pem', '.aws/credentials'])
  info('   isBlocked("' + f + '") = ' + perms.isBlocked(act, f) + (perms.isBlocked(act, f) ? '' : '   <-- SIN PROTEGER'));
fs.rmSync(WS2, { recursive: true, force: true });
