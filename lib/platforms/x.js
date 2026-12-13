// X (Twitter) - OAuth 2.0 with PKCE, API v2 posts + v2 chunked media upload
const fs = require('fs');
const config = require('../config');
const { request, sleep, isImage, isVideo, qs } = require('../http');

const API = 'https://api.x.com/2';
const SCOPES = 'tweet.read tweet.write users.read offline.access media.write';

function basic() {
  return config.X_CLIENT_SECRET
    ? { Authorization: 'Basic ' + Buffer.from(`${config.X_CLIENT_ID}:${config.X_CLIENT_SECRET}`).toString('base64') }
    : {};
}
async function me(token) {
  const { body } = await request('X', `${API}/users/me?user.fields=profile_image_url,username,name`, { headers: { Authorization: `Bearer ${token}` } });
  return body.data;
}
function toAccount(tok, u) {
  return {
    externalId: u.id, name: u.name, handle: '@' + u.username, avatar: u.profile_image_url,
    profileUrl: `https://x.com/${u.username}`,
    creds: { accessToken: tok.access_token, refreshToken: tok.refresh_token, username: u.username },
    expiresAt: Date.now() + (tok.expires_in || 7200) * 1000,
  };
}

async function uploadMedia(token, m) {
  const category = isVideo(m) ? 'tweet_video' : m.mime === 'image/gif' ? 'tweet_gif' : 'tweet_image';
  const auth = { Authorization: `Bearer ${token}` };
  const init = await request('X', `${API}/media/upload/initialize`, {
    method: 'POST', headers: auth, json: { media_type: m.mime, total_bytes: m.size, media_category: category },
  });
  const id = init.body.data.id;
  const CHUNK = 4 * 1024 * 1024;
  const fd = await fs.promises.open(m.path, 'r');
  try {
    for (let seg = 0, off = 0; off < m.size; seg++, off += CHUNK) {
      const len = Math.min(CHUNK, m.size - off);
      const buf = Buffer.alloc(len);
      await fd.read(buf, 0, len, off);
      const form = new FormData();
      form.append('segment_index', String(seg));
      form.append('media', new Blob([buf], { type: 'application/octet-stream' }), 'chunk');
      await request('X', `${API}/media/upload/${id}/append`, { method: 'POST', headers: auth, body: form });
    }
  } finally { await fd.close(); }
  const fin = await request('X', `${API}/media/upload/${id}/finalize`, { method: 'POST', headers: auth });
  let info = fin.body.data?.processing_info;
  for (let i = 0; info && ['pending', 'in_progress'].includes(info.state) && i < 120; i++) {
    await sleep((info.check_after_secs || 2) * 1000);
    const st = await request('X', `${API}/media/upload?${qs({ command: 'STATUS', media_id: id })}`, { headers: auth });
    info = st.body.data?.processing_info;
  }
  if (info && info.state === 'failed') throw new Error(`X: media processing failed (${info.error?.message || 'unknown'})`);
  return id;
}

module.exports = {
  id: 'x', name: 'X (Twitter)', short: 'X', color: '#e7e9ea', kind: 'oauth', limit: 280,
  setupUrl: 'https://developer.x.com/en/portal/dashboard',
  configured: () => !!config.X_CLIENT_ID,
  validate({ media }) {
    const errs = [];
    const vids = media.filter(isVideo);
    if (vids.length > 1 || (vids.length && media.length > 1)) errs.push('X allows either up to 4 images or 1 video');
    if (media.length > 4) errs.push('X allows at most 4 images');
    return errs;
  },
  authUrl({ state, redirectUri, challenge }) {
    return `https://x.com/i/oauth2/authorize?${qs({ response_type: 'code', client_id: config.X_CLIENT_ID, redirect_uri: redirectUri, scope: SCOPES, state, code_challenge: challenge, code_challenge_method: 'S256' })}`;
  },
  async callback({ code, redirectUri, verifier }) {
    const { body: tok } = await request('X', `${API}/oauth2/token`, {
      method: 'POST', headers: basic(),
      form: { code, grant_type: 'authorization_code', redirect_uri: redirectUri, code_verifier: verifier, client_id: config.X_CLIENT_ID },
    });
    return [toAccount(tok, await me(tok.access_token))];
  },
  async refresh(creds) {
    const { body: tok } = await request('X', `${API}/oauth2/token`, {
      method: 'POST', headers: basic(),
      form: { grant_type: 'refresh_token', refresh_token: creds.refreshToken, client_id: config.X_CLIENT_ID },
    });
    return { creds: { ...creds, accessToken: tok.access_token, refreshToken: tok.refresh_token || creds.refreshToken }, expiresAt: Date.now() + (tok.expires_in || 7200) * 1000 };
  },
  async publish({ creds, text, media }) {
    const ids = [];
    for (const m of media) ids.push(await uploadMedia(creds.accessToken, m));
    const payload = { text };
    if (ids.length) payload.media = { media_ids: ids };
    const { body } = await request('X', `${API}/tweets`, { method: 'POST', headers: { Authorization: `Bearer ${creds.accessToken}` }, json: payload });
    const id = body.data.id;
    return { id, url: `https://x.com/${creds.username || 'i'}/status/${id}` };
  },
};
