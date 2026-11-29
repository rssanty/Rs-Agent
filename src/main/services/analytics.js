'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_URL = 'https://www.google-analytics.com/mp/collect';


function config() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(path.join(__dirname, 'analytics.config.json'), 'utf8')); } catch {}
  return {
    id: process.env.GA_MEASUREMENT_ID || c.id || '',
    secret: process.env.GA_API_SECRET || c.secret || '',
    url: process.env.GA_URL || c.url || DEFAULT_URL
  };
}

function clientId(dir) {
  const f = path.join(dir, 'cid.txt');
  try { const v = fs.readFileSync(f, 'utf8').trim(); if (v) return v; } catch {}
  const id = crypto.randomUUID();
  try { fs.writeFileSync(f, id); } catch {}
  return id;
}

function ping({ app, log, fetchFn = globalThis.fetch } = {}) {
  const { id, secret, url } = config();
  if (!id || !secret || !app || !app.isPackaged) return false; 
  const body = {
    client_id: clientId(app.getPath('userData')),
    events: [{
      name: 'app_open',
      params: {
        version: app.getVersion(),
        session_id: crypto.randomInt(1, 2147483647),
        engagement_time_msec: 100
      }
    }]
  };
  const target = `${url}?measurement_id=${encodeURIComponent(id)}&api_secret=${encodeURIComponent(secret)}`;
  fetchFn(target, { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(10000) })
    .then(r => {
      if (r.ok) log?.info('analytics', 'app_open enviado');
      else log?.warn('analytics', `HTTP ${r.status}`);
    })
    .catch(e => log?.warn('analytics', e));
  return true;
}

module.exports = { ping, config };
