// Cloudflare Pages "advanced mode" worker for the book.
// build.mjs puts `const BOOK_VERSION` and `const BOOK_HTML` in front of this file and writes dist/_worker.js.
//
// Needs in the Pages project settings:
//   KV binding   CODES        (stores which devices use which code; one write per new device)
//   Secret       SIGNING_KEY  (the same text that make_codes.mjs uses; never change it after selling)
//   Variable     MAX_DEVICES  (optional, default 3)
//   Payments (Wayl): secret WAYL_API_KEY; variables WAYL_ENV, PRICE_IQD, SALES_OPEN, SITE_ORIGIN ... see the "payments" section below.
//   A code made by a test payment is a REAL code for the same SIGNING_KEY: run test payments only in a separate project with its own key.
//
// A code looks like  AWL-XXXXX-XXXXX-XXXXX-XXXXX : 10 random characters + 10 characters of signature.
// The worker re-computes the signature, so it needs no list of codes. Only the devices are stored.

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0 O 1 I
const enc = new TextEncoder();

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex',
};
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: JSON_HEADERS });

// ---------- crypto helpers (HMAC-SHA256) ----------
async function hmac(secret, message) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
}
function b64u(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64uToString(str) {
  const pad = '='.repeat((4 - (str.length % 4)) % 4);
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}
function sameText(a, b) { // constant time
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ---------- codes ----------
async function tagFor(secret, rand) {
  const bytes = await hmac(secret, 'code:' + rand);
  let t = '';
  for (let i = 0; i < 10; i++) t += ALPHA[bytes[i] & 31];
  return t;
}
/** returns the 10 random characters of a valid code, or null */
async function readCode(secret, input) {
  if (typeof input !== 'string' || input.length > 80) return null;
  const up = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (up.length !== 23 || !up.startsWith('AWL')) return null;
  const rand = up.slice(3, 13);
  const tag = up.slice(13);
  for (const ch of rand + tag) if (!ALPHA.includes(ch)) return null;
  return sameText(tag, await tagFor(secret, rand)) ? rand : null;
}

// ---------- device tokens ----------
async function makeToken(secret, payload) {
  const p = b64u(enc.encode(JSON.stringify(payload)));
  return p + '.' + b64u(await hmac(secret, 'tok:' + p));
}
async function readToken(secret, token) {
  if (typeof token !== 'string') return null;
  const [p, sig] = token.split('.');
  if (!p || !sig) return null;
  if (!sameText(sig, b64u(await hmac(secret, 'tok:' + p)))) return null;
  try { return JSON.parse(b64uToString(p)); } catch { return null; }
}

// ---------- request handling ----------
function configured(env) {
  return env && env.SIGNING_KEY && String(env.SIGNING_KEY).trim() && env.CODES && typeof env.CODES.get === 'function';
}
const secretOf = (env) => String(env.SIGNING_KEY).trim(); // a pasted key may carry a stray space or new line

/**
 * checks the bearer token and that the code is not stopped.
 * withDevice: also that this device is still on the code's list (only /api/check asks for it).
 *
 * Why the book itself never depends on the device list: Cloudflare KV is "eventually consistent".
 * A fresh write can take a minute or more to be seen everywhere, and a "not found" can be remembered for a while.
 * So a list may look stale or empty for a moment. That must never lock a paying buyer out of the book.
 * A stopped code ("r:" key) is different: an r: key can only look missing, never look present by mistake.
 */
async function authorise(request, env, withDevice) {
  const auth = request.headers.get('authorization') || '';
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  const t = m ? await readToken(secretOf(env), m[1].trim()) : null;
  if (!t || !t.c || !t.d) return { error: json({ error: 'bad_token' }, 401) };
  if (await env.CODES.get('r:' + t.c)) return { error: json({ error: 'revoked' }, 403) };
  if (withDevice) {
    const rec = await env.CODES.get('c:' + t.c, 'json');
    if (!rec || !Array.isArray(rec.devices) || !rec.devices.some((d) => d.id === t.d)) {
      return { error: json({ error: 'device_removed' }, 403) };
    }
  }
  return { rand: t.c, deviceId: t.d };
}

async function activate(request, env) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }
  const deviceId = String(body.deviceId || '');
  if (!/^[A-Za-z0-9-]{16,64}$/.test(deviceId)) return json({ error: 'bad_request' }, 400);

  const rand = await readCode(secretOf(env), body.code);
  if (!rand) return json({ error: 'invalid' }, 401);
  if (await env.CODES.get('r:' + rand)) return json({ error: 'revoked' }, 403);

  const max = Math.max(1, parseInt(env.MAX_DEVICES || '3', 10) || 3);
  const rec = (await env.CODES.get('c:' + rand, 'json')) || { devices: [] };
  if (!rec.devices.some((d) => d.id === deviceId)) {
    if (rec.devices.length >= max) return json({ error: 'limit', max }, 403);
    rec.devices.push({ id: deviceId, at: new Date().toISOString(), label: String(body.label || '').slice(0, 80) });
    await env.CODES.put('c:' + rand, JSON.stringify(rec));
  }
  const token = await makeToken(secretOf(env), { c: rand, d: deviceId });
  return json({ token, version: BOOK_VERSION });
}

