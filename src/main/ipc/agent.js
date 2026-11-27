'use strict';
// IPC: envío de mensajes al agente, aprobaciones y parada.
const { ipcMain } = require('electron');
const state = require('../core/state');
const { emit } = require('../core/window');
const { PROVIDERS } = require('../agent/providers');
const { runAgent } = require('../agent/runner');

const { histories, pending } = state;

function register() {
  ipcMain.on('agent:approve', (_e, id, ok, scope) => { pending.get(id)?.({ ok, scope }); pending.delete(id); });
  ipcMain.on('agent:stop', () => { state.btAllow = false;
    const ctl = state.abort;
    ctl?.abort();
    for (const r of pending.values()) r({ ok: false });
    pending.clear();
    // Si la tarea no termina sola en 4 s, se libera para que la app no quede bloqueada.
    setTimeout(() => { if (state.running && state.abort === ctl) { state.running = false; emit({ type: 'error', text: 'Detenido.' }); } }, 4000);
  });

  ipcMain.handle('agent:send', async (_e, text, s) => {
    if (state.running) return emit({ type: 'error', text: 'Ya hay una tarea en curso. Espera o pulsa Detener.' });
    if (!s || typeof text !== 'string' || !PROVIDERS[s.provider] || !histories[s.tab]) return emit({ type: 'error', text: 'Solicitud inválida.' });
    state.running = true;
    try { return await runAgent(text, s); } finally { state.running = false; }
  });
}

module.exports = { register };
