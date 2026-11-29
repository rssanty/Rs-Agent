const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dirs = ['src', 'tests'];

function stripComments(code) {
  let out = '';
  let i = 0;
  const len = code.length;
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inTemplate = false;
  let inRegex = false;
  let inLineComment = false;
  let inBlockComment = false;
  let inEscape = false;
  let prevChar = '';

  while (i < len) {
    const ch = code[i];
    const next = code[i + 1];

    if (inLineComment) {
      if (ch === '\n' || ch === '\r') {
        inLineComment = false;
        out += ch;
      }
      i++;
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 2;
      } else {
        i++;
      }
      continue;
    }

    if (inRegex) {
      out += ch;
      if (ch === '/' && !inEscape) {
        inRegex = false;
      }
      inEscape = (ch === '\\' && !inEscape);
      i++;
      continue;
    }

    if (inTemplate) {
      out += ch;
      if (ch === '`') {
        inTemplate = false;
      } else if (ch === '$' && next === '{') {
        out += next;
        i += 2;
        continue;
      } else if (ch === '\\') {
        inEscape = !inEscape;
      }
      i++;
      continue;
    }

    if (inSingleQuote) {
      out += ch;
      if (ch === "'" && !inEscape) {
        inSingleQuote = false;
      }
      inEscape = (ch === '\\' && !inEscape);
      i++;
      continue;
    }

    if (inDoubleQuote) {
      out += ch;
      if (ch === '"' && !inEscape) {
        inDoubleQuote = false;
      }
      inEscape = (ch === '\\' && !inEscape);
      i++;
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i += 2;
      continue;
    }

    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 2;
      continue;
    }

    if (ch === '`') {
      inTemplate = true;
      out += ch;
      i++;
      continue;
    }

    if (ch === "'") {
      inSingleQuote = true;
      out += ch;
      i++;
      continue;
    }

    if (ch === '"') {
      inDoubleQuote = true;
      out += ch;
      i++;
      continue;
    }

    if (ch === '/' && isRegexContext(code, i)) {
      inRegex = true;
      out += ch;
      i++;
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

function isRegexContext(code, pos) {
  let i = pos - 1;
  while (i >= 0 && /\s/.test(code[i])) i--;
  if (i < 0) return true;
  const ch = code[i];
  return '[({,;:?=|&^!~>'.includes(ch) || /[a-zA-Z_$]\s*$/.test(code.slice(Math.max(0, i - 10), i + 1));
}

let total = 0;
let changed = 0;

for (const dir of dirs) {
  const fullDir = path.join(root, dir);
  const files = [];
  function walk(d) {
    for (const f of fs.readdirSync(d)) {
      const fp = path.join(d, f);
      const stat = fs.statSync(fp);
      if (stat.isDirectory()) walk(fp);
      else if (f.endsWith('.js')) files.push(fp);
    }
  }
  walk(fullDir);

  for (const f of files) {
    total++;
    const original = fs.readFileSync(f, 'utf8');
    const stripped = stripComments(original);
    if (original !== stripped) {
      fs.writeFileSync(f, stripped, 'utf8');
      changed++;
      console.log(`  ✓ ${path.relative(root, f)}`);
    }
  }
}

console.log(`\nArchivos procesados: ${total}`);
console.log(`Archivos modificados: ${changed}`);
console.log(`Archivos sin cambios: ${total - changed}`);