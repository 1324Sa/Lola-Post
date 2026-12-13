// Encrypts account tokens at rest (AES-256-GCM) and signs login sessions (HMAC-SHA256)
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('./config');

let secret = config.APP_SECRET;
if (!secret) {
  // Local fallback: generate once and keep it in the data folder
  const f = path.join(config.DATA_DIR, 'secret.key');
  fs.mkdirSync(config.DATA_DIR, { recursive: true });
  if (fs.existsSync(f)) secret = fs.readFileSync(f, 'utf8').trim();
  else {
    secret = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(f, secret);
    console.warn('[lola] APP_SECRET not set - generated one in data/secret.key. Set APP_SECRET when hosting online.');
  }
}
const KEY = crypto.createHash('sha256').update('enc:' + secret).digest();
const SIGN = crypto.createHash('sha256').update('sig:' + secret).digest();

function encrypt(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
}
function decrypt(str) {
  if (!str) return {};
  const [iv, tag, data] = str.split('.').map((s) => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', KEY, iv);
  d.setAuthTag(tag);
  return JSON.parse(Buffer.concat([d.update(data), d.final()]).toString('utf8'));
}
function sign(value) {
  const mac = crypto.createHmac('sha256', SIGN).update(value).digest('base64url');
  return `${value}.${mac}`;
}
function verify(signed) {
  if (!signed || !signed.includes('.')) return null;
  const i = signed.lastIndexOf('.');
  const value = signed.slice(0, i);
  const expected = sign(value);
  const a = Buffer.from(expected), b = Buffer.from(signed);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return value;
}
const id = (n = 12) => crypto.randomBytes(n).toString('base64url');
function pkce() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

module.exports = { encrypt, decrypt, sign, verify, id, pkce };