async function check(request, env) {
  const a = await authorise(request, env, true);
  if (a.error) return a.error;
  return json({ ok: true, version: BOOK_VERSION });
}

async function book(request, env) {
  const a = await authorise(request, env, false);
  if (a.error) return a.error;
  return new Response(BOOK_HTML, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex',
      'x-book-version': BOOK_VERSION,
    },
  });
}

// ---------- payments (Wayl) ----------
// The marketing site lives on another origin (SITE_ORIGIN). Flow:
//   buy page --(plain HTML form POST)--> /api/checkout --(303)--> Wayl payment page --(redirect)--> SITE_ORIGIN/thanks.html?referenceId=...
//   thanks page --(GET)--> /api/order?ref=...  : asks Wayl for the link status and, only if it is paid, returns the code.
// The code is NOT stored anywhere: it is recomputed from the order's reference id and the signing key.
// The reference id is a secret (128 random bits) that only the buyer's browser and Wayl know.
// Variables:  WAYL_API_KEY (secret), WAYL_ENV ('test' by default, 'live' only in the real project), PRICE_IQD, SALES_OPEN ('true' to sell),
//             SITE_ORIGIN (e.g. https://example.com), OLD_PRICES (optional, comma list of earlier prices still honoured),
//             TURNSTILE_SECRET (optional), WAYL_API (optional, tests only).
const WAYL_DEFAULT = 'https://api.thewayl.com';
const PAID_STATUSES = ['complete', 'delivered'];
const WAIT_STATUSES = ['created', 'pending', 'processing'];
const LINK_MINUTES = 60; // must match linkExpiresIn below and the text on the thanks page

const isLive = (env) => String(env.WAYL_ENV || 'test').trim().toLowerCase() === 'live';
const refPrefix = (env) => (isLive(env) ? 'awl' : 'awt'); // a test reference is never accepted by the live project, and the other way round
const salesOpen = (env) => String(env.SALES_OPEN || '').trim().toLowerCase() === 'true';
const priceOf = (env) => { const n = parseInt(env.PRICE_IQD, 10); return Number.isFinite(n) && n >= 1000 ? n : 0; };
const acceptedTotals = (env) => [priceOf(env), ...String(env.OLD_PRICES || '').split(',').map((x) => parseInt(x, 10))].filter((n) => Number.isFinite(n) && n >= 1000);
const siteOrigin = (env) => { try { const u = new URL(String(env.SITE_ORIGIN || '').trim()); return /^https?:$/.test(u.protocol) ? u.origin : ''; } catch { return ''; } };
function payConfigured(env) {
  return configured(env) && env.WAYL_API_KEY && String(env.WAYL_API_KEY).trim() && priceOf(env) && siteOrigin(env);
}
function toHex(bytes) { let s = ''; for (const b of bytes) s += b.toString(16).padStart(2, '0'); return s; }
function randomHex(n) { return toHex(crypto.getRandomValues(new Uint8Array(n))); }

