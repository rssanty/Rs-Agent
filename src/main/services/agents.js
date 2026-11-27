'use strict';
// Instrucciones personalizadas por proveedor (archivos .md en userData/agents).
const fs = require('fs');
const path = require('path');
const { agentsDir } = require('../core/paths');

const AGENT_FILES = { general: 'general.md', anthropic: 'claude.md', openai: 'chatgpt.md', gemini: 'gemini.md', deepseek: 'deepseek.md', nvidia: 'nvidia.md', openrouter: 'openrouter.md', custom: 'otro.md' };
function readAgent(id) {
  try { return fs.readFileSync(path.join(agentsDir(), AGENT_FILES[id]), 'utf8'); } catch { return ''; }
}
function agentBlock(provider) {
  const parts = [];
  for (const id of ['general', provider]) {
    const t = AGENT_FILES[id] ? readAgent(id).trim() : '';
    if (t) parts.push(`\n\n--- Agente (${AGENT_FILES[id]}) ---\n${t}`);
  }
  return parts.join('');
}

module.exports = { AGENT_FILES, readAgent, agentBlock };
