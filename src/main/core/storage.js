'use strict';
// Cifrado con el almacén seguro del sistema y escritura atómica de JSON.
const { safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

const enc = s => (safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(s) : Buffer.from(s)).toString('base64');
const dec = v => (safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(Buffer.from(v, 'base64')) : Buffer.from(v, 'base64').toString());

function writeJson(f, data, mode) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f + '.tmp', JSON.stringify(data), mode ? { mode } : undefined);
  fs.renameSync(f + '.tmp', f);
}

module.exports = { enc, dec, writeJson };
