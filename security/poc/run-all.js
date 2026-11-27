/**
 * Ejecuta todos los PoC de la auditoria y resume el resultado.
 * Uso: node security/poc/run-all.js
 */
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const dir = __dirname;
const files = fs.readdirSync(dir).filter(f => /^poc-.*\.js$/.test(f)).sort();
let fallos = 0;

for (const f of files) {
  process.stdout.write('\n' + '─'.repeat(74) + '\n');
  try {
    const out = execFileSync(process.execPath, [path.join(dir, f)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    process.stdout.write(out);
  } catch (e) {
    fallos++;
    process.stdout.write(String(e.stdout || '') + String(e.stderr || ''));
    console.log('ERROR ejecutando ' + f);
  }
}

console.log('\n' + '─'.repeat(74));
console.log(fallos ? `Terminaron con error: ${fallos}` : 'Todos los PoC se ejecutaron.');
