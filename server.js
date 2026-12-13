// Lola Post - one place to write, schedule and publish to all your social accounts
// Author: Saleh Khaled Saleh Alzhrani
const path = require('path');
const fs = require('fs');
const express = require('express');
const multer = require('multer');
const config = require('./lib/config');
const store = require('./lib/store');
const platforms = require('./lib/platforms');
const scheduler = require('./lib/scheduler');
const { sign, verify, id, pkce } = require('./lib/crypto');

const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(config.BASE_URL);
if (!config.APP_PASSWORD && !isLocal) {
  console.error('[lola] APP_PASSWORD must be set when Lola Post is online. Refusing to start without it.');
  process.exit(1);
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

// ---------------- login ----------------
const COOKIE = 'lola_sid';
const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(/;\s*/).filter(Boolean).map((c) => { const i = c.indexOf('='); return [c.slice(0, i), decodeURIComponent(c.slice(i + 1))]; }));
function authed(req) {
  if (!config.APP_PASSWORD) return true;
  const v = verify(cookies(req)[COOKIE]);
  return !!v && Number(v.split(':')[1]) > Date.now();
}
function setSession(res) {
  const exp = Date.now() + 30 * 86400 * 1000;
  const secure = config.BASE_URL.startsWith('https') ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(sign(`s:${exp}`))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}${secure}`);
}
const guard = (req, res, next) => (authed(req) ? next() : res.status(401).json({ error: 'Please log in' }));

const attempts = new Map();
app.post('/api/login', (req, res) => {
  const ip = req.ip;
  const a = attempts.get(ip) || { n: 0, t: Date.now() };
  if (Date.now() - a.t > 15 * 60 * 1000) { a.n = 0; a.t = Date.now(); }
  if (a.n >= 10) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  if (!config.APP_PASSWORD || req.body.password === config.APP_PASSWORD) { attempts.delete(ip); setSession(res); return res.json({ ok: true }); }
  a.n++; attempts.set(ip, a);
  res.status(401).json({ error: 'Wrong password' });
});
app.post('/api/logout', (req, res) => { res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; Max-Age=0`); res.json({ ok: true }); });
app.get('/api/me', (req, res) => res.json({ authed: authed(req), passwordRequired: !!config.APP_PASSWORD }));

// ---------------- public endpoints ----------------
app.get('/healthz', (req, res) => { res.set('Access-Control-Allow-Origin', '*'); res.json({ ok: true }); }); // the Android app checks this
// Called by the GitHub Actions workflow every few minutes: keeps a free host awake and fires due posts
app.get('/api/tick', async (req, res) => {
  if (!config.CRON_KEY || req.query.key !== config.CRON_KEY) return res.status(403).json({ error: 'bad key' });
  await scheduler.runDue();
  res.json({ ok: true, time: new Date().toISOString(), upcoming: store.db.posts.filter((p) => p.status === 'scheduled').length });
});
// Media served by secret link - Instagram & Threads download files from here when publishing
app.get('/m/:token/:name?', async (req, res) => {
  const m = store.db.media.find((x) => x.publicToken === req.params.token);
  if (!m) return res.sendStatus(404);
  try { res.type(m.mime).sendFile(await store.ensureMediaLocal(m)); } catch { res.sendStatus(404); }
});

// ---------------- app data ----------------
const publicAccount = (a) => ({
  id: a.id, platform: a.platform, name: a.name, handle: a.handle, avatar: a.avatar, profileUrl: a.profileUrl,
  expiresAt: a.expiresAt, needsReconnect: !!a.needsReconnect, createdAt: a.createdAt, color: a.color || null,
});

app.get('/api/status', guard, (req, res) => res.json({
  storage: store.storageMode(), baseUrl: config.BASE_URL, isLocal, cronConfigured: !!config.CRON_KEY,
  scheduler: scheduler.status(), serverTime: Date.now(), redirectBase: `${config.BASE_URL}/oauth/<platform>/callback`,
}));
app.get('/api/platforms', guard, (req, res) => res.json(platforms.publicInfo()));
app.get('/api/accounts', guard, (req, res) => res.json(store.db.accounts.map(publicAccount)));

function upsertAccounts(platformId, list) {
  const saved = [];
  for (const a of list) {
    let acc = store.db.accounts.find((x) => x.platform === platformId && x.externalId === a.externalId);
    if (!acc) { acc = { id: id(9), platform: platformId, externalId: a.externalId, createdAt: Date.now() }; store.db.accounts.push(acc); }
    Object.assign(acc, { name: a.name, handle: a.handle, avatar: a.avatar, profileUrl: a.profileUrl, expiresAt: a.expiresAt, needsReconnect: false });
    store.setCreds(acc, a.creds);
    saved.push(acc);
  }
  store.save();
  return saved;
}

