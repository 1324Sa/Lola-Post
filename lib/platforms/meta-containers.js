// Shared "container -> publish" flow used by Instagram and Threads.
// Both platforms download media from a PUBLIC URL, so Lola Post must be hosted online (not localhost).
const { request, sleep, isVideo } = require('../http');

module.exports = function containerPublisher({ platform, base, kinds }) {
  async function waitReady(id, token) {
    for (let i = 0; i < 90; i++) {
      const { body } = await request(platform, `${base()}/${id}?fields=status_code,status&access_token=${encodeURIComponent(token)}`);
      const st = body.status_code || body.status;
      if (!st || st === 'FINISHED' || st === 'PUBLISHED') return;
      if (st === 'ERROR' || st === 'EXPIRED') throw new Error(`${platform}: media processing failed (${body.status || st}). Check the file format.`);
      await sleep(5000);
    }
    throw new Error(`${platform}: media processing timed out`);
  }
  async function create(userId, token, form) {
    const { body } = await request(platform, `${base()}/${userId}/${kinds.create}`, { method: 'POST', form: { ...form, access_token: token } });
    return body.id;
  }
  return async function publish({ userId, token, text, media }) {
    if (media.some((m) => m.url.startsWith('http://localhost') || m.url.includes('127.0.0.1')))
      throw new Error(`${platform} needs Lola Post to be online (BASE_URL must be a public https address), because it downloads your media from a link.`);
    const item = (m, carousel) => {
      const f = carousel ? { is_carousel_item: 'true' } : {};
      if (isVideo(m)) { f.media_type = kinds.video(carousel); f.video_url = m.url; }
      else { if (kinds.imageType) f.media_type = 'IMAGE'; f.image_url = m.url; }
      return f;
    };
    let creationId;
    if (media.length === 0) {
      creationId = await create(userId, token, { media_type: 'TEXT', [kinds.textField]: text });
    } else if (media.length === 1) {
      creationId = await create(userId, token, { ...item(media[0], false), [kinds.textField]: text });
    } else {
      const children = [];
      for (const m of media) {
        const id = await create(userId, token, item(m, true));
        if (isVideo(m)) await waitReady(id, token);
        children.push(id);
      }
      creationId = await create(userId, token, { media_type: 'CAROUSEL', children: children.join(','), [kinds.textField]: text });
    }
    await waitReady(creationId, token);
    const { body } = await request(platform, `${base()}/${userId}/${kinds.publish}`, { method: 'POST', form: { creation_id: creationId, access_token: token } });
    let url = null;
    try {
      const p = await request(platform, `${base()}/${body.id}?fields=permalink&access_token=${encodeURIComponent(token)}`);
      url = p.body.permalink;
    } catch { /* permalink is optional */ }
    return { id: body.id, url };
  };
};
