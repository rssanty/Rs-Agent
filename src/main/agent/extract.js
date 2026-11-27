'use strict';
// Extrae texto legible de formatos comunes (Office, OpenDocument, RTF y accesos directos de Google) sin dependencias.
const zlib = require('zlib');
const MAX_OUT = 300 * 1024;
const MAX_UNZIP = 20 * 1024 * 1024;

function readZip(buf) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) return null;
  const n = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  const map = new Map();
  for (let i = 0; i < n && p + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    map.set(buf.toString('utf8', p + 46, p + 46 + nl), { method: buf.readUInt16LE(p + 10), csize: buf.readUInt32LE(p + 20), usize: buf.readUInt32LE(p + 24), off: buf.readUInt32LE(p + 42) });
    p += 46 + nl + el + cl;
  }
  return map;
}
function entry(buf, map, name) {
  const m = map.get(name);
  if (!m || m.usize > MAX_UNZIP) return null;
  const nl = buf.readUInt16LE(m.off + 26), el = buf.readUInt16LE(m.off + 28);
  const data = buf.subarray(m.off + 30 + nl + el, m.off + 30 + nl + el + m.csize);
  if (m.method === 0) return data.toString('utf8');
  if (m.method === 8) return zlib.inflateRawSync(data, { maxOutputLength: MAX_UNZIP }).toString('utf8');
  return null;
}
const ent = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, '&');
const strip = x => ent(x.replace(/<[^>]+>/g, ''));
const num = n => parseInt(n, 10);

function docx(buf, z) {
  const x = entry(buf, z, 'word/document.xml');
  if (x == null) return null;
  return strip(x.replace(/<w:tab\b[^>]*\/>/g, '\t').replace(/<w:br\b[^>]*\/>/g, '\n').replace(/<\/w:p>/g, '\n'));
}
function pptx(buf, z) {
  const names = [...z.keys()].filter(k => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort((a, b) => num(a.match(/\d+/)[0]) - num(b.match(/\d+/)[0]));
  if (!names.length) return null;
  return names.map((k, i) => `--- Diapositiva ${i + 1} ---\n` + strip(entry(buf, z, k).replace(/<\/a:p>/g, '\n'))).join('\n');
}
const colIdx = ref => { let n = 0; for (const c of ref.replace(/\d+/g, '')) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };
function xlsx(buf, z) {
  const ssx = entry(buf, z, 'xl/sharedStrings.xml');
  const ss = ssx ? [...ssx.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(m => strip(m[1])) : [];
  const wb = entry(buf, z, 'xl/workbook.xml') || '';
  const sheets = [...wb.matchAll(/<sheet\b[^>]*\bname="([^"]*)"/g)].map(m => ent(m[1]));
  const out = [];
  for (let i = 1; z.has(`xl/worksheets/sheet${i}.xml`); i++) {
    const xml = entry(buf, z, `xl/worksheets/sheet${i}.xml`);
    out.push(`--- Hoja: ${sheets[i - 1] || i} ---`);
    for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1], body = c[2] || '';
        const ref = (attrs.match(/\br="([A-Z]+\d+)"/) || [])[1];
        const t = (attrs.match(/\bt="(\w+)"/) || [])[1];
        const v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        let val = '';
        if (t === 's' && v != null) val = ss[num(v)] ?? '';
        else if (t === 'inlineStr') val = strip(body);
        else if (v != null) val = ent(v);
        if (ref) cells[colIdx(ref)] = val; else cells.push(val);
      }
      const line = Array.from(cells, c => c ?? '').join('\t').replace(/\t+$/, '');
      if (line) out.push(line);
    }
  }
  return out.length ? out.join('\n') : null;
}
function odf(buf, z) {
  const x = entry(buf, z, 'content.xml');
  if (x == null) return null;
  return strip(x.replace(/<text:tab\b[^>]*\/>/g, '\t').replace(/<\/(text:p|text:h|table:table-row)>/g, '\n').replace(/<\/table:table-cell>/g, '\t'));
}
function rtf(buf) {
  return buf.toString('latin1')
    .replace(/\{\\\*[^{}]*\}/g, '').replace(/\\par[d]?\b ?/g, '\n').replace(/\\tab\b ?/g, '\t')
    .replace(/\\'([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u(-?\d+)\??/g, (_, d) => String.fromCharCode(num(d) < 0 ? num(d) + 65536 : num(d)))
    .replace(/\\[a-z]+-?\d* ?/gi, '').replace(/[{}]/g, '').replace(/\\(.)/g, '$1');
}
const GOOGLE = { '.gdoc': 'Documentos', '.gsheet': 'Hojas de cálculo', '.gslides': 'Presentaciones', '.gform': 'Formularios', '.gdraw': 'Dibujos', '.gsite': 'Sites', '.gjam': 'Jamboard', '.gmap': 'My Maps' };
function google(ext, buf) {
  let j = {};
  try { j = JSON.parse(buf.toString('utf8')); } catch {}
  const url = j.url || (j.doc_id ? 'https://docs.google.com/open?id=' + j.doc_id : '');
  return `Acceso directo de Google ${GOOGLE[ext]}${url ? ': ' + url : ''}.\nEste archivo solo contiene el enlace, no el contenido. Si necesitas que lo lea, pide al usuario que lo exporte (Archivo > Descargar) y lo adjunte.`;
}

// Devuelve el texto extraído, o null si el formato no se reconoce o no tiene texto.
function extractText(name, buf) {
  const ext = (name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
  try {
    let t = null;
    if (GOOGLE[ext]) t = google(ext, buf);
    else if (ext === '.rtf') t = rtf(buf);
    else if (['.docx', '.docm', '.dotx', '.pptx', '.pptm', '.xlsx', '.xlsm', '.odt', '.ods', '.odp'].includes(ext)) {
      const z = readZip(buf);
      if (!z) return null;
      t = ext.startsWith('.doc') || ext === '.dotx' ? docx(buf, z) : ext.startsWith('.ppt') ? pptx(buf, z) : ext.startsWith('.xls') ? xlsx(buf, z) : odf(buf, z);
    }
    if (t == null || !t.trim()) return null;
    t = t.replace(/\n{3,}/g, '\n\n').trim();
    return t.length > MAX_OUT ? t.slice(0, MAX_OUT) + '\n[…texto recortado]' : t;
  } catch { return null; }
}

module.exports = { extractText, readZip };
