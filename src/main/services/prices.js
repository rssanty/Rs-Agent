'use strict';
// Precios por modelo (userData/prices.json) para estimar el costo.
const fs = require('fs');
const { pricesFile } = require('../core/paths');

function readPrices() {
  try { const o = JSON.parse(fs.readFileSync(pricesFile(), 'utf8')); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; }
}
const priceFor = (provider, model) => { const p = readPrices(); return p[provider + ':' + model] || p[provider + ':*'] || null; };

module.exports = { readPrices, priceFor };
