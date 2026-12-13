// Lola Post - front end (no build step, plain JavaScript)
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const len = (s) => [...(s || '')].length;
const pad = (n) => String(n).padStart(2, '0');

const S = {
  platforms: [], accounts: [], posts: [], status: {},
  view: 'compose', calMonth: new Date(), histFilter: 'all',
  c: null, // compose state
};
const plat = (id) => S.platforms.find((p) => p.id === id) || { name: id, short: '?', color: '#888', limit: 99999 };
const acc = (id) => S.accounts.find((a) => a.id === id);

// ---------------- API ----------------
async function api(path, opts = {}) {
  const o = { ...opts, headers: { ...(opts.headers || {}) } };
  if (o.json !== undefined) { o.body = JSON.stringify(o.json); o.headers['Content-Type'] = 'application/json'; delete o.json; }
  const r = await fetch(path, o);
  const body = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/api/login') { showLogin(); throw new Error('Please log in'); }
  if (!r.ok) { const e = new Error(body.error || `Error ${r.status}`); e.body = body; throw e; }
  return body;
}
function toast(msg, kind = '') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => t.remove(), kind === 'bad' ? 7000 : 3500);
}

// ---------------- formatting ----------------
const fmtTime = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const fmtDate = (ms) => new Date(ms).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fmtShort = (ms) => new Date(ms).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const toInput = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
function relDay(ms) {
  const k = dayKey(ms), now = Date.now();
  if (k === dayKey(now)) return 'Today';
  if (k === dayKey(now + 86400000)) return 'Tomorrow';
  if (k === dayKey(now - 86400000)) return 'Yesterday';
  return fmtDate(ms);
}
function badge(pid) { const p = plat(pid); return `<span class="badge" style="background:${p.color}">${esc(p.short)}</span>`; }
function avatar(a, sm) {
  if (!a) return `<span class="avatar ${sm ? 'sm' : ''}"><span class="ph">?</span></span>`;
  const img = a.avatar ? `<img src="${esc(a.avatar)}" alt="" referrerpolicy="no-referrer" onerror="this.outerHTML='<span class=ph>•</span>'">` : `<span class="ph">${esc((a.name || '?')[0])}</span>`;
  return `<span class="avatar ${sm ? 'sm' : ''}" title="${esc(a.name)} · ${esc(plat(a.platform).name)}">${img}${badge(a.platform)}</span>`;
}
const mediaTag = (m, attrs = '') => (m.mime.startsWith('video/') ? `<video src="${m.url}" muted preload="metadata" ${attrs}></video>` : `<img src="${m.url}" alt="" loading="lazy" ${attrs}>`);

// ---------------- boot ----------------
function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); setTimeout(() => $('#password').focus(), 50); }
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { await api('/api/login', { method: 'POST', json: { password: $('#password').value } }); $('#password').value = ''; boot(); }
  catch (err) { $('#loginError').textContent = err.message; }
});

async function loadAll() {
  [S.platforms, S.accounts, S.posts, S.status] = await Promise.all([api('/api/platforms'), api('/api/accounts'), api('/api/posts'), api('/api/status')]);
  updateCounts();
}
async function boot() {
  const me = await api('/api/me');
  if (!me.authed) return showLogin();
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');
  await loadAll();
  if (!S.c) newCompose();
  route();
}
function updateCounts() {
  const q = S.posts.filter((p) => p.status === 'scheduled').length;
  const f = S.posts.filter((p) => ['failed', 'partial'].includes(p.status)).length;
  $('#queueCount').textContent = q || '';
  $('#failCount').textContent = f || '';
}
setInterval(() => { $('#clock').textContent = new Date().toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); }, 1000);
// keep lists fresh while the app is open
setInterval(async () => {
  if ($('#app').classList.contains('hidden') || document.hidden) return;
  try {
    const posts = await api('/api/posts');
    const changed = JSON.stringify(posts.map((p) => [p.id, p.status, p.updatedAt])) !== JSON.stringify(S.posts.map((p) => [p.id, p.status, p.updatedAt]));
    S.posts = posts; updateCounts();
    if (changed && S.view !== 'compose') render();
  } catch { /* offline */ }
}, 20000);

// ---------------- routing ----------------
window.addEventListener('hashchange', route);
function route() {
  const [view, query] = (location.hash.slice(1) || 'compose').split('?');
  S.view = ['compose', 'calendar', 'queue', 'published', 'accounts', 'settings'].includes(view) ? view : 'compose';
  const q = new URLSearchParams(query || '');
  if (q.get('connected')) toast(`Connected: ${q.get('connected')}`, 'ok');
  if (q.get('error')) toast(q.get('error'), 'bad');
  if (query) history.replaceState(null, '', `#${S.view}`);
  $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.view === S.view));
  render();
  window.scrollTo(0, 0);
}
function render() {
  ({ compose: renderCompose, calendar: renderCalendar, queue: renderQueue, published: renderPublished, accounts: renderAccounts, settings: renderSettings })[S.view]();
}

