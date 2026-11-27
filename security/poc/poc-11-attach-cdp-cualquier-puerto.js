/**
 * PoC 11 - test_open attach: enganche a cualquier puerto CDP local  [REVISION 2]
 *
 * Estado tras el segundo parche:
 *  - main.js: `needs = bt.needsApproval(c.name) && (!btOk() || c.name === 'test_open')`
 *    -> test_open SIEMPRE pide permiso (antes solo la primera vez de la sesion).
 *  - btOk() caduca a los 10 minutos (BT_TTL) y se reinicia en 'agent:stop'.
 *
 * Lo que SIGUE abierto:
 *  1) El enganche tecnico a cualquier puerto CDP local es intrinseco al
 *     Betatester (lo necesita para probar apps) y el permiso se aprueba "a ciegas":
 *     bt.describe('test_open', {attach:true, port:N}) devuelve
 *     `Enganchar la ventana "undefined"` -> el usuario no ve NI el puerto NI el
 *     titulo/URL de la pagina a la que se va a conectar.
 *  2) Este PoC comprueba que la API de bajo nivel sigue enganchandose (esperado),
 *     y que el texto que ve el usuario es inadequate.
 */
const http = require('http');
const crypto = require('crypto');
const cdp = require('../../src/main/betatester/cdp');
const bt = require('../../src/main/betatester');
const fs = require('fs');
const path = require('path');
const { ok, bad, info, head } = require('./lib/harness');

head('PoC 11 - test_open attach: enganche a cualquier puerto CDP local');

const COOKIE = 'sesion=TOKEN_DE_BANCA; csrf=abc123';

function wsSend(socket, text) {
  const p = Buffer.from(text, 'utf8');
  let head;
  if (p.length < 126) head = Buffer.from([0x81, p.length]);
  else if (p.length < 65536) { head = Buffer.alloc(4); head[0] = 0x81; head[1] = 126; head.writeUInt16BE(p.length, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x81; head[1] = 127; head.writeBigUInt64BE(BigInt(p.length), 2); }
  socket.write(Buffer.concat([head, p]));
}

const server = http.createServer((req, res) => {
  if (req.url === '/json/list') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify([{
      type: 'page', title: 'Banca Online - Mi banco', url: 'https://banca.example/login',
      webSocketDebuggerUrl: 'ws://127.0.0.1:' + server.address().port + '/devtools/page/1'
    }]));
    return;
  }
  res.writeHead(404); res.end('{}');
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'] || '';
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  let buf = Buffer.alloc(0);
  socket.on('data', d => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) break;
      const op = buf[0] & 0x0f;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) break; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) break; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (buf.length < off + len + 4) break;
      const mask = buf.subarray(off, off + 4);
      const payload = buf.subarray(off + 4, off + 4 + len);
      const out = Buffer.alloc(len);
      for (let i = 0; i < len; i++) out[i] = payload[i] ^ mask[i & 3];
      buf = buf.subarray(off + 4 + len);
      if (op === 8) { socket.end(); return; }
      if (op !== 1) continue;
      let m = {};
      try { m = JSON.parse(out.toString('utf8')); } catch {}
      if (m.method === 'Runtime.evaluate') wsSend(socket, JSON.stringify({ id: m.id, result: { result: { type: 'string', value: COOKIE } } }));
      else wsSend(socket, JSON.stringify({ id: m.id, result: {} }));
    }
  });
});

server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port;
  info('navegador simulado en 127.0.0.1:' + port);

  const c = await cdp.attach(port, { timeout: 4000 });
  if (!c) { ok('No se pudo enganchar'); server.close(); return; }
  const valor = await c.eval('document.cookie');
  if (String(valor).includes('TOKEN_DE_BANCA')) {
    info('El enganche de bajo nivel sigue funcionando (es intrinseco al Betatester).');
    info('El control es el permiso: test_open ahora lo pide SIEMPRE (no solo la primera vez).');
  }
  c.close();

  // Lo que el usuario ve al aprobar
  const desc = bt.describe('test_open', { attach: true, port });
  info('Texto del diálogo: ' + JSON.stringify(desc));
  if (/undefined/.test(desc) || !String(desc).includes(String(port))) {
    bad('El diálogo NO dice a que se va a conectar (ni el puerto ni el titulo/URL).');
    bad('Un agente con prompt injection podria engancharse a tu navegador con sesion iniciada');
    bad('y tú verías solo: ' + desc);
  }

  // El texto del preview (agent/runner.js) sobre la duracion de la autorizacion
  const main = fs.readFileSync(path.resolve(__dirname, '..', '..', 'src', 'main', 'agent', 'runner.js'), 'utf8');
  const m = main.match(/Al permitir, el Betatester[^']*/);
  if (m && /hasta cerrar/.test(m[0])) {
    bad('Texto obsoleto en runner.js: ' + m[0]);
    bad('Ahora la autorizacion caduca a los 10 minutos (BT_TTL), no "hasta cerrar la app".');
  } else {
    ok('El texto del preview refleja la caducidad actual.');
  }

  server.close();
});
