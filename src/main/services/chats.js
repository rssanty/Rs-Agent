'use strict';
// Persistencia de chats y conversión del historial a lo que ve el renderer.
const fs = require('fs');
const path = require('path');
const state = require('../core/state');
const { chatsDir } = require('../core/paths');

const { meta, histories, deleted } = state;

function saveChat(tab) {
  const m = meta[tab];
  if (!m || deleted.has(m.id)) return;
  const data = { ...m, tab, workspace: tab === 'work' ? state.workspace : null, updated: Date.now(), history: histories[tab] };
  fs.mkdirSync(chatsDir(), { recursive: true });
  const f = path.join(chatsDir(), m.id + '.json');
  const t = require('../core/storage').tmpName(f);
  fs.writeFileSync(t, JSON.stringify(data));
  fs.renameSync(t, f);
}

function view(history) {
  const out = [], results = {};
  for (const m of history) if (m.role === 'tool') results[m.id] = m.content;
  for (const m of history) {
    if (m.role === 'user') out.push(m.summary ? { kind: 'note', text: 'Chat compactado: la conversación anterior se resumió.' } : { kind: 'user', text: m.shown ?? m.content, ...(m.files?.length ? { files: m.files.map(f => ({ name: f.name, mime: f.mime, data: f.kind === 'image' ? (m.atts || []).find(a => a.name === f.name)?.data : undefined })) } : {}) });
    else if (m.role === 'assistant') {
      if (m.ack) continue;
      if (m.content) out.push({ kind: 'ai', text: m.content });
      for (const c of m.calls || []) {
        const t = String(results[c.id] ?? '');
        out.push({ kind: 'act', name: c.name, args: c.args, text: t, status: t.startsWith('Error:') ? 'error' : t.startsWith('El usuario rechazó') ? 'denied' : 'ok' });
      }
    }
  }
  return out;
}

function patchChat(id, fn) {
  for (const t of ['chat', 'work']) if (meta[t]?.id === id) fn(meta[t]);
  const f = path.join(chatsDir(), path.basename(id) + '.json');
  if (!fs.existsSync(f)) return;
  const d = JSON.parse(fs.readFileSync(f, 'utf8'));
  fn(d);
  const t = require('../core/storage').tmpName(f);
  fs.writeFileSync(t, JSON.stringify(d));
  fs.renameSync(t, f);
}

module.exports = { saveChat, view, patchChat };
