// Data store: a JSON database + a media folder on disk.
// Optional GitHub sync keeps both in a private repo so nothing is lost on hosts without a persistent disk.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const config = require('./config');
const { encrypt, decrypt } = require('./crypto');

const DB_FILE = path.join(config.DATA_DIR, 'db.json');
const MEDIA_DIR = path.join(config.DATA_DIR, 'media');
fs.mkdirSync(MEDIA_DIR, { recursive: true });

const empty = () => ({ version: 1, accounts: [], posts: [], media: [], settings: {} });
let db = empty();

// ---------------- GitHub sync ----------------
const gh = {
  on: !!(config.GITHUB_SYNC_REPO && config.GITHUB_SYNC_TOKEN),
  shas: {},
  api(p) { return `https://api.github.com/repos/${config.GITHUB_SYNC_REPO}/contents/${p}`; },
  headers(raw) {
    return {
      Authorization: `Bearer ${config.GITHUB_SYNC_TOKEN}`,
      Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'lola-post',
    };
  },
  async meta(p) {
    const r = await fetch(`${this.api(p)}?ref=${config.GITHUB_SYNC_BRANCH}`, { headers: this.headers(false) });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`GitHub ${r.status}: ${await r.text()}`);
    return r.json();
  },
  async get(p) {
    const r = await fetch(`${this.api(p)}?ref=${config.GITHUB_SYNC_BRANCH}`, { headers: this.headers(true) });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`GitHub ${r.status}: ${await r.text()}`);
    return Buffer.from(await r.arrayBuffer());
  },
  async put(p, buf, message) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (this.shas[p] === undefined) { const m = await this.meta(p); this.shas[p] = m ? m.sha : null; }
      const body = { message, content: buf.toString('base64'), branch: config.GITHUB_SYNC_BRANCH };
      if (this.shas[p]) body.sha = this.shas[p];
      const r = await fetch(this.api(p), { method: 'PUT', headers: { ...this.headers(false), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (r.ok) { this.shas[p] = (await r.json()).content.sha; return; }
      if (r.status === 409 || r.status === 422) { this.shas[p] = undefined; continue; } // stale sha -> refetch
      throw new Error(`GitHub save failed ${r.status}: ${await r.text()}`);
    }
    throw new Error('GitHub save failed after retries');
  },
  async del(p, message) {
    const m = await this.meta(p);
    if (!m) return;
    await fetch(this.api(p), { method: 'DELETE', headers: { ...this.headers(false), 'Content-Type': 'application/json' }, body: JSON.stringify({ message, sha: m.sha, branch: config.GITHUB_SYNC_BRANCH }) });
    delete this.shas[p];
  },
};

// ---------------- load / save ----------------
async function init() {
  if (gh.on) {
    try {
      const buf = await gh.get('db.json');
      if (buf) { db = { ...empty(), ...JSON.parse(buf.toString('utf8')) }; await fsp.writeFile(DB_FILE, buf); }
      console.log(`[lola] storage: GitHub repo ${config.GITHUB_SYNC_REPO} (${db.posts.length} posts, ${db.accounts.length} accounts)`);
      return;
    } catch (err) {
      console.error('[lola] could not load from GitHub, falling back to local file:', err.message);
    }
  }
  if (fs.existsSync(DB_FILE)) db = { ...empty(), ...JSON.parse(await fsp.readFile(DB_FILE, 'utf8')) };
  console.log(`[lola] storage: local ${DB_FILE} (${db.posts.length} posts, ${db.accounts.length} accounts)`);
}

let saveTimer = null, saving = Promise.resolve();
function save() {
  // write locally right away (atomic), push to GitHub debounced
  const json = JSON.stringify(db, null, 1);
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, json);
  fs.renameSync(tmp, DB_FILE);
  if (gh.on) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saving = saving.then(() => gh.put('db.json', Buffer.from(JSON.stringify(db, null, 1)), 'Lola Post: update data'))
        .catch((err) => console.error('[lola] GitHub sync error:', err.message));
    }, 1500);
  }
}
async function flush() { clearTimeout(saveTimer); if (gh.on) await gh.put('db.json', Buffer.from(JSON.stringify(db, null, 1)), 'Lola Post: update data').catch(() => {}); await saving; }

// ---------------- media files ----------------
const mediaPath = (m) => path.join(MEDIA_DIR, m.file);
async function persistMedia(m) {
  if (gh.on) await gh.put(`media/${m.file}`, await fsp.readFile(mediaPath(m)), `Lola Post: add media ${m.name}`);
}
async function ensureMediaLocal(m) {
  const p = mediaPath(m);
  if (fs.existsSync(p)) return p;
  if (gh.on) {
    const buf = await gh.get(`media/${m.file}`);
    if (buf) { await fsp.writeFile(p, buf); return p; }
  }
  throw new Error(`Media file "${m.name}" is missing`);
}
async function removeMediaFile(m) {
  await fsp.unlink(mediaPath(m)).catch(() => {});
  if (gh.on) await gh.del(`media/${m.file}`, `Lola Post: remove media ${m.name}`).catch(() => {});
}

// ---------------- account credentials ----------------
const getCreds = (acc) => decrypt(acc.creds);
function setCreds(acc, creds) { acc.creds = encrypt(creds); acc.updatedAt = Date.now(); }

module.exports = {
  init, save, flush,
  get db() { return db; },
  storageMode: () => (gh.on ? `GitHub (${config.GITHUB_SYNC_REPO})` : 'Local disk'),
  mediaPath, persistMedia, ensureMediaLocal, removeMediaFile, MEDIA_DIR,
  getCreds, setCreds,
};
