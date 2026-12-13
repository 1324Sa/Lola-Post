// Demo platform for testing the app without real accounts (enabled with ENABLE_DEMO=1).
// Writes each "published" post to data/demo-outbox.log
const fs = require('fs');
const path = require('path');
const config = require('../config');

module.exports = {
  id: 'demo', name: 'Demo (test)', short: 'D', color: '#9aa5b1', kind: 'credentials', limit: 1000,
  fields: [{ key: 'name', label: 'Account name', placeholder: 'Test account' }, { key: 'fail', label: 'Type "fail" to simulate errors', optional: true }],
  configured: () => config.ENABLE_DEMO,
  validate: () => [],
  async connect(f) {
    const name = f.name || 'Test account';
    return [{ externalId: name, name, handle: '@' + name.toLowerCase().replace(/\s+/g, ''), avatar: null, profileUrl: null, creds: { fail: f.fail === 'fail' }, expiresAt: null }];
  },
  async publish({ account, creds, text, media }) {
    if (creds.fail) throw new Error('Demo: simulated failure');
    const line = JSON.stringify({ at: new Date().toISOString(), account: account.name, text, media: media.map((m) => m.name) });
    fs.appendFileSync(path.join(config.DATA_DIR, 'demo-outbox.log'), line + '\n');
    return { id: String(Date.now()), url: null };
  },
};
