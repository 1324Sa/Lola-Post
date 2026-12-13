// The scheduler: every 15 seconds, publishes every post whose time has come.
const config = require('./config');
const store = require('./store');
const platforms = require('./platforms');

let running = false;
let lastRun = null;
let lastTokenCheck = 0;

async function freshCreds(acc) {
  const p = platforms.byId[acc.platform];
  let creds = store.getCreds(acc);
  if (!acc.expiresAt || !p.refresh) return creds;
  const early = (p.refreshEarlyDays ? p.refreshEarlyDays * 86400 : 300) * 1000;
  if (acc.expiresAt - Date.now() > early) return creds;
  let r = null;
  try { r = await p.refresh(creds); } catch (e) {
    if (acc.expiresAt > Date.now()) return creds; // still valid, try later
    acc.needsReconnect = true; store.save();
    throw new Error(`${p.name}: login expired, please reconnect this account (${e.message})`);
  }
  if (!r) {
    if (acc.expiresAt > Date.now()) return creds;
    acc.needsReconnect = true; store.save();
    throw new Error(`${p.name}: login expired, please reconnect this account in Accounts`);
  }
  store.setCreds(acc, r.creds);
  acc.expiresAt = r.expiresAt;
  acc.needsReconnect = false;
  store.save();
  return r.creds;
}

function mediaFor(post) {
  return (post.media || []).map((id) => store.db.media.find((m) => m.id === id)).filter(Boolean);
}
const textFor = (post, accId) => {
  const o = post.overrides && post.overrides[accId];
  return o && o.trim() ? o : post.text || '';
};

// Same checks the UI runs before scheduling
function validatePost(post) {
  const problems = {};
  const media = mediaFor(post);
  for (const accId of post.targets || []) {
    const acc = store.db.accounts.find((a) => a.id === accId);
    if (!acc) { problems[accId] = ['Account no longer connected']; continue; }
    const p = platforms.byId[acc.platform];
    const text = textFor(post, accId);
    const errs = [...p.validate({ text, media, options: post.options || {} })];
    if ([...text].length > p.limit) errs.push(`Text is ${[...text].length}/${p.limit} characters`);
    if (!text.trim() && !media.length) errs.push('Write something or add media');
    if (errs.length) problems[accId] = errs;
  }
  return problems;
}

async function publishPost(post) {
  post.status = 'publishing';
  post.results = post.results || {};
  store.save();
  const media = mediaFor(post);
  for (const accId of post.targets) {
    if (post.results[accId]?.status === 'published') continue;
    const acc = store.db.accounts.find((a) => a.id === accId);
    const at = Date.now();
    if (!acc) { post.results[accId] = { status: 'failed', error: 'Account no longer connected', at }; store.save(); continue; }
    const p = platforms.byId[acc.platform];
    try {
      const text = textFor(post, accId);
      const errs = p.validate({ text, media, options: post.options || {} });
      if (errs.length) throw new Error(errs.join('; '));
      const files = [];
      for (const m of media) {
        files.push({ path: await store.ensureMediaLocal(m), mime: m.mime, size: m.size, name: m.name, url: `${config.BASE_URL}/m/${m.publicToken}/${encodeURIComponent(m.name)}` });
      }
      const creds = await freshCreds(acc);
      const res = await p.publish({ account: acc, creds, text, media: files, options: post.options || {} });
      post.results[accId] = { status: 'published', id: res.id, url: res.url || acc.profileUrl || null, at: Date.now() };
      console.log(`[lola] published post ${post.id} to ${p.name} (${acc.name})`);
    } catch (e) {
      post.results[accId] = { status: 'failed', error: e.message, at: Date.now() };
      console.error(`[lola] FAILED post ${post.id} on ${p.name} (${acc.name}):`, e.message);
    }
    store.save();
  }
  const states = post.targets.map((id) => post.results[id]?.status);
  post.status = states.every((s) => s === 'published') ? 'published' : states.some((s) => s === 'published') ? 'partial' : 'failed';
  post.publishedAt = Date.now();
  store.save();
  return post;
}

async function runDue() {
  if (running) return;
  running = true;
  try {
    lastRun = Date.now();
    const due = store.db.posts
      .filter((p) => p.status === 'scheduled' && p.scheduledAt <= Date.now())
      .sort((a, b) => a.scheduledAt - b.scheduledAt);
    for (const post of due) await publishPost(post);

    // keep long-lived tokens (Instagram, Threads, X...) fresh even when nothing is posted - hourly
    if (Date.now() - lastTokenCheck > 3600 * 1000) {
      lastTokenCheck = Date.now();
      for (const acc of store.db.accounts) await freshCreds(acc).catch(() => {});
    }
  } catch (e) {
    console.error('[lola] scheduler error:', e);
  } finally { running = false; }
}

function start() {
  // A post left "publishing" by a crash/restart resumes (already-published accounts are skipped)
  for (const p of store.db.posts) if (p.status === 'publishing') p.status = 'scheduled';
  store.save();
  setInterval(runDue, 15000);
  setTimeout(runDue, 2000);
}

module.exports = { start, runDue, publishPost, validatePost, status: () => ({ running, lastRun }) };
