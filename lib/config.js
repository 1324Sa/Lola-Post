// Lola Post - configuration (all values come from environment variables / .env)
const fs = require('fs');
const path = require('path');

// Tiny .env loader (no dependency needed)
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    else v = v.replace(/(^|\s+)#.*$/, '').trim(); // strip trailing comments
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

const e = (k, d = '') => (process.env[k] ?? d).toString().trim();
const PORT = parseInt(e('PORT', '3000'), 10);

module.exports = {
  PORT,
  BASE_URL: e('BASE_URL', `http://localhost:${PORT}`).replace(/\/+$/, ''),
  APP_PASSWORD: e('APP_PASSWORD'),
  APP_SECRET: e('APP_SECRET'),
  CRON_KEY: e('CRON_KEY'),
  DATA_DIR: path.resolve(e('DATA_DIR', path.join(__dirname, '..', 'data'))),
  MAX_UPLOAD_MB: parseInt(e('MAX_UPLOAD_MB', '512'), 10),

  // Optional: keep the database + media in a PRIVATE GitHub repo (for free hosts without a disk, e.g. Render free)
  GITHUB_SYNC_REPO: e('GITHUB_SYNC_REPO'), // e.g. 1324Sa/lola-post-data
  GITHUB_SYNC_TOKEN: e('GITHUB_SYNC_TOKEN'),
  GITHUB_SYNC_BRANCH: e('GITHUB_SYNC_BRANCH', 'main'),

  // Platform developer apps
  X_CLIENT_ID: e('X_CLIENT_ID'),
  X_CLIENT_SECRET: e('X_CLIENT_SECRET'),
  LINKEDIN_CLIENT_ID: e('LINKEDIN_CLIENT_ID'),
  LINKEDIN_CLIENT_SECRET: e('LINKEDIN_CLIENT_SECRET'),
  LINKEDIN_VERSION: e('LINKEDIN_VERSION', '202608'),
  GOOGLE_CLIENT_ID: e('GOOGLE_CLIENT_ID'),
  GOOGLE_CLIENT_SECRET: e('GOOGLE_CLIENT_SECRET'),
  META_APP_ID: e('META_APP_ID'),
  META_APP_SECRET: e('META_APP_SECRET'),
  META_GRAPH_VERSION: e('META_GRAPH_VERSION', 'v23.0'),
  INSTAGRAM_APP_ID: e('INSTAGRAM_APP_ID'),
  INSTAGRAM_APP_SECRET: e('INSTAGRAM_APP_SECRET'),
  THREADS_APP_ID: e('THREADS_APP_ID'),
  THREADS_APP_SECRET: e('THREADS_APP_SECRET'),

  // Developer-only: enables a fake "Demo" platform for testing without real accounts
  ENABLE_DEMO: e('ENABLE_DEMO') === '1',
};
