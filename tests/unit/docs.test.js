const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../..');
const files = ['README.md', ...fs.readdirSync(path.join(root, 'docs')).filter(f => f.endsWith('.md')).map(f => 'docs/' + f)];

test('docs: todos los enlaces internos apuntan a archivos y títulos que existen', () => {
  const slug = t => t.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-');
  const bad = [];
  for (const f of files) {
    const txt = fs.readFileSync(path.join(root, f), 'utf8');
    for (const m of txt.matchAll(/\]\(([^)\s]+)\)/g)) {
      const [target, anchor] = m[1].split('#');
      if (/^(https?:|mailto:)/.test(m[1])) continue;
      const file = target ? path.join(root, path.dirname(f), target) : path.join(root, f);
      if (!fs.existsSync(file)) { bad.push(`${f}: ${m[1]} (no existe)`); continue; }
      if (anchor && file.endsWith('.md')) {
        const heads = [...fs.readFileSync(file, 'utf8').matchAll(/^#{1,6}\s+(.+)$/gm)].map(h => slug(h[1]));
        if (!heads.includes(anchor)) bad.push(`${f}: ${m[1]} (sin título)`);
      }
    }
  }
  assert.deepStrictEqual(bad, []);
});

test('docs: la guía de instalación coincide con las dependencias declaradas del .deb', () => {
  const inst = fs.readFileSync(path.join(root, 'docs/INSTALACION.md'), 'utf8');
  const p = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const pkg of ['xdotool', 'imagemagick', 'tesseract-ocr', 'tesseract-ocr-spa']) {
    assert.ok(p.build.deb.depends.includes(pkg), pkg);
    assert.ok(inst.includes(pkg), 'INSTALACION.md: ' + pkg);
  }
  for (const pkg of p.build.deb.recommends.filter(x => !x.includes('|'))) assert.ok(inst.includes(pkg), 'INSTALACION.md: ' + pkg);
});

test('docs: la guía de uso nombra los modos, los ajustes y las herramientas del Betatester', () => {
  const g = fs.readFileSync(path.join(root, 'docs/GUIA-DE-USO.md'), 'utf8');
  for (const t of ['Plan', 'Builder', 'Betatester', '10 minutos', 'Rs Studios AI', '.agente/scripts', '.agente/reports', 'Abrir registro', 'Idioma', 'Atajos', 'Shift + Enter']) assert.ok(g.includes(t), t);
  const cfg = fs.readFileSync(path.join(root, 'src/renderer/js/settings.js'), 'utf8');
  for (const s of ['General', 'Proveedores', 'Uso y costos', 'Apariencia', 'Proyectos', 'MCP', 'Atajos']) { assert.ok(cfg.includes(`'${s}'`), s); assert.ok(g.includes(`| ${s} |`), 'tabla: ' + s); }
});

test('paquete: el .rpm está en los objetivos de Linux, en el workflow y en la guía', () => {
  const p = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(p.build.linux.target.includes('rpm'));
  for (const pkg of ['xdotool', 'ImageMagick', 'tesseract', 'tesseract-langpack-spa']) assert.ok(p.build.rpm.depends.includes(pkg), pkg);
  const wf = fs.readFileSync(path.join(root, '.github/workflows/release.yml'), 'utf8');
  assert.match(wf, /dist\/\*\.rpm/);
  assert.match(wf, /apt-get install -y rpm/);
  const inst = fs.readFileSync(path.join(root, 'docs/INSTALACION.md'), 'utf8');
  for (const pkg of p.build.rpm.depends.filter(x => /xdotool|ImageMagick|tesseract/.test(x))) assert.ok(inst.includes(pkg), 'INSTALACION.md: ' + pkg);
});
