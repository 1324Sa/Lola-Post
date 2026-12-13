// Mastodon - any instance, with an access token (Preferences > Development > New application, scope write:statuses write:media)
const { request, fileBlob, sleep } = require('../http');

module.exports = {
  id: 'mastodon', name: 'Mastodon', short: 'M', color: '#6364ff', kind: 'credentials', limit: 500,
  setupUrl: 'https://docs.joinmastodon.org/client/token/',
  fields: [
    { key: 'instance', label: 'Instance URL', placeholder: 'https://mastodon.social' },
    { key: 'accessToken', label: 'Access token', type: 'password' },
  ],
  configured: () => true,
  validate({ media }) { return media.length > 4 ? ['Mastodon allows at most 4 files'] : []; },
  async connect(f) {
    const instance = f.instance.trim().replace(/\/+$/, '').replace(/^(?!https?:\/\/)/, 'https://');
    const { body: u } = await request('Mastodon', `${instance}/api/v1/accounts/verify_credentials`, { headers: { Authorization: `Bearer ${f.accessToken.trim()}` } });
    return [{ externalId: u.id, name: u.display_name || u.username, handle: '@' + u.acct, avatar: u.avatar, profileUrl: u.url, creds: { instance, accessToken: f.accessToken.trim() }, expiresAt: null }];
  },
  async publish({ creds, text, media }) {
    const auth = { Authorization: `Bearer ${creds.accessToken}` };
    const ids = [];
    for (const m of media) {
      const f = new FormData();
      f.append('file', await fileBlob(m.path, m.mime), m.name);
      let { body } = await request('Mastodon', `${creds.instance}/api/v2/media`, { method: 'POST', headers: auth, body: f });
      for (let i = 0; !body.url && i < 60; i++) { await sleep(3000); body = (await request('Mastodon', `${creds.instance}/api/v1/media/${body.id}`, { headers: auth })).body; }
      ids.push(body.id);
    }
    const { body } = await request('Mastodon', `${creds.instance}/api/v1/statuses`, { method: 'POST', headers: auth, json: { status: text, media_ids: ids } });
    return { id: body.id, url: body.url };
  },
};
