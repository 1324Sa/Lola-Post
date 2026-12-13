// LinkedIn - personal profile posting via "Share on LinkedIn" + "Sign In with LinkedIn using OpenID Connect" products
const fs = require('fs');
const config = require('../config');
const { request, sleep, isImage, isVideo, qs } = require('../http');

const SCOPES = 'openid profile email w_member_social';
const headers = (token) => ({
  Authorization: `Bearer ${token}`,
  'LinkedIn-Version': config.LINKEDIN_VERSION,
  'X-Restli-Protocol-Version': '2.0.0',
});

// LinkedIn "little text": reserved characters must be escaped; hashtags become hashtag entities
function littleText(text) {
  const esc = (s) => s.replace(/[\\|{}@\[\]()<>#*_~]/g, (c) => '\\' + c);
  let out = '', last = 0;
  for (const m of text.matchAll(/#([\p{L}\p{N}_]+)/gu)) {
    out += esc(text.slice(last, m.index)) + `{hashtag|\\#|${m[1]}}`;
    last = m.index + m[0].length;
  }
  return out + esc(text.slice(last));
}

async function uploadImage(token, owner, m) {
  const { body } = await request('LinkedIn', 'https://api.linkedin.com/rest/images?action=initializeUpload', {
    method: 'POST', headers: headers(token), json: { initializeUploadRequest: { owner } },
  });
  const { uploadUrl, image } = body.value;
  const r = await fetch(uploadUrl, { method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body: await fs.promises.readFile(m.path) });
  if (!r.ok) throw new Error(`LinkedIn: image upload failed (HTTP ${r.status})`);
  return image;
}

async function uploadVideo(token, owner, m) {
  const { body } = await request('LinkedIn', 'https://api.linkedin.com/rest/videos?action=initializeUpload', {
    method: 'POST', headers: headers(token),
    json: { initializeUploadRequest: { owner, fileSizeBytes: m.size, uploadCaptions: false, uploadThumbnail: false } },
  });
  const { video, uploadInstructions, uploadToken } = body.value;
  const fd = await fs.promises.open(m.path, 'r');
  const etags = [];
  try {
    for (const ins of uploadInstructions) {
      const len = ins.lastByte - ins.firstByte + 1;
      const buf = Buffer.alloc(len);
      await fd.read(buf, 0, len, ins.firstByte);
      const r = await fetch(ins.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: buf });
      if (!r.ok) throw new Error(`LinkedIn: video part upload failed (HTTP ${r.status})`);
      etags.push(r.headers.get('etag'));
    }
  } finally { await fd.close(); }
  await request('LinkedIn', 'https://api.linkedin.com/rest/videos?action=finalizeUpload', {
    method: 'POST', headers: headers(token),
    json: { finalizeUploadRequest: { video, uploadToken: uploadToken || '', uploadedPartIds: etags } },
  });
  return video;
}

module.exports = {
  id: 'linkedin', name: 'LinkedIn', short: 'in', color: '#0a66c2', kind: 'oauth', limit: 3000,
  setupUrl: 'https://www.linkedin.com/developers/apps',
  configured: () => !!(config.LINKEDIN_CLIENT_ID && config.LINKEDIN_CLIENT_SECRET),
  validate({ media }) {
    const errs = [];
    if (media.some(isVideo) && media.length > 1) errs.push('LinkedIn allows either images or 1 video');
    if (media.length > 20) errs.push('LinkedIn allows at most 20 images');
    return errs;
  },
  authUrl({ state, redirectUri }) {
    return `https://www.linkedin.com/oauth/v2/authorization?${qs({ response_type: 'code', client_id: config.LINKEDIN_CLIENT_ID, redirect_uri: redirectUri, state, scope: SCOPES })}`;
  },
  async callback({ code, redirectUri }) {
    const { body: tok } = await request('LinkedIn', 'https://www.linkedin.com/oauth/v2/accessToken', {
      method: 'POST',
      form: { grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: config.LINKEDIN_CLIENT_ID, client_secret: config.LINKEDIN_CLIENT_SECRET },
    });
    const { body: u } = await request('LinkedIn', 'https://api.linkedin.com/v2/userinfo', { headers: { Authorization: `Bearer ${tok.access_token}` } });
    return [{
      externalId: u.sub, name: u.name, handle: u.email || u.name, avatar: u.picture,
      profileUrl: 'https://www.linkedin.com/in/me/',
      creds: { accessToken: tok.access_token, refreshToken: tok.refresh_token, personUrn: `urn:li:person:${u.sub}` },
      expiresAt: Date.now() + (tok.expires_in || 5184000) * 1000, // ~60 days, then reconnect
    }];
  },
  async refresh(creds) {
    if (!creds.refreshToken) return null; // standard apps get no refresh token: user reconnects every ~60 days
    const { body: tok } = await request('LinkedIn', 'https://www.linkedin.com/oauth/v2/accessToken', {
      method: 'POST',
      form: { grant_type: 'refresh_token', refresh_token: creds.refreshToken, client_id: config.LINKEDIN_CLIENT_ID, client_secret: config.LINKEDIN_CLIENT_SECRET },
    });
    return { creds: { ...creds, accessToken: tok.access_token, refreshToken: tok.refresh_token || creds.refreshToken }, expiresAt: Date.now() + tok.expires_in * 1000 };
  },
  async publish({ creds, text, media }) {
    const token = creds.accessToken, owner = creds.personUrn;
    const post = {
      author: owner, commentary: littleText(text), visibility: 'PUBLIC',
      distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false,
    };
    const video = media.find(isVideo);
    if (video) {
      post.content = { media: { id: await uploadVideo(token, owner, video), title: video.name } };
      await sleep(8000); // give LinkedIn a moment to process the video
    } else if (media.length === 1) {
      post.content = { media: { id: await uploadImage(token, owner, media[0]), altText: '' } };
    } else if (media.length > 1) {
      const images = [];
      for (const m of media.filter(isImage)) images.push({ id: await uploadImage(token, owner, m), altText: '' });
      post.content = { multiImage: { images } };
    }
    let res, lastErr;
    for (let i = 0; i < (video ? 6 : 1); i++) { // videos may need a few tries while processing
      try { res = await request('LinkedIn', 'https://api.linkedin.com/rest/posts', { method: 'POST', headers: headers(token), json: post }); break; }
      catch (e) { lastErr = e; if (video) await sleep(10000); }
    }
    if (!res) throw lastErr;
    const urn = res.headers.get('x-restli-id') || res.headers.get('x-linkedin-id');
    return { id: urn, url: urn ? `https://www.linkedin.com/feed/update/${urn}/` : 'https://www.linkedin.com/in/me/recent-activity/all/' };
  },
  _littleText: littleText,
};
