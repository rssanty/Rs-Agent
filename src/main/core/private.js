'use strict';
// Deja un archivo o carpeta accesible solo para el usuario actual (0600/0700 en Linux; icacls en Windows).
const fs = require('fs');
const { spawnSync } = require('child_process');

function who() {
  const u = process.env.USERNAME;
  if (!u) return null;
  return process.env.USERDOMAIN ? `${process.env.USERDOMAIN}\\${u}` : u;
}

function restrict(p, isDir = false) {
  if (process.platform !== 'win32') {
    try { fs.chmodSync(p, isDir ? 0o700 : 0o600); return true; } catch { return false; }
  }
  const user = who();
  if (!user) return false;
  try {
    const r = spawnSync('icacls', [p, '/inheritance:r', '/grant:r', `${user}:${isDir ? '(OI)(CI)F' : '(F)'}`], { windowsHide: true, stdio: 'ignore', timeout: 8000 });
    return r.status === 0;
  } catch { return false; }
}

module.exports = { restrict, who };
