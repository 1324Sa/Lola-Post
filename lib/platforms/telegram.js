// Telegram channel or group - via a bot you create with @BotFather (bot must be an admin of the channel)
const { request, fileBlob, isVideo } = require('../http');

const api = (token, method) => `https://api.telegram.org/bot${token}/${method}`;
const link = (chat, msg) => (chat.username ? `https://t.me/${chat.username}/${msg.message_id}` : null);

module.exports = {
  id: 'telegram', name: 'Telegram', short: 'TG', color: '#26a5e4', kind: 'credentials', limit: 4096,
  setupUrl: 'https://t.me/BotFather',
  fields: [
    { key: 'botToken', label: 'Bot token (from @BotFather)', type: 'password', placeholder: '123456:ABC-DEF...' },
    { key: 'chatId', label: 'Channel username or chat ID', placeholder: '@mychannel' },
  ],
  configured: () => true,
  validate({ media }) { return media.length > 10 ? ['Telegram allows at most 10 files per post'] : []; },
  async connect({ botToken, chatId }) {
    const { body: me } = await request('Telegram', api(botToken, 'getMe'));
    const { body: chat } = await request('Telegram', `${api(botToken, 'getChat')}?chat_id=${encodeURIComponent(chatId)}`);
    const c = chat.result;
    return [{
      externalId: String(c.id), name: c.title || c.username || chatId, handle: c.username ? '@' + c.username : String(c.id),
      avatar: null, profileUrl: c.username ? `https://t.me/${c.username}` : null,
      creds: { botToken, chatId: String(c.id), username: c.username || null, bot: me.result.username }, expiresAt: null,
    }];
  },
  async publish({ creds, text, media }) {
    const chat = { username: creds.username };
    const send = (method, form) => request('Telegram', api(creds.botToken, method), { method: 'POST', body: form });
    if (!media.length) {
      const { body } = await request('Telegram', api(creds.botToken, 'sendMessage'), { method: 'POST', json: { chat_id: creds.chatId, text } });
      return { id: String(body.result.message_id), url: link(chat, body.result) };
    }
    const captionFits = text.length <= 1024;
    let first;
    if (media.length === 1) {
      const m = media[0];
      const kind = isVideo(m) ? 'video' : m.mime.startsWith('image/') ? 'photo' : 'document';
      const f = new FormData();
      f.append('chat_id', creds.chatId);
      if (captionFits && text) f.append('caption', text);
      f.append(kind, await fileBlob(m.path, m.mime), m.name);
      const method = { video: 'sendVideo', photo: 'sendPhoto', document: 'sendDocument' }[kind];
      first = (await send(method, f)).body.result;
    } else {
      const f = new FormData();
      f.append('chat_id', creds.chatId);
      const group = [];
      for (let i = 0; i < media.length; i++) {
        const m = media[i];
        group.push({ type: isVideo(m) ? 'video' : 'photo', media: `attach://file${i}`, ...(i === 0 && captionFits && text ? { caption: text } : {}) });
        f.append(`file${i}`, await fileBlob(m.path, m.mime), m.name);
      }
      f.append('media', JSON.stringify(group));
      first = (await send('sendMediaGroup', f)).body.result[0];
    }
    if (!captionFits) await request('Telegram', api(creds.botToken, 'sendMessage'), { method: 'POST', json: { chat_id: creds.chatId, text } });
    return { id: String(first.message_id), url: link(chat, first) };
  },
};
