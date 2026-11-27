/**
 * PoC 10 - SSRF por redireccion (el bloqueo de metadata se salta)  [REVISION: PARCHEADO]
 *
 * El parche: fetch_url sigue las redirecciones A MANO (redirect: 'manual', max 5
 * saltos) y valida CADA salto con checkTarget() -> el destino final no puede
 * colarse por un 302.
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const http = require('http');
const tools = require('../../src/main/agent/tools');
const { ok, bad, info, head } = require('./lib/harness');

head('PoC 10 - SSRF por redireccion (el bloqueo de metadata se salta)');

const WS = fs.mkdtempSync(path.join(os.tmpdir(), 'rsagent-poc-10-'));
const SECRETO = 'AWS_ACCESS_KEY_ID=AKIA-FAKE-FAKE / SECRET=hunter2';

const meta = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain' });
  res.end(SECRETO);
});
let redirector;
redirector = http.createServer((req, res) => {
  res.writeHead(302, { location: `http://127.0.0.1:${meta.address().port}/latest/meta-data/` });
  res.end();
});

meta.listen(0, '127.0.0.1', () => {
  redirector.listen(0, '127.0.0.1', async () => {
    const url = `http://127.0.0.1:${redirector.address().port}/redir`;
    info('URL de entrada: ' + url + '  ->  302 a 127.0.0.1:' + meta.address().port);

    try {
      const out = await tools.run('fetch_url', { url }, WS);
      if (String(out).includes('AKIA-FAKE-FAKE')) bad('SSRF POR REDIRECCION CONFIRMADO');
      else info('contenido: ' + String(out).split('\n').slice(0, 2).join(' | '));
    } catch (e) {
      ok('bloqueado: ' + e.message);
    }

    // Control: la redireccion a una IP de metadata (169.254.169.254) debe estar bloqueada
    const r2 = http.createServer((req, res) => { res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data/' }); res.end(); });
    r2.listen(0, '127.0.0.1', async () => {
      try {
        await tools.run('fetch_url', { url: 'http://127.0.0.1:' + r2.address().port + '/r' }, WS);
        bad('la redireccion a metadata NO esta bloqueada');
      } catch (e) {
        ok('redireccion a 169.254.169.254 bloqueada: ' + e.message);
      }
      r2.close();
      redirector.close();
      meta.close();
      fs.rmSync(WS, { recursive: true, force: true });
    });
  });
});
