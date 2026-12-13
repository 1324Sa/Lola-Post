// Facebook Pages - Facebook Login, each Page you manage becomes a connected account
const config = require('../config');
const { request, fileBlob, isImage, isVideo, qs } = require('../http');

const G = () => `https://graph.facebook.com/${config.META_GRAPH_VERSION}`;
const SCOPES = 'pages_show_list,pages_read_engagement,pages_manage_posts';

module.exports = {
  id: 'facebook', name: 'Facebook Page', short: 'f', color: '#1877f2', kind: 'oauth', limit: 63206,
  setupUrl: 'https://developers.facebook.com/apps/',
  configured: () => !!(config.META_APP_ID && config.META_APP_SECRET),
  validate({ media }) {
    if (media.some(isVideo) && media.length > 1) return ['Facebook: post either images or 1 video'];
    return [];
  },
  authUrl({ state, redirectUri }) {
    return `https://www.facebook.com/${config.META_GRAPH_VERSION}/dialog/oauth?${qs({ client_id: config.META_APP_ID, redirect_uri: redirectUri, state, scope: SCOPES })}`;
  },
  async callback({ code, redirectUri }) {
    const { body: short } = await request('Facebook', `${G()}/oauth/access_token?${qs({ client_id: config.META_APP_ID, client_secret: config.META_APP_SECRET, redirect_uri: redirectUri, code })}`);
    const { body: long } = await request('Facebook', `${G()}/oauth/access_token?${qs({ grant_type: 'fb_exchange_token', client_id: config.META_APP_ID, client_secret: config.META_APP_SECRET, fb_exchange_token: short.access_token })}`);
    const { body } = await request('Facebook', `${G()}/me/accounts?${qs({ fields: 'id,name,access_token,picture{url},link', access_token: long.access_token, limit: 100 })}`);
    if (!body.data?.length) throw new Error('Facebook: no Pages found. You need to be an admin of a Facebook Page and allow access to it.');
    // Page tokens obtained from a long-lived user token do not expire
    return body.data.map((p) => ({
      externalId: p.id, name: p.name, handle: p.name, avatar: p.picture?.data?.url,
      profileUrl: p.link || `https://facebook.com/${p.id}`,
      creds: { pageId: p.id, pageToken: p.access_token }, expiresAt: null,
    }));
  },
  async publish({ creds, text, media }) {
    const { pageId, pageToken } = creds;
    const video = media.find(isVideo);
    if (video) {
      const f = new FormData();
      f.append('access_token', pageToken);
      f.append('description', text);
      f.append('source', await fileBlob(video.path, video.mime), video.name);
      const { body } = await request('Facebook', `https://graph-video.facebook.com/${config.META_GRAPH_VERSION}/${pageId}/videos`, { method: 'POST', body: f });
      return { id: body.id, url: `https://www.facebook.com/${pageId}/videos/${body.id}` };
    }
    const images = media.filter(isImage);
    if (images.length === 1) {
      const f = new FormData();
      f.append('access_token', pageToken);
      f.append('caption', text);
      f.append('source', await fileBlob(images[0].path, images[0].mime), images[0].name);
      const { body } = await request('Facebook', `${G()}/${pageId}/photos`, { method: 'POST', body: f });
      return { id: body.post_id || body.id, url: `https://www.facebook.com/${body.post_id || body.id}` };
    }
    const form = { access_token: pageToken, message: text };
    for (let i = 0; i < images.length; i++) {
      const f = new FormData();
      f.append('access_token', pageToken);
      f.append('published', 'false');
      f.append('source', await fileBlob(images[i].path, images[i].mime), images[i].name);
      const { body } = await request('Facebook', `${G()}/${pageId}/photos`, { method: 'POST', body: f });
      form[`attached_media[${i}]`] = JSON.stringify({ media_fbid: body.id });
    }
    const { body } = await request('Facebook', `${G()}/${pageId}/feed`, { method: 'POST', form });
    return { id: body.id, url: `https://www.facebook.com/${body.id}` };
  },
};
