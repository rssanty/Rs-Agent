const fs = require('fs');
const os = require('os');
const path = require('path');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rsagent-test-'));
const rm = d => fs.rmSync(d, { recursive: true, force: true });
module.exports = { tmp, rm };
