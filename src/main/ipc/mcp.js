'use strict';
// IPC: servidores MCP (configuración, sesión OAuth y herramientas disponibles).
const { ipcMain } = require('electron');
const mcp = require('../mcp/client');
const oauth = require('../mcp/oauth');
const { readMcp, cleanMcp, writeMcp } = require('../services/mcp-config');
const mentions = require('../services/mentions');

function register() {
  ipcMain.handle('mcp:login', async (_e, id) => {
    try { await mcp.login(String(id)); return { servers: readMcp(), status: mcp.status() }; } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('mcp:logout', (_e, id) => { mcp.logout(String(id)); return { servers: readMcp(), status: mcp.status() }; });
  ipcMain.handle('mcp:tools', () => mentions.list());
  ipcMain.handle('mcp:list', () => ({ servers: readMcp(), status: mcp.status() }));
  ipcMain.handle('mcp:save', async (_e, list) => {
    const r = cleanMcp(list);
    if (r.error) return { error: r.error };
    for (const o of readMcp()) if (!r.list.some(x => x.id === o.id)) oauth.clear(o.id);
    writeMcp(r.list);
    try { await mcp.load(r.list); } catch (e) { return { error: e.message }; }
    return { servers: r.list, status: mcp.status() };
  });
}

module.exports = { register };
