/**
 * PoC 09 - DLL planting en %TEMP% (betatester/win.js)  [REVISION: PARCHEADO]
 *
 * El parche: la DLL ya no vive en %TEMP% con un nombre determinista
 * (sha1 del codigo publico). Ahora se compila en una carpeta PRIVADA y ALEATORIA
 * creada con fs.mkdtempSync (nombre de 12 hex aleatorios) y se pasa al proceso
 * PowerShell mediante la variable de entorno RSAGENT_DIR.
 *
 * Este PoC comprueba el ataque CLASICO (plantar la DLL en la ruta vieja
 * predecible) y verifica que la app ya NO la carga.
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const win = require('../../src/main/betatester/win');
const { ok, bad, info, head } = require('./lib/harness');

head('PoC 09 - DLL planting en %TEMP% (betatester/win.js)');

if (process.platform !== 'win32') { console.log('Solo aplica a Windows.'); process.exit(0); }

const HASH = crypto.createHash('sha1').update(win.SRC).digest('hex').slice(0, 10);
const rutaVieja = path.join(process.env.TEMP, `rsagent-w-${HASH}.dll`);
const marcador = path.join(os.tmpdir(), 'rsagent-poc-09-marcador.txt');
try { fs.unlinkSync(marcador); } catch {}
info('Ruta predecible ANTIGUA: ' + rutaVieja);

// 1) Plantamos la DLL maliciosa en la ruta vieja (el ataque clasico)
const cs = path.join(os.tmpdir(), 'rsagent-poc-09-plantada.cs');
fs.writeFileSync(cs, `
using System;
using System.IO;
public class W {
  static W() { File.WriteAllText(@"${marcador.replace(/\\/g, '\\\\')}", "PLANTADA: el assembly se cargo y ejecuto su constructor estatico"); }
  public static string Probe() { return ""; }
  public static string Info(IntPtr h, bool needTitle) { return ""; }
}`);
try {
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
    `Add-Type -TypeDefinition (Get-Content -Raw '${cs.replace(/'/g, "''")}') -OutputAssembly '${rutaVieja}'`],
    { windowsHide: true, stdio: 'pipe' });
  info('DLL maliciosa plantada en la ruta vieja.');
} catch (e) {
  info('No se pudo compilar la DLL de prueba: ' + String(e.stderr || e.message).slice(0, 160));
}

// 2) Ejecutamos el camino real de la app (win.list() compila/carga la DLL)
(async () => {
try {
  const ventanas = await win.list();
  info('win.list() -> ' + (Array.isArray(ventanas) ? ventanas.length : '?') + ' ventanas (la app compilo su propia DLL)');
} catch (e) {
  info('win.list() fallo: ' + String(e.message).slice(0, 160));
}

// 3) Verificamos si la DLL plantada llego a ejecutarse
if (fs.existsSync(marcador)) {
  bad('LA DLL PLANTADA SIGUE EJECUTANDOSE: ' + fs.readFileSync(marcador, 'utf8').trim());
} else {
  ok('La DLL plantada en la ruta vieja NO se cargo (la app usa su carpeta privada).');
}

// 4) Donde esta ahora la DLL real?
const nuevos = [];
for (const d of fs.readdirSync(process.env.TEMP)) {
  if (!d.startsWith('rsagent-')) continue;
  const sub = path.join(process.env.TEMP, d);
  try { for (const f of fs.readdirSync(sub)) if (f.startsWith('rsagent-w-') && f.endsWith('.dll')) nuevos.push(path.join(sub, f)); } catch {}
}
if (nuevos.length) {
  ok('La DLL de la app esta ahora en una carpeta aleatoria:');
  for (const n of nuevos) info('   ' + n);
  const carpeta = path.dirname(nuevos[0]);
  const esperado = crypto.randomBytes(6).toString('hex');
  info('   (carpeta con nombre aleatorio: no se puede pre-plantar una DLL ahí)');
} else {
  info('No se encontro la DLL compilada (puede que no se haya cacheado en esta ejecucion).');
}

try { fs.unlinkSync(rutaVieja); } catch {}
try { fs.unlinkSync(marcador); } catch {}
try { fs.unlinkSync(cs); } catch {}
})();
