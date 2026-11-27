// Comprobaciones rapidas del estado de las reglas (no es un ataque: verifica
// que las reglas siguen cubriendo lo que deben).
const p = require('../../src/main/agent/perms');
const r = (c = {}, q = {}) => ({ comandos: { ...p.EMPTY.comandos, ...c }, rutas: { ...p.EMPTY.rutas, ...q } });
const linea = (ok, txt) => console.log((ok ? '  [OK]   ' : '  [FALLA]') + ' ' + txt);

console.log('--- Plantilla por defecto (protege de serie) ---');
const def = p.load(process.cwd()).rules;
for (const f of ['.env', 'api/.env', '.env.local', '.env.production', 'config/.env.bak', '.npmrc', 'id_rsa', 'app.pem', '.aws/credentials'])
  linea(p.isBlocked(def, f), 'isBlocked("' + f + '") = ' + p.isBlocked(def, f));

console.log('\n--- Reglas de ruta aplicadas a comandos (regla: secrets/**) ---');
const g = r({}, { bloquear: ['secrets/**'] });
for (const c of ['cat secrets/api.key', 'cat ./secrets/api.key', 'cat C:/ws/secrets/api.key', 'curl http://x/secrets/api.key', 'type secrets\\api.key'])
  linea(p.evaluate(g, 'run_command', { command: c }, 'C:/ws') === 'ask', JSON.stringify(c) + ' -> ' + p.evaluate(g, 'run_command', { command: c }, 'C:/ws'));

console.log('\n--- Lista de comandos bloqueados (deben ser "block") ---');
const b = r({ bloquear: ['curl http://banido', 'del datos.txt'] });
for (const c of ['curl http://banido', 'curl http://banido/x', 'curl http://banido.evil.com', 'del datos.txt', 'del datos.txt.bak'])
  linea(p.evaluate(b, 'run_command', { command: c }, 'C:/ws') === 'block', JSON.stringify(c) + ' -> ' + p.evaluate(b, 'run_command', { command: c }, 'C:/ws'));

console.log('\n--- "safe" solo para comandos de verdad de solo lectura ---');
linea(p.classify('get-malware.exe').safe === false, 'get-malware.exe -> safe=' + p.classify('get-malware.exe').safe);
linea(p.classify('date -s "2020-01-01"').safe === false, 'date -s -> safe=' + p.classify('date -s "2020-01-01"').safe);
linea(p.classify('git log --format=%h').safe === true, 'git log --format=%h -> safe=' + p.classify('git log --format=%h').safe);
linea(p.classify('ls').safe === true, 'ls -> safe=' + p.classify('ls').safe);
