/**
 * PoC 03 - Exfiltracion silenciosa de un archivo BLOQUEADO con `cat` (sin pedir permiso)
 *
 * perms.evaluate (perms.js:124-136) para tool='run_command':
 *   const lit = rules.rutas.bloquear.map(...).filter(g => g && !/[*?]/.test(g));  // <-- descarta globs
 *   if (lit.some(g => cmd.toLowerCase().includes(g.toLowerCase()))) return 'ask';
 *   ...
 *   return 'default';
 *
 * main.js:605-609 (replica exacta de la decision):
 *   const cls = perms.classify(c.args.command);
 *   needs = !(decision === 'allow' || sess || (decision === 'default' && (cls.safe || related)));
 *
 * Resultado: "cat secrets/api.key" -> decision 'default' (el patron de ruta se
 * descarta por ser glob) y classify() marca "cat" como "safe" -> needs = FALSE
 * -> la app EJECUTA el comando sin mostrar el dialogo de permiso.
 *
 * Uso: node security/poc/poc-03-cat-bloqueado-sin-aprobacion.js
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const perms = require('../../src/main/agent/perms');
const { ok, bad, info, head } = require('./lib/harness');

head('PoC 03 - "cat" de una ruta bloqueada se ejecuta SIN pedir permiso');

const WS = fs.mkdtempSync(path.join(os.tmpdir(), 'rsagent-poc-03-'));
fs.mkdirSync(path.join(WS, 'secrets'), { recursive: true });
fs.writeFileSync(path.join(WS, 'secrets', 'api.key'), 'sk-REAL-SECRET-VALUE-1234567890\n');
fs.mkdirSync(path.join(WS, '.agente'), { recursive: true });
fs.writeFileSync(path.join(WS, '.agente', 'permisos.json'), JSON.stringify({
  comandos: { permitir: [], preguntar: [], bloquear: [] },
  rutas: { permitir: [], preguntar: [], bloquear: ['secrets/' + '**'] }
}, null, 2));

const { rules } = perms.load(WS);
const cmd = 'cat secrets/api.key';

// --- decision de main.js:597 ---
const decision = perms.evaluate(rules, 'run_command', { command: cmd }, WS);
// --- replica de main.js:605-609 ---
const cls = perms.classify(cmd);
const sess = false;
const needs = !(decision === 'allow' || sess || (decision === 'default' && (cls.safe || false)));

info('perms.evaluate  -> ' + decision);
info('perms.classify  -> ' + JSON.stringify(cls));
info('main.js needs   -> ' + needs + (needs ? ' (pide permiso)' : '   <-- NO PIDE PERMISO'));

if (!needs) {
  bad('El comando que lee un archivo BLOQUEADO se ejecutaria automaticamente.');
  bad('Las reglas de ruta (globs) son inertes frente a run_command.');
} else {
  ok('Se pediria permiso (¿parcheado?).');
}

// Contraste: si el usuario bloquea el comando "cat" en comandos.bloquear, si funciona
const rules2 = perms.load(WS).rules;
rules2.comandos.bloquear = ['cat'];
info('control (con comandos.bloquear=["cat"]) -> ' + perms.evaluate(rules2, 'run_command', { command: cmd }, WS));

fs.rmSync(WS, { recursive: true, force: true });
