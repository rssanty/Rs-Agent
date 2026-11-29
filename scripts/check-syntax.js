const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = 'C:/Users/santi/Desktop/Rs-Agent';
const dirs = ['src', 'tests'];

for (const dir of dirs) {
  const fullDir = path.join(root, dir);
  function walk(d) {
    for (const f of fs.readdirSync(d)) {
      const fp = path.join(d, f);
      const stat = fs.statSync(fp);
      if (stat.isDirectory()) walk(fp);
      else if (f.endsWith('.js')) {
        const r = spawnSync('node', ['--check', fp], { cwd: root, encoding: 'utf8' });
        if (r.status !== 0) {
          console.log('SYNTAX ERROR:', fp);
          console.log(r.stderr);
        }
      }
    }
  }
  walk(fullDir);
}
console.log('Done');