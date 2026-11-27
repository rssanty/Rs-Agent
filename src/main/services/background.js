'use strict';
// Imagen de fondo personalizada.
const fs = require('fs');
const path = require('path');
const { bgDir } = require('../core/paths');

const BG_MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif' };
function bgRead() {
  try {
    const f = fs.readdirSync(bgDir()).find(n => n.startsWith('bg.'));
    if (!f) return null;
    return 'data:' + (BG_MIME[path.extname(f).toLowerCase()] || 'image/png') + ';base64,' + fs.readFileSync(path.join(bgDir(), f)).toString('base64');
  } catch { return null; }
}
function bgWipe() { try { for (const n of fs.readdirSync(bgDir())) fs.unlinkSync(path.join(bgDir(), n)); } catch {} }

module.exports = { BG_MIME, bgRead, bgWipe };
