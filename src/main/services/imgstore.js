'use strict';
// Imágenes en memoria (MCP o generadas) para mostrarlas en el panel sin pasarlas al modelo.
const store = new Map();
let seq = 0;
function stash(data, mime, crop) {
  const id = 'i' + (++seq);
  store.set(id, { data: String(data || ''), mime: mime || 'image/png', ...(crop ? { crop: true } : {}) });
  if (store.size > 30) store.delete(store.keys().next().value);
  return id;
}
const get = id => store.get(String(id)) || null;
module.exports = { stash, get };
