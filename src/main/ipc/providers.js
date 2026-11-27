'use strict';
// IPC: proveedores, API keys y modelos.
const { ipcMain } = require('electron');
const { PROVIDERS, listModels, speedTest, workingModels } = require('../agent/providers');
const { enc } = require('../core/storage');
const { readKeys, writeKeys, keyOrder, getKey, setActive, validProvider, validName } = require('../services/keys');

function register() {
  ipcMain.handle('providers:list', () => {
    const keys = readKeys();
    return Object.fromEntries(Object.entries(PROVIDERS).map(([k, v]) => {
      const names = Object.keys(keys[k]?.items || {});
      return [k, { label: v.label, ctx: v.ctx, models: v.models, hasKey: names.length > 0, keys: { names, active: keys[k]?.active || '' }, reasoning: !!v.reasoning || v.format === 'anthropic' }];
    }));
  });
  ipcMain.handle('key:set', (_e, provider, name, key) => {
    if (!validProvider(provider) || !validName(name) || typeof key !== 'string' || !key.trim()) return false;
    const k = readKeys();
    k[provider] ||= { active: name, items: {} };
    k[provider].items[name] = enc(key);
    k[provider].active = name;
    writeKeys(k);
    return true;
  });
  ipcMain.handle('key:use', (_e, provider, name) => { if (!validProvider(provider) || !validName(name)) return false; setActive(provider, name); return true; });
  ipcMain.handle('key:del', (_e, provider, name) => {
    if (!validProvider(provider) || !validName(name)) return false;
    const k = readKeys();
    if (!k[provider]) return true;
    delete k[provider].items[name];
    const left = Object.keys(k[provider].items);
    if (!left.length) delete k[provider];
    else if (k[provider].active === name) k[provider].active = left[0];
    writeKeys(k);
    return true;
  });
  ipcMain.handle('models:list', async (_e, provider, customUrl) => {
    const name = keyOrder(provider)[0];
    const key = name ? getKey(provider, name) : null;
    if (!key) return { error: 'Falta la API key.' };
    try { return { models: await listModels(provider, key, customUrl) }; } catch (e) { return { error: e.message }; }
  });

  ipcMain.handle('models:working', async (e, provider, models, customUrl) => {
    const name = keyOrder(provider)[0];
    const key = name ? getKey(provider, name) : null;
    if (!key) return { error: 'Falta la API key.' };
    try { return { models: await workingModels(provider, key, (models || []).slice(0, 300), customUrl, list => { if (!e.sender.isDestroyed()) e.sender.send('models:progress', { provider, models: list }); }) }; } catch (e) { return { error: e.message }; }
  });

  ipcMain.handle('models:speed', async (_e, provider, models, customUrl) => {
    const name = keyOrder(provider)[0];
    const key = name ? getKey(provider, name) : null;
    if (!key) return { error: 'Falta la API key.' };
    const list = (models || []).slice(0, 8);
    return { results: await Promise.all(list.map(mod => speedTest(provider, key, mod, customUrl))) };
  });
}

module.exports = { register };
