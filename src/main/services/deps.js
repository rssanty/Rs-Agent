'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');

// Paquetes del sistema que usa el Betatester en Linux, con su nombre en cada gestor.
const PKG = {
  xdotool: { apt: 'xdotool', dnf: 'xdotool', pacman: 'xdotool', zypper: 'xdotool' },
  imagemagick: { apt: 'imagemagick', dnf: 'ImageMagick', pacman: 'imagemagick', zypper: 'ImageMagick' },
  tesseract: { apt: 'tesseract-ocr', dnf: 'tesseract', pacman: 'tesseract', zypper: 'tesseract-ocr' },
  tesseractSpa: { apt: 'tesseract-ocr-spa', dnf: 'tesseract-langpack-spa', pacman: 'tesseract-data-spa', zypper: 'tesseract-ocr-traineddata-spanish' }
};

const INSTALL = {
  apt: 'sudo apt install',
  dnf: 'sudo dnf install -y',
  pacman: 'sudo pacman -S',
  zypper: 'sudo zypper install'
};

const defaultHas = c => spawnSync('which', [c], { stdio: 'ignore' }).status === 0;

const defaultLangs = () => {
  const r = spawnSync('tesseract', ['--list-langs'], { encoding: 'utf8', timeout: 5000 });
  return r.status === 0 ? String(r.stdout).split(/\r?\n/).map(s => s.trim()).filter(Boolean) : null;
};

const defaultOsRelease = () => { try { return fs.readFileSync('/etc/os-release', 'utf8'); } catch { return ''; } };

// Devuelve 'apt' | 'dnf' | 'pacman' | 'zypper' | null según /etc/os-release.
function detectManager(osRelease) {
  const ids = [];
  for (const k of ['ID', 'ID_LIKE']) {
    const m = new RegExp('^' + k + '=(.*)$', 'm').exec(osRelease || '');
    if (m) ids.push(...m[1].replace(/["']/g, '').toLowerCase().split(/\s+/));
  }
  const has = (...n) => n.some(x => ids.includes(x));
  if (has('debian', 'ubuntu')) return 'apt';
  if (has('fedora', 'rhel', 'centos')) return 'dnf';
  if (has('arch', 'manjaro')) return 'pacman';
  if (has('suse', 'opensuse')) return 'zypper';
  return null;
}

// Revisa lo que falta. Solo mira Linux: en Windows el instalador no necesita nada más.
function check(o = {}) {
  const platform = o.platform || process.platform;
  const has = o.has || defaultHas;
  const env = o.env || process.env;
  const out = { problems: [], command: '', manager: null };
  if (platform !== 'linux') return out;

  const keys = [];
  if (!has('xdotool')) { out.problems.push('xdotool (mover el ratón y escribir en otras apps)'); keys.push('xdotool'); }
  if (!has('import')) { out.problems.push('ImageMagick (capturas de pantalla)'); keys.push('imagemagick'); }
  if (!has('tesseract')) { out.problems.push('Tesseract OCR (leer el texto de la pantalla)'); keys.push('tesseract'); }
  else {
    const langs = (o.listLangs || defaultLangs)();
    if (langs && !langs.includes('spa')) { out.problems.push('idioma español de Tesseract'); keys.push('tesseractSpa'); }
  }
  if (!env.DISPLAY) out.problems.push('una sesión X11 (variable DISPLAY): en Wayland puro el Betatester visual no funciona, usa XWayland o inicia sesión en Xorg');

  out.manager = detectManager((o.osRelease || defaultOsRelease)());
  if (keys.length && out.manager) {
    const pk = [...new Set(keys.map(k => PKG[k][out.manager]))];
    out.command = INSTALL[out.manager] + ' ' + pk.join(' ');
  }
  return out;
}

// Muestra el aviso. Se llama en cada arranque mientras falte algo.
function notify({ dialog, clipboard, win, log, result }) {
  const r = result || check();
  if (!r.problems.length) return Promise.resolve(false);
  const detail = 'Faltan estas dependencias, necesarias para el Betatester:\n\n• ' + r.problems.join('\n• ') +
    (r.command ? '\n\nInstálalas con:\n' + r.command : '\n\nInstálalas con el gestor de paquetes de tu distribución.') +
    '\n\nEl resto de la app funciona con normalidad. Este aviso aparecerá cada vez que abras la app hasta que se instalen.';
  const buttons = r.command ? ['Entendido', 'Copiar comando'] : ['Entendido'];
  return Promise.resolve(dialog.showMessageBox(win, { type: 'warning', title: 'Rs-Agent-Ai', message: 'Faltan dependencias del sistema.', detail, buttons, defaultId: 0, cancelId: 0 }))
    .then(res => { if (r.command && res && res.response === 1) clipboard.writeText(r.command); return true; })
    .catch(e => { if (log) log.error('deps', e); return false; });
}

module.exports = { check, notify, detectManager, PKG };