// ================= COMPOSE =================
function newCompose(preset = {}) {
  let saved = {};
  if (!preset.fresh) { try { saved = JSON.parse(localStorage.getItem('lola.compose') || '{}'); } catch { saved = {}; } }
  S.c = {
    editingId: null, text: saved.text || '', overrides: {}, media: [], targets: new Set(),
    options: { youtubeTitle: '', youtubePrivacy: 'public' }, mode: 'schedule',
    when: preset.when || nextSlot(), tab: 'all', uploading: 0, problems: null,
  };
  if (preset.text !== undefined) S.c.text = preset.text;
}
function nextSlot() { const d = new Date(Date.now() + 3600000); d.setMinutes(0, 0, 0); return d.getTime(); }
function saveComposeLocal() { try { if (!S.c.editingId) localStorage.setItem('lola.compose', JSON.stringify({ text: S.c.text })); } catch { /* storage unavailable */ } }

function editPost(p) {
  S.c = {
    editingId: p.id, text: p.text || '', overrides: { ...(p.overrides || {}) }, media: [...(p.mediaItems || [])],
    targets: new Set(p.targets || []), options: { youtubeTitle: '', youtubePrivacy: 'public', ...(p.options || {}) },
    mode: p.status === 'draft' ? 'draft' : 'schedule', when: p.scheduledAt && p.scheduledAt > Date.now() ? p.scheduledAt : nextSlot(),
    tab: 'all', uploading: 0, problems: null,
  };
  location.hash = '#compose';
  if (S.view === 'compose') render();
}

function renderCompose() {
  const c = S.c;
  const selected = [...c.targets].map(acc).filter(Boolean);
  const hasYT = selected.some((a) => a.platform === 'youtube');
  const title = c.editingId ? 'Edit post' : 'Create a post';
  $('#main').innerHTML = `
    <div class="page-head"><div><h1>${title}</h1><div class="muted">Write once, tune it per network, and send it now or at the exact minute you choose.</div></div>
      ${c.editingId ? '<button class="btn ghost" id="cancelEdit">✕ Cancel editing</button>' : ''}</div>
    ${!S.accounts.length ? `<div class="banner">No accounts connected yet. <a href="#accounts">Connect your accounts →</a></div>` : ''}
    <div class="compose">
      <div>
        <div class="card">
          <div class="row"><h2 style="margin:0">Post to</h2><span class="spacer"></span>
            ${S.accounts.length ? `<button class="btn small ghost" id="selAll">${selected.length === S.accounts.length ? 'Clear' : 'Select all'}</button>` : ''}</div>
          <div class="chips" style="margin-top:12px">
            ${S.accounts.map((a) => `<div class="chip ${c.targets.has(a.id) ? 'on' : ''} ${a.needsReconnect ? 'off-warn' : ''}" data-acc="${a.id}">
              ${avatar(a, true)}<span class="who">${esc(a.name)}<small>${esc(plat(a.platform).name)}</small></span></div>`).join('') || '<span class="muted">—</span>'}
          </div>
        </div>
        <div class="card">
          <div class="tabs" style="margin-top:0">
            <button class="tab ${c.tab === 'all' ? 'on' : ''}" data-tab="all">✎ Main text</button>
            ${selected.map((a) => `<button class="tab ${c.tab === a.id ? 'on' : ''}" data-tab="${a.id}">${badge(a.platform)} ${esc(a.name)} ${c.overrides[a.id]?.trim() ? '<span class="dot" title="Customized"></span>' : ''}</button>`).join('')}
          </div>
          ${c.tab === 'all'
            ? `<textarea id="text" dir="auto" placeholder="What do you want to share?">${esc(c.text)}</textarea>`
            : `<div class="muted" style="font-size:.82rem;margin-bottom:6px">Custom text for <b>${esc(acc(c.tab)?.name)}</b> only. Leave empty to use the main text.</div>
               <textarea id="text" dir="auto" placeholder="${esc(c.text || 'Custom text...')}">${esc(c.overrides[c.tab] || '')}</textarea>`}
          <div class="counters" id="counters"></div>
          <div style="margin-top:16px">
            <div class="drop" id="drop">📎 Drop photos or videos here, or <b>click to choose</b>
              <input type="file" id="file" multiple accept="image/*,video/*" hidden></div>
            <div class="thumbs" id="thumbs"></div>
          </div>
          ${hasYT ? `<div style="margin-top:16px" class="card" >
            <h3>${badge('youtube')} YouTube details</h3>
            <label class="field">Video title (required)<input id="ytTitle" dir="auto" maxlength="100" value="${esc(c.options.youtubeTitle)}"></label>
            <label class="field">Visibility<select id="ytPrivacy">
              ${['public', 'unlisted', 'private'].map((v) => `<option value="${v}" ${c.options.youtubePrivacy === v ? 'selected' : ''}>${v[0].toUpperCase() + v.slice(1)}</option>`).join('')}</select></label>
            <div class="muted" style="font-size:.8rem">The post text becomes the video description.</div></div>` : ''}
        </div>
        <div class="card when">
          <div class="seg" id="mode">
            <button data-mode="schedule" class="${c.mode === 'schedule' ? 'on' : ''}">🗓 Schedule</button>
            <button data-mode="now" class="${c.mode === 'now' ? 'on' : ''}">⚡ Publish now</button>
            <button data-mode="draft" class="${c.mode === 'draft' ? 'on' : ''}">📝 Draft</button>
          </div>
          ${c.mode === 'schedule' ? `
            <input type="datetime-local" id="when" value="${toInput(c.when)}">
            <div class="quick">
              <button class="btn small" data-q="1h">In 1 hour</button>
              <button class="btn small" data-q="tom9">Tomorrow 9:00</button>
              <button class="btn small" data-q="tom13">Tomorrow 13:00</button>
              <button class="btn small" data-q="+1d">+1 day</button>
              <button class="btn small" data-q="+1w">+1 week</button>
            </div>
            <div class="muted" id="whenText" style="font-size:.85rem"></div>` : ''}
          <div id="problems"></div>
          <button class="btn primary wide" id="submit" style="padding:13px">${c.mode === 'now' ? 'Publish now' : c.mode === 'draft' ? 'Save draft' : c.editingId ? 'Update schedule' : 'Schedule post'}</button>
        </div>
      </div>
      <div class="previews" id="previews"></div>
    </div>`;
  bindCompose();
  refreshComposeBits();
}

