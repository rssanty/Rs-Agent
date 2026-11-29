'use strict';

const mcp = require('../mcp/client');

const slug = s => String(s).replace(/[^a-zA-Z0-9_-]/g, '_');
const norm = s => String(s).toLowerCase().replace(/:/g, '.').replace(/[.,;]+$/, '');


function list() {
  const items = mcp.defs().map(d => {
    const l = mcp.label(d.name);
    return { name: d.name, server: l.server, serverKey: slug(l.server), tool: l.tool, slug: slug(l.tool), description: d.description.replace(/^\[MCP [^\]]*\]\s*/, '') };
  });
  const count = {};
  for (const i of items) count[i.slug.toLowerCase()] = (count[i.slug.toLowerCase()] || 0) + 1;
  return items.map(i => ({ ...i, mention: count[i.slug.toLowerCase()] > 1 ? i.serverKey + '.' + i.slug : i.slug }));
}


function resolve(text) {
  const all = list(), out = new Set();
  for (const m of String(text || '').matchAll(/(?:^|\s)#([\w.:-]+)/g)) {
    const t = norm(m[1]);
    for (const i of all) if ([i.mention, i.slug, i.serverKey + '.' + i.slug].some(x => x.toLowerCase() === t)) out.add(i.name);
  }
  return [...out];
}

module.exports = { list, resolve };
