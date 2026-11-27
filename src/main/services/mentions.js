'use strict';
// Menciones #herramienta: lista las herramientas MCP mencionables y resuelve los #nombres del mensaje.
const mcp = require('../mcp/client');

const slug = s => String(s).replace(/[^a-zA-Z0-9_-]/g, '_');
const norm = s => String(s).toLowerCase().replace(/:/g, '.').replace(/[.,;]+$/, '');

// Herramientas MCP activas. `mention` es lo que se escribe tras '#' (con el servidor si el nombre se repite).
function list() {
  const items = mcp.defs().map(d => {
    const l = mcp.label(d.name);
    return { name: d.name, server: l.server, serverKey: slug(l.server), tool: l.tool, slug: slug(l.tool), description: d.description.replace(/^\[MCP [^\]]*\]\s*/, '') };
  });
  const count = {};
  for (const i of items) count[i.slug.toLowerCase()] = (count[i.slug.toLowerCase()] || 0) + 1;
  return items.map(i => ({ ...i, mention: count[i.slug.toLowerCase()] > 1 ? i.serverKey + '.' + i.slug : i.slug }));
}

// Nombres expuestos (mcp__servidor__herramienta) de las herramientas mencionadas en el texto.
function resolve(text) {
  const all = list(), out = new Set();
  for (const m of String(text || '').matchAll(/(?:^|\s)#([\w.:-]+)/g)) {
    const t = norm(m[1]);
    for (const i of all) if ([i.mention, i.slug, i.serverKey + '.' + i.slug].some(x => x.toLowerCase() === t)) out.add(i.name);
  }
  return [...out];
}

module.exports = { list, resolve };
