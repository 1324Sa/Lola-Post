// Platform registry
const list = [
  require('./x'), require('./linkedin'), require('./youtube'), require('./facebook'), require('./instagram'),
  require('./threads'), require('./telegram'), require('./discord'), require('./bluesky'), require('./mastodon'),
  require('./demo'),
];
const byId = Object.fromEntries(list.map((p) => [p.id, p]));

function publicInfo() {
  return list
    .filter((p) => p.id !== 'demo' || p.configured())
    .map((p) => ({
      id: p.id, name: p.name, short: p.short, color: p.color, kind: p.kind, limit: p.limit,
      configured: p.configured(), fields: p.fields || null, setupUrl: p.setupUrl || null, needsTitle: !!p.needsTitle,
    }));
}

module.exports = { list, byId, publicInfo };