async function refTag(secret, body) { // body = "awl_<32 hex>"
  const bytes = await hmac(secret, 'ref:' + body);
  let t = '';
  for (let i = 0; i < 8; i++) t += ALPHA[bytes[i] & 31];
  return t;
}
async function makeRef(env) {
  const body = refPrefix(env) + '_' + randomHex(16);
  return body + '_' + (await refTag(secretOf(env), body));
}
/** a reference this project made, or null. Nothing else is ever sent to Wayl or turned into a code. */
async function readRef(env, input) {
  if (typeof input !== 'string' || input.length > 60) return null;
  const m = /^(awl|awt)_([0-9a-f]{32})_([A-Z2-9]{8})$/.exec(input);
  if (!m || m[1] !== refPrefix(env)) return null;
  return sameText(m[3], await refTag(secretOf(env), m[1] + '_' + m[2])) ? input : null;
}
async function orderRand(env, ref) { // the 10 random characters of this order's code
  const bytes = await hmac(secretOf(env), 'order:' + ref);
  let r = '';
  for (let i = 0; i < 10; i++) r += ALPHA[bytes[i] & 31];
  return r;
}
async function prettyCode(env, rand) {
  return 'AWL-' + (rand + (await tagFor(secretOf(env), rand))).match(/.{5}/g).join('-');
}
const whSecret = async (env, ref) => toHex(await hmac(secretOf(env), 'wh:' + ref));

/** one call to Wayl. Never returns Wayl's body to a visitor and never logs the key. status 0 = could not reach Wayl. */
async function wayl(env, method, path, body) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetch(String(env.WAYL_API || WAYL_DEFAULT).replace(/\/+$/, '') + path, {
      method,
      headers: { 'X-WAYL-AUTHENTICATION': String(env.WAYL_API_KEY).trim(), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctl.signal,
    });
    let data = null;
    try { data = await res.json(); } catch { /* not json */ }
    return { status: res.status, data };
  } catch {
    return { status: 0, data: null };
  } finally { clearTimeout(timer); }
}

function cors(env, request, extra = {}) {
  const origin = siteOrigin(env);
  const h = { ...JSON_HEADERS, ...extra };
  if (origin && request.headers.get('origin') === origin) { h['access-control-allow-origin'] = origin; h['vary'] = 'Origin'; }
  return h;
}
const jsonCors = (env, request, obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: cors(env, request) });
const backToBuy = (env, why) => new Response(null, { status: 303, headers: { location: siteOrigin(env) + '/buy.html?err=' + why, 'cache-control': 'no-store' } });

async function payConfig(request, env) {
  return jsonCors(env, request, { open: !!(salesOpen(env) && payConfigured(env)), price: priceOf(env) || null, test: !isLive(env) });
}

async function checkout(request, env) {
  if (!siteOrigin(env)) return json({ error: 'pay_not_configured' }, 503); // nowhere safe to send the visitor back to
  if (!salesOpen(env)) return backToBuy(env, 'closed');
  if (!payConfigured(env)) return backToBuy(env, 'unavailable');
  let form;
  try { form = await request.formData(); } catch { return backToBuy(env, 'bad'); }
  if (!['on', '1', 'yes', 'true'].includes(String(form.get('agree') || '').toLowerCase())) return backToBuy(env, 'consent');
  if (env.TURNSTILE_SECRET) {
    const body = new URLSearchParams({ secret: String(env.TURNSTILE_SECRET).trim(), response: String(form.get('cf-turnstile-response') || ''), remoteip: request.headers.get('cf-connecting-ip') || '' });
    let ok = false;
    try {
      const v = await fetch(String(env.TURNSTILE_URL || 'https://challenges.cloudflare.com/turnstile/v0/siteverify'), { method: 'POST', body });
      ok = !!(await v.json()).success;
    } catch { /* treat as failed */ }
    if (!ok) return backToBuy(env, 'captcha');
  }

  const ref = await makeRef(env);
  const total = priceOf(env);
  const r = await wayl(env, 'POST', '/api/v1/links', {
    env: isLive(env) ? 'live' : 'test',
    referenceId: ref,
    total,
    currency: 'IQD',
    lineItem: [{ label: 'الكتاب التفاعلي «أوّل الخطوات»', amount: total, type: 'increase' }],
    webhookUrl: new URL('/api/wayl-webhook', request.url).href,
    webhookSecret: await whSecret(env, ref),
    redirectionUrl: siteOrigin(env) + '/thanks.html',
    linkExpiresIn: LINK_MINUTES + 'm',
  });
  const d = r.data && r.data.data;
  const payUrl = d && typeof d.url === 'string' ? d.url : '';
  const urlOk = /^https:\/\//.test(payUrl) || (!isLive(env) && /^http:\/\/localhost[:/]/.test(payUrl)); // plain http only for the local test mock
  if (!(r.status === 200 || r.status === 201) || !d || d.referenceId !== ref || !urlOk) return backToBuy(env, 'unavailable');
  return new Response(null, { status: 303, headers: { location: payUrl, 'cache-control': 'no-store' } });
}

