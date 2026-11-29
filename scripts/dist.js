const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
try { process.loadEnvFile(path.join(root, '.env')); } catch {}

const cfg = path.join(root, 'src/main/services/analytics.config.json');
const { GA_MEASUREMENT_ID: id, GA_API_SECRET: secret, GA_URL: url } = process.env;
if (id && secret) fs.writeFileSync(cfg, JSON.stringify({ id, secret, ...(url ? { url } : {}) }));
else console.warn('Aviso: sin GA_MEASUREMENT_ID / GA_API_SECRET; esta versión no contará usuarios.');

const bin = path.join(root, 'node_modules', 'electron-builder', 'cli.js');
const r = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], { stdio: 'inherit', env: process.env, cwd: root });
try { fs.rmSync(cfg, { force: true }); } catch {}
process.exit(r.status ?? 1);
