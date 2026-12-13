// Threads - Threads API (Meta)
const config = require('../config');
const { request, qs } = require('../http');
const containerPublisher = require('./meta-containers');

const G = () => 'https://graph.threads.net/v1.0';
const SCOPES = 'threads_basic,threads_content_publish';
const doPublish = containerPublisher({
  platform: 'Threads', base: G,
  kinds: { create: 'threads', publish: 'threads_publish', textField: 'text', imageType: true, video: () => 'VIDEO' },
});

module.exports = {
  id: 'threads', name: 'Threads', short: '@', color: '#c8c8c8', kind: 'oauth', limit: 500,
  setupUrl: 'https://developers.facebook.com/apps/',
  configured: () => !!(config.THREADS_APP_ID && config.THREADS_APP_SECRET),
  validate({ media }) { return media.length > 20 ? ['Threads allows at most 20 items'] : []; },
  authUrl({ state, redirectUri }) {
    return `https://threads.net/oauth/authorize?${qs({ client_id: config.THREADS_APP_ID, redirect_uri: redirectUri, scope: SCOPES, response_type: 'code', state })}`;
  },
  async callback({ code, redirectUri }) {
    const { body: short } = await request('Threads', 'https://graph.threads.net/oauth/access_token', {
      method: 'POST',
      form: { client_id: config.THREADS_APP_ID, client_secret: config.THREADS_APP_SECRET, grant_type: 'authorization_code', redirect_uri: redirectUri, code: code.replace(/#_$/, '') },
    });
    const { body: long } = await request('Threads', `https://graph.threads.net/access_token?${qs({ grant_type: 'th_exchange_token', client_secret: config.THREADS_APP_SECRET, access_token: short.access_token })}`);
    const { body: u } = await request('Threads', `${G()}/me?${qs({ fields: 'id,username,name,threads_profile_picture_url', access_token: long.access_token })}`);
    return [{
      externalId: u.id, name: u.name || u.username, handle: '@' + u.username, avatar: u.threads_profile_picture_url,
      profileUrl: `https://www.threads.net/@${u.username}`,
      creds: { accessToken: long.access_token, userId: u.id },
      expiresAt: Date.now() + (long.expires_in || 5184000) * 1000,
    }];
  },
  async refresh(creds) {
    const { body } = await request('Threads', `https://graph.threads.net/refresh_access_token?${qs({ grant_type: 'th_refresh_token', access_token: creds.accessToken })}`);
    return { creds: { ...creds, accessToken: body.access_token }, expiresAt: Date.now() + (body.expires_in || 5184000) * 1000 };
  },
  refreshEarlyDays: 10,
  publish: ({ creds, text, media }) => doPublish({ userId: creds.userId, token: creds.accessToken, text, media }),
};