function bindCompose() {
  const c = S.c;
  $('#cancelEdit')?.addEventListener('click', () => { newCompose({ fresh: true }); render(); });
  $('#selAll')?.addEventListener('click', () => {
    if (c.targets.size === S.accounts.length) c.targets.clear(); else S.accounts.forEach((a) => c.targets.add(a.id));
    render();
  });
  $$('.chip[data-acc]').forEach((el) => el.addEventListener('click', () => {
    const id = el.dataset.acc;
    c.targets.has(id) ? c.targets.delete(id) : c.targets.add(id);
    if (!c.targets.has(c.tab)) c.tab = 'all';
    renderCompose();
  }));
  $$('.tab[data-tab]').forEach((el) => el.addEventListener('click', () => { c.tab = el.dataset.tab; renderCompose(); $('#text').focus(); }));
  $('#text').addEventListener('input', (e) => {
    if (c.tab === 'all') { c.text = e.target.value; saveComposeLocal(); } else c.overrides[c.tab] = e.target.value;
    refreshComposeBits();
  });
  const drop = $('#drop'), file = $('#file');
  drop.addEventListener('click', () => file.click());
  file.addEventListener('change', () => { uploadFiles([...file.files]); file.value = ''; });
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('hover'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('hover'); }));
  drop.addEventListener('drop', (e) => uploadFiles([...e.dataTransfer.files]));
  $('#ytTitle')?.addEventListener('input', (e) => { c.options.youtubeTitle = e.target.value; refreshComposeBits(); });
  $('#ytPrivacy')?.addEventListener('change', (e) => { c.options.youtubePrivacy = e.target.value; });
  $$('#mode button').forEach((b) => b.addEventListener('click', () => { c.mode = b.dataset.mode; renderCompose(); }));
  $('#when')?.addEventListener('input', (e) => { const t = new Date(e.target.value).getTime(); if (!Number.isNaN(t)) c.when = t; refreshComposeBits(); });
  $$('[data-q]').forEach((b) => b.addEventListener('click', () => {
    const d = new Date(), q = b.dataset.q;
    if (q === '1h') c.when = Date.now() + 3600000;
    if (q === 'tom9' || q === 'tom13') { d.setDate(d.getDate() + 1); d.setHours(q === 'tom9' ? 9 : 13, 0, 0, 0); c.when = d.getTime(); }
    if (q === '+1d') c.when += 86400000;
    if (q === '+1w') c.when += 7 * 86400000;
    $('#when').value = toInput(c.when);
    refreshComposeBits();
  }));
  $('#submit').addEventListener('click', submitPost);
}

function textFor(accId) { const o = S.c.overrides[accId]; return o && o.trim() ? o : S.c.text; }

