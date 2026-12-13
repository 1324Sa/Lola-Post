// Bluesky - AT Protocol with an App Password (Settings > Privacy and security > App passwords)
const fs = require('fs');
const { request, isImage } = require('../http');

// Clickable links, hashtags and mentions need "facets" with UTF-8 byte offsets
function facets(text) {
  const out = [];
  const byte = (i) => Buffer.byteLength(text.slice(0, i), 'utf8');
  for (const m of text.matchAll(/https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)]/g))
    out.push({ index: { byteStart: byte(m.index), byteEnd: byte(m.index + m[0].length) }, features: [{ $type: 'app.bsky.richtext.facet#link', uri: m[0] }] });
  for (const m of text.matchAll(/(^|\s)#([\p{L}\p{N}_]+)/gu)) {
    const start = m.index + m[1].length;
    out.push({ index: { byteStart: byte(start), byteEnd: byte(start + 1 + m[2].length) }, features: [{ $type: 'app.bsky.richtext.facet#tag', tag: m[2] }] });
  }
  return out;
}

async function session(c) {
  const { body } = await request('Bluesky', `${c.service}/xrpc/com.atproto.server.createSession`, { method: 'POST', json: { identifier: c.handle, password: c.appPassword } });
  return body;
}

module.exports = {
  id: 'bluesky', name: 'Bluesky', short: 'BS', color: '#1185fe', kind: 'credentials', limit: 300,
  setupUrl: 'https://bsky.app/settings/app-passwords',
  fields: [
    { key: 'handle', label: 'Handle', placeholder: 'yourname.bsky.social' },
    { key: 'appPassword', label: 'App password (not your main password)', type: 'password', placeholder: 'xxxx-xxxx-xxxx-xxxx' },
    { key: 'service', label: 'Server (leave as is)', placeholder: 'https://bsky.social', optional: true },
  ],
  configured: () => true,
  validate({ media }) {
    const errs = [];
    if (media.some((m) => !isImage(m))) errs.push('Bluesky: Lola Post supports images only (no video) for Bluesky');
    if (media.length > 4) errs.push('Bluesky allows at most 4 images');
    if (media.some((m) => m.size > 1000000)) errs.push('Bluesky images must be under 1 MB each');
    return errs;
  },
  async connect(f) {
    const c = { handle: f.handle.replace(/^@/, '').trim(), appPassword: f.appPassword.trim(), service: (f.service || 'https://bsky.social').replace(/\/+$/, '') };
    const s = await session(c);
    let avatar = null, name = s.handle;
    try {
      const { body: p } = await request('Bluesky', `${c.service}/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(s.did)}`, { headers: { Authorization: `Bearer ${s.accessJwt}` } });
      avatar = p.avatar || null; name = p.displayName || s.handle;
    } catch { /* profile is optional */ }
    return [{ externalId: s.did, name, handle: '@' + s.handle, avatar, profileUrl: `https://bsky.app/profile/${s.handle}`, creds: c, expiresAt: null }];
  },
  async publish({ creds, text, media }) {
    const s = await session(creds);
    const auth = { Authorization: `Bearer ${s.accessJwt}` };
    const record = { $type: 'app.bsky.feed.post', text, createdAt: new Date().toISOString() };
    const f = facets(text);
    if (f.length) record.facets = f;
    if (media.length) {
      const images = [];
      for (const m of media) {
        const { body } = await request('Bluesky', `${creds.service}/xrpc/com.atproto.repo.uploadBlob`, { method: 'POST', headers: { ...auth, 'Content-Type': m.mime }, body: await fs.promises.readFile(m.path) });
        images.push({ alt: '', image: body.blob });
      }
      record.embed = { $type: 'app.bsky.embed.images', images };
    }
    const { body } = await request('Bluesky', `${creds.service}/xrpc/com.atproto.repo.createRecord`, { method: 'POST', headers: auth, json: { repo: s.did, collection: 'app.bsky.feed.post', record } });
    const rkey = body.uri.split('/').pop();
    return { id: body.uri, url: `https://bsky.app/profile/${s.handle}/post/${rkey}` };
  },
  _facets: facets,
};