// Credential-based platforms (Telegram, Discord, Bluesky, Mastodon)
app.post('/api/connect/:platform', guard, async (req, res) => {
  const p = platforms.byId[req.params.platform];
  if (!p || p.kind !== 'credentials' || !p.configured()) return res.status(404).json({ error: 'Unknown platform' });
  try {
    for (const f of p.fields) if (!f.optional && !(req.body[f.key] || '').trim()) throw new Error(`${f.label} is required`);
    const accs = upsertAccounts(p.id, await p.connect(req.body));
    res.json(accs.map(publicAccount));
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// OAuth platforms (X, LinkedIn, YouTube, Facebook, Instagram, Threads)
const oauthStates = new Map();
const redirectUri = (pid) => `${config.BASE_URL}/oauth/${pid}/callback`;
app.get('/oauth/:platform/start', (req, res) => {
  if (!authed(req)) return res.redirect('/');
  const p = platforms.byId[req.params.platform];
  if (!p || p.kind !== 'oauth') return res.redirect('/#accounts');
  if (!p.configured()) return res.redirect(`/#accounts?error=${encodeURIComponent(p.name + ' is not set up yet - add its app keys to the server settings (see README)')}`);
  const state = id(16), { verifier, challenge } = pkce();
  oauthStates.set(state, { platform: p.id, verifier, ts: Date.now() });
  for (const [k, v] of oauthStates) if (Date.now() - v.ts > 15 * 60 * 1000) oauthStates.delete(k);
  res.redirect(p.authUrl({ state, redirectUri: redirectUri(p.id), challenge }));
});
app.get('/oauth/:platform/callback', async (req, res) => {
  const back = (q) => res.redirect(`/#accounts?${q}`);
  if (!authed(req)) return res.redirect('/');
  const st = oauthStates.get(req.query.state);
  oauthStates.delete(req.query.state);
  if (req.query.error) return back(`error=${encodeURIComponent(req.query.error_description || req.query.error)}`);
  if (!st || st.platform !== req.params.platform) return back(`error=${encodeURIComponent('Login session expired, please try again')}`);
  const p = platforms.byId[st.platform];
  try {
    const accs = upsertAccounts(p.id, await p.callback({ code: req.query.code, redirectUri: redirectUri(p.id), verifier: st.verifier }));
    back(`connected=${encodeURIComponent(accs.map((a) => a.name).join(', '))}`);
  } catch (e) {
    console.error('[lola] OAuth error', p.id, e.message);
    back(`error=${encodeURIComponent(e.message)}`);
  }
});

app.delete('/api/accounts/:id', guard, (req, res) => {
  const i = store.db.accounts.findIndex((a) => a.id === req.params.id);
  if (i < 0) return res.sendStatus(404);
  store.db.accounts.splice(i, 1);
  store.save();
  res.json({ ok: true });
});

// ---------------- media ----------------
const upload = multer({
  storage: multer.diskStorage({
    destination: store.MEDIA_DIR,
    filename: (req, file, cb) => cb(null, id(10) + path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '')),
  }),
  limits: { fileSize: config.MAX_UPLOAD_MB * 1024 * 1024, files: 20 },
  fileFilter: (req, file, cb) => cb(null, /^(image|video)\//.test(file.mimetype)),
});
app.post('/api/media', guard, upload.array('files', 20), async (req, res) => {
  const out = [];
  try {
    for (const f of req.files || []) {
      const m = { id: id(9), name: Buffer.from(f.originalname, 'latin1').toString('utf8'), mime: f.mimetype, size: f.size, file: f.filename, publicToken: id(18), createdAt: Date.now() };
      await store.persistMedia(m);
      store.db.media.push(m);
      out.push(m);
    }
    store.save();
    res.json(out.map(publicMedia));
  } catch (e) { res.status(500).json({ error: e.message }); }
});
const publicMedia = (m) => ({ id: m.id, name: m.name, mime: m.mime, size: m.size, url: `/api/media/${m.id}/file` });
app.get('/api/media/:id/file', guard, async (req, res) => {
  const m = store.db.media.find((x) => x.id === req.params.id);
  if (!m) return res.sendStatus(404);
  try { res.type(m.mime).sendFile(await store.ensureMediaLocal(m)); } catch { res.sendStatus(404); }
});
function cleanupMedia() {
  const used = new Set(store.db.posts.flatMap((p) => p.media || []));
  const dayAgo = Date.now() - 86400 * 1000;
  for (const m of [...store.db.media]) {
    if (!used.has(m.id) && m.createdAt < dayAgo) { // unattached uploads older than a day
      store.db.media.splice(store.db.media.indexOf(m), 1);
      store.removeMediaFile(m);
    }
  }
}

// ---------------- posts ----------------
const publicPost = (p) => ({ ...p, mediaItems: (p.media || []).map((mid) => store.db.media.find((m) => m.id === mid)).filter(Boolean).map(publicMedia) });

app.get('/api/posts', guard, (req, res) => {
  const list = [...store.db.posts].sort((a, b) => (a.scheduledAt || a.createdAt) - (b.scheduledAt || b.createdAt));
  res.json(list.map(publicPost));
});

function applyBody(post, b) {
  post.text = String(b.text || '');
  post.overrides = b.overrides && typeof b.overrides === 'object' ? b.overrides : {};
  post.media = Array.isArray(b.media) ? b.media.filter((mid) => store.db.media.some((m) => m.id === mid)) : [];
  post.targets = Array.isArray(b.targets) ? b.targets.filter((aid) => store.db.accounts.some((a) => a.id === aid)) : [];
  post.options = b.options && typeof b.options === 'object' ? b.options : {};
  post.updatedAt = Date.now();
}
function finalize(post, mode, scheduledAt, res) {
  if (mode === 'draft') { post.status = 'draft'; post.scheduledAt = scheduledAt || null; return true; }
  if (!post.targets.length) { res.status(400).json({ error: 'Choose at least one account' }); return false; }
  const problems = scheduler.validatePost(post);
  if (Object.keys(problems).length) { res.status(400).json({ error: 'Some accounts cannot take this post yet', problems }); return false; }
  if (mode === 'now') post.scheduledAt = Date.now();
  else {
    if (!scheduledAt || Number.isNaN(+scheduledAt)) { res.status(400).json({ error: 'Pick a date and time' }); return false; }
    post.scheduledAt = +scheduledAt;
  }
  post.status = 'scheduled';
  return true;
}

app.post('/api/posts', guard, (req, res) => {
  const post = { id: id(9), createdAt: Date.now(), results: {} };
  applyBody(post, req.body);
  if (!finalize(post, req.body.mode, req.body.scheduledAt, res)) return;
  store.db.posts.push(post);
  store.save();
  if (post.status === 'scheduled' && post.scheduledAt <= Date.now()) setImmediate(scheduler.runDue);
  res.json(publicPost(post));
});

app.put('/api/posts/:id', guard, (req, res) => {
  const post = store.db.posts.find((p) => p.id === req.params.id);
  if (!post) return res.sendStatus(404);
  if (['publishing', 'published'].includes(post.status)) return res.status(400).json({ error: 'This post was already published' });
  const backup = JSON.stringify(post);
  applyBody(post, req.body);
  if (!finalize(post, req.body.mode, req.body.scheduledAt, res)) { Object.assign(post, JSON.parse(backup)); return; }
  store.save();
  if (post.status === 'scheduled' && post.scheduledAt <= Date.now()) setImmediate(scheduler.runDue);
  res.json(publicPost(post));
});

app.post('/api/posts/:id/retry', guard, (req, res) => {
  const post = store.db.posts.find((p) => p.id === req.params.id);
  if (!post || !['failed', 'partial'].includes(post.status)) return res.status(400).json({ error: 'Nothing to retry' });
  post.status = 'scheduled'; post.scheduledAt = Date.now();
  store.save();
  setImmediate(scheduler.runDue);
  res.json(publicPost(post));
});

app.post('/api/posts/:id/duplicate', guard, (req, res) => {
  const src = store.db.posts.find((p) => p.id === req.params.id);
  if (!src) return res.sendStatus(404);
  const post = { id: id(9), createdAt: Date.now(), updatedAt: Date.now(), results: {}, status: 'draft', scheduledAt: null,
    text: src.text, overrides: { ...src.overrides }, media: [...(src.media || [])], targets: [...src.targets], options: { ...src.options } };
  store.db.posts.push(post);
  store.save();
  res.json(publicPost(post));
});

app.delete('/api/posts/:id', guard, (req, res) => {
  const i = store.db.posts.findIndex((p) => p.id === req.params.id);
  if (i < 0) return res.sendStatus(404);
  if (store.db.posts[i].status === 'publishing') return res.status(400).json({ error: 'Publishing right now - try again in a moment' });
  store.db.posts.splice(i, 1);
  store.save();
  res.json({ ok: true });
});

// ---------------- front end ----------------
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html', maxAge: '1h' }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? `File too large (max ${config.MAX_UPLOAD_MB} MB)` : err.message });
  console.error(err);
  res.status(500).json({ error: err.message });
});

(async () => {
  await store.init();
  scheduler.start();
  setInterval(cleanupMedia, 6 * 3600 * 1000);
  const server = app.listen(config.PORT, () => console.log(`[lola] Lola Post running on ${config.BASE_URL} (port ${config.PORT})`));
  const stop = async () => { console.log('[lola] shutting down...'); server.close(); await store.flush(); process.exit(0); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
})();
