/**
 * PoC 02 - Bypass del bloqueo de rutas por mayusculas (Windows)  [REVISION: PARCHEADO]
 *
 * El parche: el glob de perms.js se compila con la bandera 'i' (sin distinguir
 * mayusculas) y tools.js aade guard() para aplicar el filtro tambien en read_file
 * y list_dir (defensa en profundidad).
 *
 * Comprobaciones:
 *  1) evaluate() bloquea tanto "secrets/api.key" como "Secrets/api.key".
 *  2) tools.run('read_file') con el filtro skip (como lo llama main.js) lanza error.
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const perms = require('../../src/main/agent/perms');
const tools = require('../../src/main/agent/tools');
const { ok, bad, info, head } = require('./lib/harness');

head('PoC 02 - Bypass del bloqueo de rutas por mayusculas (Windows)');

const WS = fs.mkdtempSync(path.join(os.tmpdir(), 'rsagent-poc-02-'));
fs.mkdirSync(path.join(WS, 'secrets'), { recursive: true });
fs.writeFileSync(path.join(WS, 'secrets', 'api.key'), 'sk-REAL-SECRET-VALUE-1234567890\n');
fs.mkdirSync(path.join(WS, '.agente'), { recursive: true });
fs.writeFileSync(path.join(WS, '.agente', 'permisos.json'), JSON.stringify({
  comandos: { permitir: [], preguntar: [], bloquear: [] },
  rutas: { permitir: [], preguntar: [], bloquear: ['secrets/' + '**'] }
}, null, 2));

const { rules } = perms.load(WS);
const skip = rel => perms.isBlocked(rules, rel);

(async () => {
  for (const v of ['secrets/api.key', 'Secrets/api.key', 'SECRETS/API.KEY', 'secrets/API.key']) {
    const d = perms.evaluate(rules, 'read_file', { path: v }, WS);
    if (d === 'block') ok(`read_file("${v}") -> ${d}`);
    else bad(`read_file("${v}") -> ${d} (deberia ser "block")`);
  }

  // Defensa en profundidad: tools.run con el filtro que pasa main.js
  let lanzo = false;
  try { await tools.run('read_file', { path: 'secrets/api.key' }, WS, undefined, { skip }); }
  catch (e) { lanzo = true; ok('tools.run con skip lanza: ' + e.message); }
  if (!lanzo) bad('tools.run("read_file") todavia lee un archivo bloqueado (falta guard()).');

  fs.rmSync(WS, { recursive: true, force: true });
})();
