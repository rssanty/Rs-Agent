'use strict';
// Validación de la carpeta de trabajo.
const fs = require('fs');
const os = require('os');
const path = require('path');

// Rechaza raíces demasiado amplias (disco entero, carpeta personal, carpetas del sistema): el agente operaría en todo el disco.
function tooBroad(p) {
  const full = path.resolve(p), low = s => (process.platform === 'win32' ? s.toLowerCase() : s);
  if (path.parse(full).root === full) return true;
  const bad = [os.homedir(), process.env.WINDIR, process.env.SystemRoot, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], '/etc', '/usr', '/bin', '/sbin', '/var', '/boot', '/sys', '/proc', '/dev', '/System', '/Library', '/Applications'].filter(Boolean).map(x => low(path.resolve(x)));
  const f = low(full);
  return bad.some(b => f === b || f.startsWith(b + path.sep)) && !(f.startsWith(low(path.resolve(os.homedir())) + path.sep));
}
// Una carpeta de trabajo válida: existe, es carpeta y no es demasiado amplia.
function validWorkspace(p) {
  if (typeof p !== 'string' || !p) return null;
  try { if (!fs.statSync(p).isDirectory() || tooBroad(p)) return null; } catch { return null; }
  return p;
}

module.exports = { tooBroad, validWorkspace };
