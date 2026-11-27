/**
 * PoC 01 - key:set sin validacion (main.js:305)  [REVISION: PARCHEADO]
 *
 * El parche anade validacion de provider/name/key:
 *   const validProvider = p => ... hasOwnProperty.call(PROVIDERS, p)
 *   const validName = n => ... /^[\w .@-]{1,60}$/ y no __proto__/constructor/prototype
 *   if (!validProvider(provider) || !validName(name) || typeof key !== 'string' || !key.trim()) return false;
 *
 * Este PoC comprueba que el handler NO escribe providers arbitrarios ni lanza
 * excepciones, y que Object.prototype queda intacto.
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const { loadMain, ok, bad, info, head } = require('./lib/harness');

const ROOT = path.resolve(__dirname, '..', '..');
const TMP = path.join(os.tmpdir(), 'rsagent-poc-01-' + process.pid);

head('PoC 01 - key:set sin validacion (main.js:305)');

const { handlers } = loadMain(path.join(ROOT, 'src', 'main', 'main.js'), TMP);
const setKey = handlers.get('key:set');

let excepciones = 0, aceptados = [];
for (const p of ['__proto__', 'constructor', 'toString', 'valueOf', 'hasOwnProperty', 'mi-proveedor-falso']) {
  let r;
  try { r = setKey({ sender: {} }, p, 'principal', 'sk-fake'); }
  catch (e) { excepciones++; bad(`provider="${p}" -> EXCEPCION NO CONTROLADA: ${e.message}`); continue; }
  if (r === true) aceptados.push(p);
}
if (excepciones) bad('Se launcheron excepciones no controladas.');
else ok('Ningun provider "raro" lanza excepciones.');

const keysFile = path.join(TMP, 'keys.json');
const escrito = fs.existsSync(keysFile) ? Object.keys(JSON.parse(fs.readFileSync(keysFile, 'utf8'))) : [];
if (escrito.some(k => !['anthropic', 'openai', 'gemini', 'deepseek', 'nvidia', 'openrouter', 'custom'].includes(k))) {
  bad('keys.json contiene proveedores no previstos: ' + JSON.stringify(escrito));
} else {
  ok('keys.json solo contiene proveedores validos: ' + JSON.stringify(escrito));
}
info('Object.prototype.items = ' + JSON.stringify(({}).items) + ' | .active = ' + JSON.stringify(({}).active));

fs.rmSync(TMP, { recursive: true, force: true });
