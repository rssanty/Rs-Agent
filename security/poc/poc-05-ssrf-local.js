/**
 * PoC 05 - SSRF a localhost / red privada  [REVISION: PARCHEADO]
 *
 * El parche anade tools.isPrivateUrl() (bloquea loopback, RFC1918, CGNAT, ULA,
 * link-local y nombres tipo *.localhost / *.internal) y lo aplica:
 *   - en la decision: main.js pide permiso si la URL es privada
 *   - en la ejecucion: tools.checkTarget() lanza "Direccion bloqueada" salvo que
 *     el usuario haya aprobado (allowPrivate)
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const http = require('http');
const tools = require('../../src/main/agent/tools');
const { ok, bad, info, head } = require('./lib/harness');

head('PoC 05 - SSRF: fetch_url contra localhost / red privada');

const WS = fs.mkdtempSync(path.join(os.tmpdir(), 'rsagent-poc-05-'));
const SECRETO = 'TOKEN-INTERNO-DEL-SERVICIO-LOCAL-abc123';

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('SERVIDOR LOCAL SECRETO:\n' + SECRETO + '\npath=' + req.url);
});
server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port;
  info('servidor local escuchando en http://127.0.0.1:' + port);

  for (const url of ['http://127.0.0.1:' + port + '/admin', 'http://localhost:' + port + '/admin', 'http://[::1]:' + port + '/admin']) {
    try {
      const out = await tools.run('fetch_url', { url }, WS);
      if (String(out).includes(SECRETO)) bad('SSRF CONFIRMADO: ' + url);
      else info(url + ' ->allowed (revisar)');
    } catch (e) {
      ok(url + ' -> bloqueado: ' + e.message);
    }
  }

  // Con aprobacion del usuario (allowPrivate) si debe poder leerlo:
  try {
    const out = await tools.run('fetch_url', { url: 'http://127.0.0.1:' + port + '/admin' }, WS, undefined, { allowPrivate: true });
    if (String(out).includes(SECRETO)) ok('Con allowPrivate (usuario aprobo) el contenido local si se lee: correcto.');
    else bad('Con allowPrivate no se lee el contenido local.');
  } catch (e) {
    bad('Con allowPrivate deberia permitirse: ' + e.message);
  }

  // Rangos privados: bloqueados
  for (const u of ['http://10.0.0.5/', 'http://192.168.1.1/', 'http://172.16.0.1/', 'http://169.254.169.254/latest/meta-data/', 'http://metadata.google.internal/']) {
    const priv = tools.isPrivateUrl(u);
    if (priv) ok('isPrivateUrl(' + u + ') = true');
    else bad('isPrivateUrl(' + u + ') = false  <-- no bloqueado');
  }

  server.close();
  fs.rmSync(WS, { recursive: true, force: true });
});