// Same rules the server checks - shown live so problems are fixed before scheduling
function localProblems() {
  const c = S.c, out = [];
  const media = c.media;
  const vids = media.filter((m) => m.mime.startsWith('video/')).length;
  for (const id of c.targets) {
    const a = acc(id); if (!a) continue;
    const p = plat(a.platform), t = textFor(id), n = `${p.name} (${a.name})`;
    if (len(t) > p.limit) out.push(`${n}: text is ${len(t)}/${p.limit} characters`);
    if (!t.trim() && !media.length) out.push(`${n}: write something or add media`);
    if (a.needsReconnect) out.push(`${n}: login expired - reconnect it in Accounts`);
    if (a.platform === 'x' && (media.length > 4 || (vids && media.length > 1))) out.push(`${n}: up to 4 images or 1 video`);
    if (a.platform === 'youtube') { if (vids !== 1) out.push(`${n}: needs exactly 1 video`); if (!c.options.youtubeTitle.trim()) out.push(`${n}: add a video title`); }
    if (a.platform === 'instagram') { if (!media.length) out.push(`${n}: needs a photo or video`); if (media.some((m) => m.mime.startsWith('image/') && m.mime !== 'image/jpeg')) out.push(`${n}: images must be JPEG`); }
    if (a.platform === 'bluesky') { if (vids) out.push(`${n}: images only`); if (media.length > 4) out.push(`${n}: up to 4 images`); if (media.some((m) => m.size > 1e6)) out.push(`${n}: each image must be under 1 MB`); }
    if (a.platform === 'linkedin' && vids && media.length > 1) out.push(`${n}: images or 1 video, not both`);
    if (a.platform === 'facebook' && vids && media.length > 1) out.push(`${n}: images or 1 video, not both`);
    if (a.platform === 'discord' && media.some((m) => m.size > 10 * 1024 * 1024)) out.push(`${n}: files must be under 10 MB`);
  }
  return out;
}

function refreshComposeBits() {
  const c = S.c;
  const selected = [...c.targets].map(acc).filter(Boolean);
  // counters
  const seen = new Set();
  $('#counters').innerHTML = selected.filter((a) => { const k = a.platform + '|' + (c.overrides[a.id]?.trim() ? a.id : ''); if (seen.has(k)) return false; seen.add(k); return true; })
    .map((a) => { const p = plat(a.platform), n = len(textFor(a.id)); return `<span class="counter ${n > p.limit ? 'over' : ''}">${badge(a.platform)} ${n}/${p.limit}</span>`; }).join('');
  // thumbs
  $('#thumbs').innerHTML = c.media.map((m, i) => `<div class="thumb">${mediaTag(m)}<button class="x" data-rm="${i}" title="Remove">✕</button><span class="tag">${(m.size / 1048576).toFixed(1)} MB</span></div>`).join('')
    + Array.from({ length: c.uploading }, () => '<div class="thumb loading">Uploading…</div>').join('');
  $$('[data-rm]').forEach((b) => b.addEventListener('click', () => { c.media.splice(+b.dataset.rm, 1); refreshComposeBits(); }));
  // when text
  if ($('#whenText')) {
    const diff = c.when - Date.now();
    $('#whenText').innerHTML = diff < 0 ? '<span style="color:var(--warn)">This time has passed - it will be published immediately.</span>'
      : `Goes out <b>${relDay(c.when)}</b> at <b>${fmtTime(c.when)}</b> · in ${humanIn(diff)}`;
  }
  // problems
  const probs = c.mode === 'draft' ? [] : localProblems();
  $('#problems').innerHTML = probs.length ? `<div class="problems"><b>Fix before sending:</b><ul style="margin:6px 0 0;padding-left:18px">${probs.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>` : '';
  // previews
  $('#previews').innerHTML = selected.length ? selected.map(previewCard).join('')
    : `<div class="pv empty"><div class="big">👀</div>Choose accounts on the left to see how your post will look on each one.</div>`;
}
function humanIn(ms) {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60); if (h < 48) return `${h} h ${m % 60} min`;
  return `${Math.round(h / 24)} days`;
}
function previewCard(a) {
  const p = plat(a.platform), t = textFor(a.id), chars = [...t];
  const shown = chars.length > p.limit ? esc(chars.slice(0, p.limit).join('')) + `<span class="overflow">${esc(chars.slice(p.limit).join(''))}</span>` : esc(t);
  const media = S.c.media.slice(0, 4);
  return `<div class="pv"><div class="pv-head">${avatar(a)}<div class="who"><b>${esc(a.name)}</b><small>${esc(a.handle || '')}</small></div></div>
    ${a.platform === 'youtube' ? `<div style="font-weight:700;margin-bottom:6px" dir="auto">${esc(S.c.options.youtubeTitle || 'Video title…')}</div>` : ''}
    <div class="pv-text" dir="auto">${shown || '<span class="muted">Your text will appear here…</span>'}</div>
    ${media.length ? `<div class="pv-media n${media.length}">${media.map((m) => mediaTag(m)).join('')}</div>` : ''}
    <div class="pv-foot"><span>${esc(p.name)}</span><span>${len(t)}/${p.limit}</span></div></div>`;
}