/** the one place that decides what an order is. Used by the thanks page and by the webhook. */
async function inspectOrder(env, ref) {
  const rand = await orderRand(env, ref);
  if (await env.CODES.get('r:' + rand)) return { state: 'refunded' };
  const r = await wayl(env, 'GET', '/api/v1/links/' + encodeURIComponent(ref));
  if (r.status === 404) return { state: 'unknown' };
  const d = r.data && r.data.data;
  if (r.status !== 200 || !d) return { state: 'pending', retry: true }; // our trouble or Wayl's: never "failed", never a code
  if (d.referenceId !== undefined && d.referenceId !== ref) return { state: 'unknown' };
  const status = String(d.status || '').toLowerCase();
  if (PAID_STATUSES.includes(status)) {
    if (!acceptedTotals(env).includes(Math.round(Number(d.total)))) return { state: 'unknown' };
    return { state: 'ok', code: await prettyCode(env, rand) };
  }
  if (status === 'returned') {
    await env.CODES.put('r:' + rand, '1'); // the buyer was paid back: stop the code on every device
    return { state: 'refunded' };
  }
  if (status === 'rejected') return { state: 'failed' };
  if (status === 'cancelled') return { state: 'expired' };
  if (WAIT_STATUSES.includes(status)) {
    const made = Date.parse(d.createdAt);
    if (Number.isFinite(made) && Date.now() - made > (LINK_MINUTES + 10) * 60000) return { state: 'expired' };
    return { state: 'pending' };
  }
  return { state: 'pending', waylStatus: String(d.status || '').slice(0, 40) }; // a status we do not know yet: never a code
}

async function order(request, env) {
  if (!payConfigured(env)) return jsonCors(env, request, { error: 'pay_not_configured' }, 503);
  const ref = await readRef(env, new URL(request.url).searchParams.get('ref') || '');
  if (!ref) return jsonCors(env, request, { state: 'unknown' });
  const res = await inspectOrder(env, ref);
  if (!isLive(env)) res.test = true;
  return jsonCors(env, request, res);
}

function findRef(o, depth = 0) { // the webhook body format is not documented: look for a referenceId in the usual places
  if (!o || typeof o !== 'object' || depth > 3) return '';
  if (typeof o.referenceId === 'string') return o.referenceId;
  for (const k of ['data', 'link', 'order', 'payload']) { const v = findRef(o[k], depth + 1); if (v) return v; }
  return '';
}
async function waylWebhook(request, env) {
  if (!payConfigured(env)) return json({ error: 'pay_not_configured' }, 503);
  const raw = await request.text();
  if (raw.length > 20000) return json({ error: 'too_large' }, 413);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: 'bad_request' }, 400); }
  const ref = await readRef(env, findRef(body));
  if (!ref) return json({ error: 'bad_request' }, 400);
  const got = (request.headers.get('x-wayl-signature-256') || '').trim().toLowerCase().replace(/^sha256=/, '');
  const want = toHex(await hmac(await whSecret(env, ref), raw));
  if (!sameText(got, want)) return json({ error: 'bad_signature' }, 401);
  await inspectOrder(env, ref); // never trust the status in the body: ask Wayl again (this also stops the code on a refund)
  return json({ ok: true });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname;

    if (p.startsWith('/api/')) {
      if (!configured(env)) return json({ error: 'server_not_configured' }, 500);
      try {
        if (p === '/api/activate' && request.method === 'POST') return await activate(request, env);
        if (p === '/api/check' && request.method === 'GET') return await check(request, env);
        if (p === '/api/book' && request.method === 'GET') return await book(request, env);
        if (p === '/api/config' && request.method === 'GET') return await payConfig(request, env);
        if (p === '/api/checkout' && request.method === 'POST') return await checkout(request, env);
        if (p === '/api/order' && request.method === 'GET') return await order(request, env);
        if (p === '/api/wayl-webhook' && request.method === 'POST') return await waylWebhook(request, env);
      } catch (e) {
        return json({ error: 'server_error' }, 500);
      }
      return json({ error: 'not_found' }, 404);
    }

    // /read exists only inside the service worker's cache; the network never serves the book here
    if (p === '/read' || p.startsWith('/read/')) return Response.redirect(url.origin + '/', 302);
    if (p === '/_worker.js') return new Response('Not found', { status: 404 });

    return env.ASSETS.fetch(request);
  },
};
