// YouTube - Google OAuth + resumable video upload (YouTube Data API v3)
const fs = require('fs');
const config = require('../config');
const { request, isVideo, qs } = require('../http');

const SCOPES = 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly';

module.exports = {
  id: 'youtube', name: 'YouTube', short: 'YT', color: '#ff0033', kind: 'oauth', limit: 5000,
  setupUrl: 'https://console.cloud.google.com/apis/credentials',
  needsTitle: true,
  configured: () => !!(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET),
  validate({ media, options }) {
    const errs = [];
    if (media.filter(isVideo).length !== 1) errs.push('YouTube needs exactly 1 video');
    if (!(options.youtubeTitle || '').trim()) errs.push('YouTube needs a video title');
    if ((options.youtubeTitle || '').length > 100) errs.push('YouTube title max 100 characters');
    return errs;
  },
  authUrl({ state, redirectUri }) {
    return `https://accounts.google.com/o/oauth2/v2/auth?${qs({ client_id: config.GOOGLE_CLIENT_ID, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state })}`;
  },
  async callback({ code, redirectUri }) {
    const { body: tok } = await request('YouTube', 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      form: { code, client_id: config.GOOGLE_CLIENT_ID, client_secret: config.GOOGLE_CLIENT_SECRET, redirect_uri: redirectUri, grant_type: 'authorization_code' },
    });
    const { body } = await request('YouTube', 'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { Authorization: `Bearer ${tok.access_token}` } });
    if (!body.items?.length) throw new Error('YouTube: this Google account has no YouTube channel yet');
    return body.items.map((ch) => ({
      externalId: ch.id, name: ch.snippet.title, handle: ch.snippet.customUrl || ch.snippet.title,
      avatar: ch.snippet.thumbnails?.default?.url, profileUrl: `https://www.youtube.com/channel/${ch.id}`,
      creds: { accessToken: tok.access_token, refreshToken: tok.refresh_token },
      expiresAt: Date.now() + (tok.expires_in || 3600) * 1000,
    }));
  },
  async refresh(creds) {
    const { body: tok } = await request('YouTube', 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      form: { client_id: config.GOOGLE_CLIENT_ID, client_secret: config.GOOGLE_CLIENT_SECRET, refresh_token: creds.refreshToken, grant_type: 'refresh_token' },
    });
    return { creds: { ...creds, accessToken: tok.access_token }, expiresAt: Date.now() + (tok.expires_in || 3600) * 1000 };
  },
  async publish({ creds, text, media, options }) {
    const video = media.find(isVideo);
    const meta = {
      snippet: { title: options.youtubeTitle.trim(), description: text, categoryId: '22' },
      status: { privacyStatus: options.youtubePrivacy || 'public', selfDeclaredMadeForKids: false },
    };
    const init = await request('YouTube', 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
      method: 'POST',
      headers: { Authorization: `Bearer ${creds.accessToken}`, 'X-Upload-Content-Type': video.mime, 'X-Upload-Content-Length': String(video.size) },
      json: meta,
    });
    const uploadUrl = init.headers.get('location');
    const r = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${creds.accessToken}`, 'Content-Type': video.mime, 'Content-Length': String(video.size) },
      body: fs.createReadStream(video.path), duplex: 'half',
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`YouTube: upload failed - ${body.error?.message || r.status}`);
    return { id: body.id, url: `https://youtu.be/${body.id}` };
  },
};
