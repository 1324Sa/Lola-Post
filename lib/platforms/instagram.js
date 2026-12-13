// Instagram (professional account: Business or Creator) - "Instagram API with Instagram Login"
const config = require('../config');
const { request, isVideo, qs } = require('../http');
const containerPublisher = require('./meta-containers');

const G = () => `https://graph.instagram.com/${config.META_GRAPH_VERSION}`;
const SCOPES = 'instagram_business_basic,instagram_business_content_publish';
const doPublish = containerPublisher({
  platform: 'Instagram', base: G,
  kinds: { create: 'media', publish: 'media_publish', textField: 'caption', imageType: false, video: (carousel) => (carousel ? 'VIDEO' : 'REELS') },
});

module.exports = {
  id: 'instagram', name: 'Instagram', short: 'IG', color: '#e1306c', kind: 'oauth', limit: 2200,
  setupUrl: 'https://developers.facebook.com/apps/',
  configured: () => !!(config.INSTAGRAM_APP_ID && config.INSTAGRAM_APP_SECRET),
  validate({ media }) {
    const errs = [];
    if (!media.length) errs.push('Instagram needs at least 1 photo or video');
    if (media.length > 10) errs.push('Instagram allows at most 10 items');
    if (media.some((m) => m.mime.startsWith('image/') && m.mime !== 'image/jpeg')) errs.push('Instagram only accepts JPEG images (.jpg)');
    return errs;
  },
  authUrl({ state, redirectUri }) {
    return `https://www.instagram.com/oauth/authorize?${qs({ client_id: config.INSTAGRAM_APP_ID, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES, state })}`;
  },
  async callback({ code, redirectUri }) {
    const { body } = await request('Instagram', 'https://api.instagram.com/oauth/access_token', {
      method: 'POST',
      form: { client_id: config.INSTAGRAM_APP_ID, client_secret: config.INSTAGRAM_APP_SECRET, grant_type: 'authorization_code', redirect_uri: redirectUri, code: code.replace(/#_$/, '') },
    });
    const short = body.data ? body.data[0] : body;
    const { body: long } = await request('Instagram', `https://graph.instagram.com/access_token?${qs({ grant_type: 'ig_exchange_token', client_secret: config.INSTAGRAM_APP_SECRET, access_token: short.access_token })}`);
    const { body: u } = await request('Instagram', `${G()}/me?${qs({ fields: 'user_id,username,name,profile_picture_url', access_token: long.access_token })}`);
    return [{
      externalId: String(u.user_id || u.id), name: u.name || u.username, handle: '@' + u.username, avatar: u.profile_picture_url,
      profileUrl: `https://www.instagram.com/${u.username}/`,
      creds: { accessToken: long.access_token, userId: String(u.user_id || u.id) },
      expiresAt: Date.now() + (long.expires_in || 5184000) * 1000,
    }];
  },
  async refresh(creds) {
    const { body } = await request('Instagram', `https://graph.instagram.com/refresh_access_token?${qs({ grant_type: 'ig_refresh_token', access_token: creds.accessToken })}`);
    return { creds: { ...creds, accessToken: body.access_token }, expiresAt: Date.now() + (body.expires_in || 5184000) * 1000 };
  },
  refreshEarlyDays: 10, // long-lived tokens: refresh when <10 days left
  publish: ({ creds, text, media }) => doPublish({ userId: creds.userId, token: creds.accessToken, text, media }),
};