function uploadFiles(files) {
  const c = S.c;
  files = files.filter((f) => /^(image|video)\//.test(f.type));
  if (!files.length) return toast('Only photos and videos can be attached', 'bad');
  c.uploading += files.length; refreshComposeBits();
  const fd = new FormData();
  files.forEach((f) => fd.append('files', f));
  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/api/media');
  xhr.upload.onprogress = (e) => { if (e.lengthComputable) $$('.thumb.loading').forEach((el) => { el.textContent = `Uploading ${Math.round((e.loaded / e.total) * 100)}%`; }); };
  xhr.onload = () => {
    c.uploading -= files.length;
    let body = {}; try { body = JSON.parse(xhr.responseText); } catch { /* */ }
    if (xhr.status === 200) c.media.push(...body); else toast(body.error || 'Upload failed', 'bad');
    if (S.view === 'compose') refreshComposeBits();
  };
  xhr.onerror = () => { c.uploading -= files.length; toast('Upload failed - check your connection', 'bad'); refreshComposeBits(); };
  xhr.send(fd);
}

async function submitPost() {
  const c = S.c;
  if (c.uploading) return toast('Wait for uploads to finish', 'bad');
  if (c.mode !== 'draft') {
    if (!c.targets.size) return toast('Choose at least one account', 'bad');
    const probs = localProblems();
    if (probs.length) return toast('Fix the problems listed first', 'bad');
  }
  const body = {
    text: c.text, overrides: Object.fromEntries(Object.entries(c.overrides).filter(([k, v]) => c.targets.has(k) && v.trim())),
    media: c.media.map((m) => m.id), targets: [...c.targets], options: c.options, mode: c.mode, scheduledAt: c.when,
  };
  const btn = $('#submit'); btn.disabled = true;
  try {
    const post = c.editingId ? await api(`/api/posts/${c.editingId}`, { method: 'PUT', json: body }) : await api('/api/posts', { method: 'POST', json: body });
    toast(c.mode === 'now' ? 'Publishing now… check Published in a moment' : c.mode === 'draft' ? 'Draft saved' : `Scheduled for ${relDay(post.scheduledAt)} at ${fmtTime(post.scheduledAt)}`, 'ok');
    try { localStorage.removeItem('lola.compose'); } catch { /* */ }
    newCompose({ fresh: true });
    await loadAll();
    location.hash = c.mode === 'now' ? '#published' : '#queue';
    if (S.view !== 'compose') render();
  } catch (e) {
    const pr = e.body?.problems;
    const extra = pr ? Object.entries(pr).map(([id, errs]) => `${acc(id)?.name || id}: ${errs.join(', ')}`).join(' · ') : '';
    toast(`${e.message}${extra ? ' — ' + extra : ''}`, 'bad');
    btn.disabled = false;
  }
}

// ================= QUEUE =================
function postRow(p, { showDate = false } = {}) {
  const t = p.scheduledAt || p.createdAt;
  const media = (p.mediaItems || []).slice(0, 5);
  return `<div class="item">
    <div class="time">${p.scheduledAt ? fmtTime(p.scheduledAt) : '—'}<small>${showDate && p.scheduledAt ? new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' }) : ''}</small></div>
    <div class="body">
      <div class="row"><span class="status ${p.status}">${p.status}</span><div class="accs">${p.targets.map((id) => avatar(acc(id) || { name: 'Removed', platform: '?' }, true)).join('')}</div></div>
      <div class="txt" dir="auto">${esc(p.text) || '<span class="muted">(media only)</span>'}</div>
      ${media.length ? `<div class="mini-media">${media.map((m) => mediaTag(m)).join('')}</div>` : ''}
    </div>
    <div class="actions">
      <button class="btn small" data-act="edit" data-id="${p.id}">Edit</button>
      ${p.status === 'scheduled' ? `<button class="btn small" data-act="now" data-id="${p.id}">Send now</button>` : ''}
      <button class="btn small" data-act="dup" data-id="${p.id}">Duplicate</button>
      <button class="btn small danger" data-act="del" data-id="${p.id}">Delete</button>
    </div></div>`;
}
function renderQueue() {
  const upcoming = S.posts.filter((p) => p.status === 'scheduled' || p.status === 'publishing').sort((a, b) => a.scheduledAt - b.scheduledAt);
  const drafts = S.posts.filter((p) => p.status === 'draft').sort((a, b) => b.updatedAt - a.updatedAt);
  const groups = {};
  for (const p of upcoming) (groups[dayKey(p.scheduledAt)] ||= []).push(p);
  $('#main').innerHTML = `
    <div class="page-head"><div><h1>Queue</h1><div class="muted">${upcoming.length} scheduled · ${drafts.length} drafts</div></div>
      <a class="btn primary" href="#compose" id="newBtn">+ New post</a></div>
    ${upcoming.length ? Object.entries(groups).map(([k, list]) => `<div class="day"><div class="day-title">${relDay(list[0].scheduledAt)}</div>${list.map((p) => postRow(p)).join('')}</div>`).join('')
      : `<div class="card empty"><div class="big">🗓</div>Nothing scheduled yet. <a href="#compose">Write your first post</a>.</div>`}
    ${drafts.length ? `<div class="day"><div class="day-title">Drafts</div>${drafts.map((p) => postRow(p, { showDate: true })).join('')}</div>` : ''}`;
  bindRowActions();
}
function bindRowActions() {
  $$('[data-act]').forEach((b) => b.addEventListener('click', async () => {
    const p = S.posts.find((x) => x.id === b.dataset.id);
    const act = b.dataset.act;
    try {
      if (act === 'edit') return editPost(p);
      if (act === 'del') { if (!confirm('Delete this post?')) return; await api(`/api/posts/${p.id}`, { method: 'DELETE' }); toast('Deleted'); }
      if (act === 'dup') { const np = await api(`/api/posts/${p.id}/duplicate`, { method: 'POST' }); await loadAll(); return editPost(S.posts.find((x) => x.id === np.id)); }
      if (act === 'now') {
        if (!confirm('Publish this post right now?')) return;
        await api(`/api/posts/${p.id}`, { method: 'PUT', json: { ...p, media: p.media, mode: 'now' } }); toast('Publishing now…', 'ok');
      }
      if (act === 'retry') { await api(`/api/posts/${p.id}/retry`, { method: 'POST' }); toast('Retrying the failed accounts…', 'ok'); setTimeout(() => loadAll().then(render), 4000); }
      await loadAll(); render();
    } catch (e) { toast(e.message, 'bad'); }
  }));
}

// ================= PUBLISHED =================
function renderPublished() {
  let list = S.posts.filter((p) => ['published', 'partial', 'failed'].includes(p.status)).sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0));
  const usedPlats = [...new Set(list.flatMap((p) => p.targets.map((id) => acc(id)?.platform).filter(Boolean)))];
  const f = S.histFilter;
  if (f === 'problems') list = list.filter((p) => p.status !== 'published');
  else if (f !== 'all') list = list.filter((p) => p.targets.some((id) => acc(id)?.platform === f));
  const groups = {};
  for (const p of list) (groups[dayKey(p.publishedAt)] ||= []).push(p);
  $('#main').innerHTML = `
    <div class="page-head"><div><h1>Published</h1><div class="muted">Everything Lola Post has sent, with a link to each live post.</div></div>
      <div class="filters">
        <button class="tab ${f === 'all' ? 'on' : ''}" data-f="all">All</button>
        <button class="tab ${f === 'problems' ? 'on' : ''}" data-f="problems">⚠ Problems</button>
        ${usedPlats.map((pid) => `<button class="tab ${f === pid ? 'on' : ''}" data-f="${pid}">${badge(pid)} ${esc(plat(pid).name)}</button>`).join('')}
      </div></div>
    ${list.length ? Object.entries(groups).map(([k, ps]) => `<div class="day"><div class="day-title">${relDay(ps[0].publishedAt)}</div>${ps.map(historyRow).join('')}</div>`).join('')
      : '<div class="card empty"><div class="big">📭</div>Nothing here yet.</div>'}`;
  $$('[data-f]').forEach((b) => b.addEventListener('click', () => { S.histFilter = b.dataset.f; renderPublished(); }));
  bindRowActions();
}
function historyRow(p) {
  const media = (p.mediaItems || []).slice(0, 5);
  return `<div class="item">
    <div class="time">${fmtTime(p.publishedAt)}<small>${p.scheduledAt ? 'planned ' + fmtTime(p.scheduledAt) : ''}</small></div>
    <div class="body">
      <span class="status ${p.status}">${p.status}</span>
      <div class="txt" dir="auto">${esc(p.text) || '<span class="muted">(media only)</span>'}</div>
      ${media.length ? `<div class="mini-media">${media.map((m) => mediaTag(m)).join('')}</div>` : ''}
      <div class="results">${p.targets.map((id) => {
        const a = acc(id), r = (p.results || {})[id] || {};
        return `<div class="result">${avatar(a || { name: 'Removed account', platform: '?' }, true)}<span>${esc(a?.name || 'Removed account')}</span><span class="spacer"></span>
          ${r.status === 'published' ? (r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">View post ↗</a>` : '<span style="color:var(--ok)">✓ Sent</span>')
            : `<span class="err" title="${esc(r.error)}">✕ ${esc((r.error || 'Not sent').slice(0, 140))}</span>`}</div>`;
      }).join('')}</div>
    </div>
    <div class="actions">
      ${p.status !== 'published' ? `<button class="btn small" data-act="retry" data-id="${p.id}">↻ Retry failed</button>` : ''}
      <button class="btn small" data-act="dup" data-id="${p.id}">Post again</button>
      <button class="btn small danger" data-act="del" data-id="${p.id}">Remove</button>
    </div></div>`;
}

// ================= CALENDAR =================
function renderCalendar() {
  const m = S.calMonth, y = m.getFullYear(), mo = m.getMonth();
  const first = new Date(y, mo, 1), start = new Date(first); start.setDate(1 - first.getDay());
  const byDay = {};
  for (const p of S.posts) {
    const t = ['published', 'partial', 'failed'].includes(p.status) ? p.publishedAt : p.scheduledAt;
    if (t) (byDay[dayKey(t)] ||= []).push({ p, t });
  }
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const k = dayKey(d.getTime()), items = (byDay[k] || []).sort((a, b) => a.t - b.t);
    cells.push(`<div class="cell ${d.getMonth() !== mo ? 'other' : ''} ${k === dayKey(Date.now()) ? 'today' : ''}" data-day="${d.getTime()}">
      <span class="n">${d.getDate()}</span>
      ${items.slice(0, 3).map(({ p, t }) => `<div class="pill ${p.status}" data-post="${p.id}" title="${esc(p.text)}">${fmtTime(t)} ${esc((p.text || '📎').slice(0, 40))}</div>`).join('')}
      ${items.length > 3 ? `<div class="more">+${items.length - 3} more</div>` : ''}</div>`);
  }
  $('#main').innerHTML = `
    <div class="page-head"><div class="cal-head">
      <button class="btn small" id="prev">‹</button><h2>${first.toLocaleDateString([], { month: 'long', year: 'numeric' })}</h2><button class="btn small" id="next">›</button>
      <button class="btn small ghost" id="today">Today</button></div>
      <div class="muted" style="font-size:.85rem">Click a day to plan a post for it · click a post to open it</div></div>
    <div class="cal">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => `<div class="dow">${d}</div>`).join('')}${cells.join('')}</div>`;
  $('#prev').onclick = () => { S.calMonth = new Date(y, mo - 1, 1); renderCalendar(); };
  $('#next').onclick = () => { S.calMonth = new Date(y, mo + 1, 1); renderCalendar(); };
  $('#today').onclick = () => { S.calMonth = new Date(); renderCalendar(); };
  $$('.cell').forEach((el) => el.addEventListener('click', (e) => {
    const pill = e.target.closest('[data-post]');
    if (pill) {
      const p = S.posts.find((x) => x.id === pill.dataset.post);
      if (['scheduled', 'draft'].includes(p.status)) return editPost(p);
      S.histFilter = 'all'; location.hash = '#published'; return;
    }
    const d = new Date(+el.dataset.day); d.setHours(9, 0, 0, 0);
    if (dayKey(d.getTime()) === dayKey(Date.now()) && d.getTime() < Date.now()) d.setTime(nextSlot());
    if (d.getTime() < Date.now()) return toast('That day has passed', 'bad');
    const keep = S.c && !S.c.editingId ? S.c : null;
    if (!keep) newCompose({ fresh: true });
    S.c.when = d.getTime(); S.c.mode = 'schedule';
    location.hash = '#compose';
  }));
}

