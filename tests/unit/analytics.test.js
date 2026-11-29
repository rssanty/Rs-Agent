const test = require('node:test');
const assert = require('node:assert');
const { tmp, rm } = require('../helpers');
const { ping } = require('../../src/main/services/analytics');

const mk = (dir, packaged = true) => ({ isPackaged: packaged, getPath: () => dir, getVersion: () => '1.2.3' });
const KEYS = ['GA_MEASUREMENT_ID', 'GA_API_SECRET', 'GA_URL'];
const withEnv = (env, fn) => { const old = KEYS.map(k => process.env[k]); KEYS.forEach(k => delete process.env[k]); Object.assign(process.env, env); try { return fn(); } finally { KEYS.forEach((k, i) => { if (old[i] === undefined) delete process.env[k]; else process.env[k] = old[i]; }); } };

test('analytics: sin claves o en desarrollo no envía nada', () => {
  const d = tmp();
  try {
    const calls = [];
    const f = (...a) => { calls.push(a); return Promise.resolve(); };
    withEnv({}, () => assert.strictEqual(ping({ app: mk(d), fetchFn: f }), false));
    withEnv({ GA_MEASUREMENT_ID: 'G-1', GA_API_SECRET: 's' }, () => assert.strictEqual(ping({ app: mk(d, false), fetchFn: f }), false));
    assert.strictEqual(calls.length, 0);
  } finally { rm(d); }
});

test('analytics: envía solo app_open con un ID anónimo estable', () => {
  const d = tmp();
  try {
    const calls = [];
    const f = (u, o) => { calls.push([u, JSON.parse(o.body)]); return Promise.resolve({ ok: true }); };
    withEnv({ GA_MEASUREMENT_ID: 'G-1', GA_API_SECRET: 's', GA_URL: 'https://x.test/mp' }, () => { ping({ app: mk(d), fetchFn: f }); ping({ app: mk(d), fetchFn: f }); });
    assert.match(calls[0][0], /^https:\/\/x\.test\/mp\?measurement_id=G-1&api_secret=s$/);
    const ev = calls[0][1].events[0];
    assert.strictEqual(ev.name, 'app_open');
    assert.strictEqual(ev.params.version, '1.2.3');
    assert.match(String(ev.params.session_id), /^\d+$/);
    assert.strictEqual(ev.params.engagement_time_msec, 100);
    assert.match(calls[0][1].client_id, /^[0-9a-f-]{36}$/);
    assert.strictEqual(calls[0][1].client_id, calls[1][1].client_id);
  } finally { rm(d); }
});

test('analytics: un fallo de red se registra y no rompe la app', async () => {
  const d = tmp();
  try {
    const logs = [];
    const log = { warn: (...a) => logs.push(a), info: () => {} };
    withEnv({ GA_MEASUREMENT_ID: 'G-1', GA_API_SECRET: 's' }, () => {
      assert.doesNotThrow(() => ping({ app: mk(d), fetchFn: () => Promise.reject(new Error('sin red')), log }));
    });
    await new Promise(r => setImmediate(r));
    assert.ok(logs.some(l => l[0] === 'analytics' && String(l[1]).includes('sin red')));
  } finally { rm(d); }
});
