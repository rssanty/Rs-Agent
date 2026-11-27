'use strict';
// Adjuntos del chat: imágenes y PDF como bloques nativos, texto dentro del mensaje, el resto a disco.
const fs = require('fs');
const os = require('os');
const path = require('path');
const state = require('../core/state');
const { PROVIDERS } = require('../agent/providers');
const { extractText } = require('../agent/extract');

const IMG_MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
const TEXT_EXT = new Set(['.txt', '.md', '.json', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.css', '.html', '.htm', '.xml', '.csv', '.tsv', '.log', '.yml', '.yaml', '.toml', '.ini', '.py', '.java', '.c', '.h', '.cpp', '.cs', '.go', '.rs', '.php', '.rb', '.sh', '.bat', '.ps1', '.sql', '.svg', '.conf', '.cfg', '.vue', '.kt', '.swift']);
const MB = 1024 * 1024;

// Convierte los adjuntos en: imágenes/PDF (bloques nativos), texto (dentro del mensaje) u otros (copiados al disco).
function buildUser(text, files, s) {
  const atts = [], notes = [], names = [], list = [];
  let total = 0;
  for (const f of (Array.isArray(files) ? files : []).slice(0, 8)) {
    if (!f || typeof f.name !== 'string' || typeof f.data !== 'string') continue;
    const name = path.basename(f.name).replace(/[^\w .()@-]/g, '_').slice(0, 100) || 'archivo';
    const ext = path.extname(name).toLowerCase();
    const buf = Buffer.from(f.data, 'base64');
    total += buf.length;
    if (buf.length > 15 * MB || total > 40 * MB) { notes.push(`[No se adjuntó "${name}": pesa demasiado.]`); continue; }
    names.push(name);
    const looksText = () => buf.length <= 300 * 1024 && !buf.includes(0) && !buf.toString('utf8').includes('\uFFFD');
    const doc = IMG_MIME[ext] || ext === '.pdf' ? null : extractText(name, buf);
    if (IMG_MIME[ext] && buf.length <= 5 * MB) { atts.push({ kind: 'image', name, mime: IMG_MIME[ext], data: f.data }); list.push({ name, kind: 'image', mime: IMG_MIME[ext] }); }
    else if (ext === '.pdf' && buf.length <= 10 * MB && (PROVIDERS[s.provider].format === 'anthropic' || s.provider === 'openai')) { atts.push({ kind: 'pdf', name, data: f.data }); list.push({ name, kind: 'pdf' }); }
    else if (doc != null) { notes.push(`[Archivo adjunto: ${name}]\n~~~\n${doc}\n~~~`); list.push({ name, kind: 'text' }); }
    else if ((TEXT_EXT.has(ext) && buf.length <= 300 * 1024 && !buf.includes(0)) || (!IMG_MIME[ext] && ext !== '.pdf' && looksText())) { notes.push(`[Archivo adjunto: ${name}]\n~~~\n${buf.toString('utf8')}\n~~~`); list.push({ name, kind: 'text' }); }
    else {
      list.push({ name, kind: 'file' });
      try {
        const dir = s.tab === 'work' && state.workspace ? path.join(state.workspace, 'adjuntos') : path.join(os.homedir(), 'Rs-Agent-Ai-adjuntos');
        fs.mkdirSync(dir, { recursive: true });
        let dest = path.join(dir, name);
        if (fs.existsSync(dest)) dest = path.join(dir, Date.now().toString(36) + '-' + name);
        fs.writeFileSync(dest, buf);
        notes.push(`[Archivo adjunto "${name}" guardado en: ${dest}. Léelo con tus herramientas si hace falta.]`);
      } catch { notes.push(`[No se pudo guardar el adjunto "${name}".]`); }
    }
  }
  const content = [text, ...notes].filter(Boolean).join('\n\n') || (atts.length ? 'Mira el archivo adjunto.' : '');
  return { content, atts, files: list, shown: list.length ? text : undefined };
}

module.exports = { buildUser };
