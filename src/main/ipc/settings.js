'use strict';
// IPC: agentes (instrucciones por proveedor), precios y skills.
const fs = require('fs');
const path = require('path');
const { ipcMain, shell } = require('electron');
const { PROVIDERS } = require('../agent/providers');
const { agentsDir, pricesFile, skillsFile } = require('../core/paths');
const { writeJson } = require('../core/storage');
const { AGENT_FILES, readAgent } = require('../services/agents');
const { readPrices } = require('../services/prices');
const { readSkills } = require('../services/skills');

function register() {
  ipcMain.handle('agents:list', () => ['general', ...Object.keys(PROVIDERS)].map(id => ({ id, file: AGENT_FILES[id], size: readAgent(id).trim().length })));
  ipcMain.handle('agents:get', (_e, id) => (AGENT_FILES[id] ? readAgent(id) : ''));
  ipcMain.handle('agents:save', (_e, id, text) => {
    if (!AGENT_FILES[id]) return { error: 'Proveedor inválido.' };
    fs.mkdirSync(agentsDir(), { recursive: true });
    const f = path.join(agentsDir(), AGENT_FILES[id]);
    const t = require('../core/storage').tmpName(f);
    fs.writeFileSync(t, String(text).slice(0, 30000));
    fs.renameSync(t, f);
    return { ok: true };
  });
  ipcMain.handle('agents:open', () => { fs.mkdirSync(agentsDir(), { recursive: true }); return shell.openPath(agentsDir()); });
  ipcMain.handle('prices:get', () => readPrices());
  ipcMain.handle('prices:set', (_e, obj) => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { error: 'Formato inválido.' };
    const out = {};
    for (const [k, v] of Object.entries(obj).slice(0, 200)) {
      if (!/^[a-z0-9_-]+:.+$/i.test(k)) return { error: `Clave inválida: "${k}". Usa proveedor:modelo (o proveedor:*).` };
      const i = Number(v?.in), o = Number(v?.out);
      if (!(i >= 0) || !(o >= 0)) return { error: `Precios inválidos en "${k}".` };
      out[k] = { in: i, out: o };
    }
    writeJson(pricesFile(), out);
    return { ok: true };
  });
  ipcMain.handle('skills:list', () => readSkills());
  ipcMain.handle('skills:save', (_e, list) => {
    if (!Array.isArray(list)) return { error: 'Formato inválido.' };
    const clean = list.slice(0, 100).filter(k => k && typeof k === 'object').map(k => ({ id: String(k.id).slice(0, 40), name: String(k.name).slice(0, 80), cmd: String(k.cmd).replace(/[^a-z0-9_-]/gi, '').toLowerCase().slice(0, 30), desc: String(k.desc || '').slice(0, 200), text: String(k.text).slice(0, 8000), enabled: !!k.enabled }));
    writeJson(skillsFile(), clean);
    return { ok: true };
  });
}

module.exports = { register };
