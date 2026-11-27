/**
 * PoC 12 - La IP resuelta se comprueba SIEMPRE (metadata cloud)  [REVISION 2]
 *
 * Estado tras el segundo parche (tools.js checkTarget):
 *   const addrs = await dns.lookup(h, {all:true});
 *   if (addrs.some(x => /^169\.254\./ || x.address === '100.100.100.200' || /^fd00:ec2::254$/))
 *       throw new Error('Dirección bloqueada: el nombre resuelve a la metadata de la nube.');
 *   if (allowPrivate) return;              // <-- ahora DESPUES de la comprobacion
 *
 * Es decir: la metadata de la nube esta bloqueada INCLUSO cuando el usuario ha
 * aprobado una URL privada (allowPrivate).
 *
 * Para demostrarlo sin tocar la red, se sustituye SOLO la resolucion DNS
 * (el punto exacto del control) por un nombre que "resuelve" a 169.254.169.254.
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const dns = require('dns');
const tools = require('../../src/main/agent/tools');
const { ok, bad, info, head } = require('./lib/harness');

head('PoC 12 - allowPrivate salta la comprobacion de la IP resuelta (DNS)');

const WS = fs.mkdtempSync(path.join(os.tmpdir(), 'rsagent-poc-12-'));

// Falso resolutor: "metadata-falso.test" -> 169.254.169.254 (metadata AWS)
const real = dns.promises.lookup;
dns.promises.lookup = async (host, opts) => {
  if (String(host).startsWith('metadata-falso')) {
    const r = [{ address: '169.254.169.254', family: 4 }];
    return opts && opts.all ? r : r[0];
  }
  return real(host, opts);
};

(async () => {
  const url = 'http://metadata-falso.test/latest/meta-data/';
  info('URL: ' + url + '  (resuelve a 169.254.169.254 en este test)');

  try {
    await tools.run('fetch_url', { url }, WS);
    bad('Se leyo la metadata de la nube (SIN allowPrivate)');
  } catch (e) {
    ok('sin allowPrivate -> bloqueado: ' + e.message);
  }

  try {
    await tools.run('fetch_url', { url }, WS, undefined, { allowPrivate: true });
    bad('Se leyo la metadata de la nube CON allowPrivate: el fix no cubre el DNS');
  } catch (e) {
    ok('con allowPrivate -> bloqueado: ' + e.message);
  }

  dns.promises.lookup = real;
  fs.rmSync(WS, { recursive: true, force: true });
})();
