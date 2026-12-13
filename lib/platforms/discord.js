// Discord channel - via a channel Webhook (Channel settings > Integrations > Webhooks)
const { request, fileBlob } = require('../http');

module.exports = {
  id: 'discord', name: 'Discord', short: 'DC', color: '#5865f2', kind: 'credentials', limit: 2000,
  setupUrl: 'https://support.discord.com/hc/en-us/articles/228383668',
  fields: [{ key: 'webhookUrl', label: 'Channel webhook URL', type: 'password', placeholder: 'https://discord.com/api/webhooks/...' }],
  configured: () => true,
  validate({ media }) {
    const errs = [];
    if (media.length > 10) errs.push('Discord allows at most 10 files');
    if (media.some((m) => m.size > 10 * 1024 * 1024)) errs.push('Discord webhooks accept files up to 10 MB');
    return errs;
  },
  async connect({ webhookUrl }) {
    if (!/^https:\/\/(discord|discordapp)\.com\/api\/webhooks\//.test(webhookUrl)) throw new Error('That does not look like a Discord webhook URL');
    const { body: w } = await request('Discord', webhookUrl);
    return [{
      externalId: w.id, name: w.name, handle: `#channel ${w.channel_id}`, avatar: w.avatar ? `https://cdn.discordapp.com/avatars/${w.id}/${w.avatar}.png` : null,
      profileUrl: w.guild_id ? `https://discord.com/channels/${w.guild_id}/${w.channel_id}` : null,
      creds: { webhookUrl, guildId: w.guild_id, channelId: w.channel_id }, expiresAt: null,
    }];
  },
  async publish({ creds, text, media }) {
    const f = new FormData();
    f.append('payload_json', JSON.stringify({ content: text }));
    for (let i = 0; i < media.length; i++) f.append(`files[${i}]`, await fileBlob(media[i].path, media[i].mime), media[i].name);
    const { body } = await request('Discord', `${creds.webhookUrl}?wait=true`, { method: 'POST', body: f });
    return { id: body.id, url: creds.guildId ? `https://discord.com/channels/${creds.guildId}/${creds.channelId}/${body.id}` : null };
  },
};