// ================= ACCOUNTS =================
function renderAccounts() {
  const st = S.status;
  $('#main').innerHTML = `
    <div class="page-head"><div><h1>Accounts</h1><div class="muted">Connect each account once. Lola Post keeps the logins fresh and posts for you.</div></div></div>
    <h2>Connected (${S.accounts.length})</h2>
    ${S.accounts.length ? `<div class="grid">${S.accounts.map((a) => {
      const days = a.expiresAt ? Math.round((a.expiresAt - Date.now()) / 86400000) : null;
      const autoRefresh = ['x', 'youtube', 'instagram', 'threads'].includes(a.platform);
      const warn = a.needsReconnect ? '⚠ Login expired - reconnect' : (!autoRefresh && days !== null && days < 10 ? `⚠ Login ends in ${days} days - reconnect soon` : '');
      return `<div class="card"><div class="acc">${avatar(a)}<div class="who"><b>${esc(a.name)}</b><small>${esc(a.handle || '')} · ${esc(plat(a.platform).name)}</small>${warn ? `<div class="warn">${warn}</div>` : ''}</div></div>
        <div class="row" style="margin-top:12px">
          ${a.profileUrl ? `<a class="btn small" href="${esc(a.profileUrl)}" target="_blank" rel="noopener">Open ↗</a>` : ''}
          ${plat(a.platform).kind === 'oauth' ? `<a class="btn small" href="/oauth/${a.platform}/start">Reconnect</a>` : ''}
          <span class="spacer"></span><button class="btn small danger" data-rmacc="${a.id}">Remove</button></div></div>`;
    }).join('')}</div>` : '<div class="card empty">No accounts yet - add one below.</div>'}
    <h2 style="margin-top:28px">Add an account</h2>
    <div class="grid">${S.platforms.map((p) => `<div class="card plat"><div class="top">${badge(p.id)}<b>${esc(p.name)}</b></div>
      <div class="muted" style="font-size:.82rem">${p.kind === 'oauth' ? (p.configured ? 'Sign in and allow access.' : 'Needs its developer app keys on the server first (see README).') : 'Connect with a token - takes a minute.'}</div>
      ${p.kind === 'oauth'
        ? (p.configured ? `<a class="btn primary" href="/oauth/${p.id}/start">Connect ${esc(p.name)}</a>` : `<button class="btn" disabled>Setup needed</button>`)
        : `<button class="btn primary" data-cred="${p.id}">Connect ${esc(p.name)}</button>`}
      ${p.setupUrl ? `<a href="${esc(p.setupUrl)}" target="_blank" rel="noopener" style="font-size:.8rem">Where to get access ↗</a>` : ''}
    </div>`).join('')}</div>
    ${st.isLocal ? '<div class="banner" style="margin-top:20px">You are running on this computer (localhost). Instagram and Threads need Lola Post online to fetch your media, and posts only go out while this computer is on. See README → “Put it online”.</div>' : ''}`;
  $$('[data-rmacc]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Remove this account from Lola Post? Scheduled posts will skip it.')) return;
    await api(`/api/accounts/${b.dataset.rmacc}`, { method: 'DELETE' });
    await loadAll(); renderAccounts();
  }));
  $$('[data-cred]').forEach((b) => b.addEventListener('click', () => credForm(plat(b.dataset.cred))));
}
function credForm(p) {
  openModal(`<h2>${badge(p.id)} Connect ${esc(p.name)}</h2>
    <form id="credForm">
      ${p.fields.map((f) => `<label class="field">${esc(f.label)}<input name="${f.key}" type="${f.type || 'text'}" placeholder="${esc(f.placeholder || '')}" ${f.optional ? '' : 'required'} autocomplete="off"></label>`).join('')}
      <p class="error" id="credErr"></p>
      <div class="row"><span class="spacer"></span><button type="button" class="btn ghost" id="mclose">Cancel</button><button class="btn primary" type="submit">Connect</button></div>
    </form>`);
  $('#mclose').onclick = closeModal;
  $('#credForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    const btn = e.target.querySelector('[type=submit]'); btn.disabled = true; btn.textContent = 'Checking…';
    try {
      const accs = await api(`/api/connect/${p.id}`, { method: 'POST', json: data });
      closeModal(); toast(`Connected: ${accs.map((a) => a.name).join(', ')}`, 'ok');
      await loadAll(); renderAccounts();
    } catch (err) { $('#credErr').textContent = err.message; btn.disabled = false; btn.textContent = 'Connect'; }
  });
}
function openModal(html) { $('#modalCard').innerHTML = html; $('#modal').classList.remove('hidden'); }
function closeModal() { $('#modal').classList.add('hidden'); }
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });

