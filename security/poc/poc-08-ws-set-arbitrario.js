/**
 * PoC 08 - ws:set fija la carpeta de trabajo a cualquier ruta  [REVISION: PARCHEADO A MEDIAS]
 *
 * El parche anade tooBroad() en ws:set: rechaza la raiz del disco, la carpeta
 * personal, %WINDIR%, %ProgramFiles% y rutas del sistema POSIX.
 *
 * RESIDUO: tooBroad() solo se aplica a ws:set.
 *   - ws:pick (dialogo nativo) sigue aceptando C:\ -> el usuario PUEDE elegir el disco.
 *   - chats:open restaura el workspace guardado sin pasar por tooBroad().
 *   - ws:set sigue aceptando un FICHERO (fs.existsSync, no isDirectory).
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const { loadMain, ok, bad, info, head } = require('./lib/harness');

const ROOT = path.resolve(__dirname, '..', '..');
const TMP = path.join(os.tmpdir(), 'rsagent-poc-08-' + process.pid);

head('PoC 08 - ws:set acepta cualquier ruta sin confirmacion del usuario');

const { handlers } = loadMain(path.join(ROOT, 'src', 'main', 'main.js'), TMP);
const wsSet = handlers.get('ws:set');

const casos = [
  ['C:\\', 'raiz del disco', false],
  [os.homedir(), 'carpeta personal', false],
  [process.env.WINDIR || 'C:\\Windows', 'carpeta del sistema', false],
  ['C:\\Users\\' + process.env.USERNAME + '\\Documents', 'carpeta normal', true],
  [path.join(ROOT, 'src', 'main', 'main.js'), 'un FICHERO (no una carpeta)', false]
];

for (const [p, nota, debeAceptar] of casos) {
  let r = null;
  try { r = wsSet({ sender: {} }, p); } catch (e) { r = 'EXCEPCION: ' + e.message; }
  const aceptado = !!r;
  if (aceptado === debeAceptar) ok(`ws:set(${p}) ${aceptado ? 'aceptado' : 'rechazado'} (${nota})`);
  else bad(`ws:set(${p}) ${aceptado ? 'aceptado' : 'rechazado'} (${nota}) <-- no es lo esperado`);
}

fs.rmSync(TMP, { recursive: true, force: true });
