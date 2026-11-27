'use strict';
// Compara dos capturas y marca en rojo lo que cambió.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { decodePng } = require('./icons');
const { autoGrid } = require('./grid');

const CRC = (() => { const T = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; T[n] = c >>> 0; } return T; })();
const crc32 = b => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const l = Buffer.alloc(4); l.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td));
  return Buffer.concat([l, td, c]);
};

function encodeRgb(w, h, rgb) {
  const rows = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { rows[y * (w * 3 + 1)] = 0; rgb.copy(rows, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

function compare(fileA, fileB, outFile, { threshold = 24 } = {}) {
  let A, B;
  try { A = decodePng(fs.readFileSync(fileA)); B = decodePng(fs.readFileSync(fileB)); } catch (e) { return { error: 'No pude leer las capturas: ' + e.message }; }
  if (!A || !B) return { error: 'Formato de captura no soportado.' };
  if (A.w !== B.w || A.h !== B.h) return { resized: true, a: { w: A.w, h: A.h }, b: { w: B.w, h: B.h } };
  const { w, h } = A, n = w * h, g = autoGrid(w, h);
  const rgb = Buffer.alloc(n * 3), cells = new Map();
  let count = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (Math.abs(A.g[i] - B.g[i]) > threshold) {
        count++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        rgb[i * 3] = 255; rgb[i * 3 + 1] = 40; rgb[i * 3 + 2] = 40;
        const k = Math.min(g.cols - 1, Math.floor(x / w * g.cols)) + ',' + Math.min(g.rows - 1, Math.floor(y / h * g.rows));
        cells.set(k, (cells.get(k) || 0) + 1);
      } else { const v = 255 - ((255 - B.g[i]) >> 1); rgb[i * 3] = v; rgb[i * 3 + 1] = v; rgb[i * 3 + 2] = v; }
    }
  }
  if (outFile && count) { fs.mkdirSync(path.dirname(outFile), { recursive: true }); fs.writeFileSync(outFile, encodeRgb(w, h, rgb)); }
  const area = (w / g.cols) * (h / g.rows);
  const top = [...cells.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, c]) => ({ cell: k, pct: Math.round(c / area * 100) }));
  return { w, h, count, pct: count / n * 100, bbox: count ? { x0, y0, x1, y1 } : null, cells: top, file: count ? outFile : null };
}

function describe(r, before, after) {
  if (r.error) return r.error;
  if (r.resized) return `El tamaño de la ventana cambió (${r.a.w}×${r.a.h} → ${r.b.w}×${r.b.h}): no se puede comparar píxel a píxel. Usa test_look para ver la pantalla nueva.`;
  const head = `Comparación: ${before} → ${after}`;
  if (!r.count || r.pct < 0.01) return head + '\nSin cambios visibles en la pantalla.';
  const b = r.bbox;
  return [head, `Cambió el ${r.pct.toFixed(2)}% de la pantalla (${r.count} píxeles).`, `Zona que cambió: (${b.x0},${b.y0}) a (${b.x1},${b.y1}) de ${r.w}×${r.h}.`, 'Celdas con más cambio (columna,fila): ' + r.cells.map(c => `${c.cell} (${c.pct}%)`).join(' · '), r.file ? 'Imagen de diferencias (rojo = cambió): ' + String(r.file).split(path.sep).join('/') : ''].filter(Boolean).join('\n');
}

module.exports = { compare, describe, encodeRgb };
