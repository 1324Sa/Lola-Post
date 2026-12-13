// Small fetch helpers shared by the platform connectors
const fs = require('fs');

class ApiError extends Error {
  constructor(platform, status, body) {
    let msg = typeof body === 'string' ? body : JSON.stringify(body);
    if (body && typeof body === 'object') {
      msg = body.error_description || body.error?.message || body.detail || body.message || body.title
        || (Array.isArray(body.errors) && (body.errors[0]?.message || body.errors[0]?.detail)) || body.description
        || (typeof body.error === 'string' ? body.error : msg);
    }
    super(`${platform}: ${msg} (HTTP ${status})`);
    this.status = status;
    this.body = body;
  }
}

async function request(platform, url, opts = {}) {
  const o = { ...opts, headers: { ...(opts.headers || {}) } };
  if (o.json !== undefined) {
    o.body = JSON.stringify(o.json);
    o.headers['Content-Type'] = 'application/json';
    delete o.json;
  }
  if (o.form !== undefined) {
    o.body = new URLSearchParams(Object.entries(o.form).filter(([, v]) => v !== undefined && v !== null)).toString();
    o.headers['Content-Type'] = 'application/x-www-form-urlencoded';
    delete o.form;
  }
  const r = await fetch(url, o);
  const text = await r.text();
  let body = text;
  try { body = text ? JSON.parse(text) : {}; } catch { /* not json */ }
  if (!r.ok) throw new ApiError(platform, r.status, body);
  return { status: r.status, headers: r.headers, body };
}

const fileBlob = async (path, mime) => new Blob([await fs.promises.readFile(path)], { type: mime });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isImage = (m) => m.mime.startsWith('image/');
const isVideo = (m) => m.mime.startsWith('video/');
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null)).toString();

module.exports = { request, ApiError, fileBlob, sleep, isImage, isVideo, qs };