// ================= SETTINGS =================
function renderSettings() {
  const st = S.status;
  const oauth = S.platforms.filter((p) => p.kind === 'oauth');
  $('#main').innerHTML = `
    <div class="page-head"><div><h1>Settings</h1><div class="muted">How Lola Post is running.</div></div>
      <button class="btn" id="logout">Log out</button></div>
    <div class="card"><h2>Status</h2><div class="kv">
      <span class="muted">Address</span><span><code>${esc(st.baseUrl)}</code></span>
      <span class="muted">Data is saved in</span><span>${esc(st.storage)}</span>
      <span class="muted">Scheduler</span><span>Checks every 15 seconds · last check ${st.scheduler?.lastRun ? fmtShort(st.scheduler.lastRun) : '—'}</span>
      <span class="muted">Wake-up pings</span><span>${st.cronConfigured ? '✓ CRON_KEY set (GitHub Actions keeps the server awake)' : 'Not set - fine on an always-on server'}</span>
      <span class="muted">Your time zone</span><span>${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)} - all times are shown in it</span>
    </div></div>
    <div class="card"><h2>Redirect URLs for developer apps</h2>
      <p class="muted" style="margin-top:0">Paste these into each platform's developer app as the “redirect / callback URL”.</p>
      <div class="kv">${oauth.map((p) => `<span>${badge(p.id)} ${esc(p.name)} ${p.configured ? '✓' : ''}</span><span><code>${esc(st.baseUrl)}/oauth/${p.id}/callback</code></span>`).join('')}</div></div>
    <div class="card"><h2>Phone app</h2>
      ${/LolaPostApp/.test(navigator.userAgent)
        ? '<p class="muted" style="margin-top:0">You are using the Lola Post Android app.</p><a class="btn" href="https://localhost/?change=1">Change server address</a>'
        : '<p class="muted" style="margin:0">Download <b>LolaPost.apk</b> from the GitHub repo’s Releases page, or open this address in Chrome on Android → ⋮ → <b>Install app</b>.</p>'}</div>`;
  $('#logout').onclick = async () => { await api('/api/logout', { method: 'POST' }); showLogin(); };
}

// PWA
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
boot().catch((e) => { console.error(e); });
