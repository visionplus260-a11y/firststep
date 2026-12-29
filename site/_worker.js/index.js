// «أوّل الخطوات» على Cloudflare Pages: الموقع، الدليل المجاني، الكتاب (/app/)، الدفع، ولوحة التقرير.
// نُقل من server.mjs (نسخة السيرفر الخاص) بالسلوك نفسه. التخزين:
//   DB (D1)     المسجّلون، والزيارات والتحميلات، وروابط الدليل
//   CODES (KV)  أجهزة المشترين والرموز الموقوفة (خادم الكتاب نفسه، بلا تعديل)
// ما في /priv/ لا يُفتح برابط أبداً.
import book from './book.js';
import { MAIN, SOURCES, STAGES, appOf, conclude, dayOf, followUp, isBot, normPhone, resolveSource, summarise } from './analytics.js';
import { countryOf } from './countries.js';

const WORKER_PATHS = new Set(['/api/activate', '/api/check', '/api/book', '/api/config', '/api/checkout', '/api/order', '/api/wayl-webhook']);
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'";
const CSP_READER = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'";
const base = (reader) => ({ 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': reader ? 'no-referrer' : 'strict-origin-when-cross-origin', 'content-security-policy': reader ? CSP_READER : CSP, 'permissions-policy': 'camera=(), microphone=(), geolocation=()', 'strict-transport-security': 'max-age=31536000' });
const json = (status, obj, extra = {}) => new Response(JSON.stringify(obj), { status, headers: { ...base(false), 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', ...extra } });
const go = (to, status = 302) => new Response(null, { status, headers: { ...base(false), location: to, 'cache-control': 'no-store' } });
const yes = (v) => /^(yes|on|true|1|نعم)$/i.test(String(v || '').trim());
const no = (v) => /^(no|off|false|0|لا)$/i.test(String(v || '').trim());

// ---------- إعدادات من Cloudflare (Variables and secrets) ----------
const cfg = (env, k, d = '') => String(env[k] ?? d).trim();
const originOf = (env, url) => { const v = cfg(env, 'SITE_URL') || cfg(env, 'SITE_ORIGIN'); try { if (v) return new URL(/^https?:\/\//.test(v) ? v : 'https://' + v).origin; } catch { /* العنوان المفتوح */ } return url.origin; };
const adminPass = (env) => cfg(env, 'ADMIN_PASSWORD');
const siteSecret = (env) => cfg(env, 'SITE_KEY') || cfg(env, 'SIGNING_KEY') || adminPass(env);

// ---------- أدوات التشفير ----------
const enc = new TextEncoder();
const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64u = (s) => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/')); return new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0))); };
const keys = new Map();
async function hmac(secret, text) {
  let k = keys.get(secret);
  if (!k) { k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); keys.set(secret, k); }
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(text)));
}
const sha256hex = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(String(t))))].map((x) => x.toString(16).padStart(2, '0')).join('');
async function sameText(a, b) { const [x, y] = await Promise.all([sha256hex(a), sha256hex(b)]); let d = 0; for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i); return d === 0; }
const sign = async (env, label, text) => b64u(await hmac(siteSecret(env), label + ':' + text));
const randHex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => x.toString(16).padStart(2, '0')).join('');

// ---------- منع الإغراق (في ذاكرة كل نسخة، بلا حفظ) ----------
const hits = new Map();
function tooMany(kind, id, max, minutes) {
  const k = kind + '|' + id, now = Date.now(); let r = hits.get(k);
  if (!r || r.until < now) { r = { n: 0, until: now + minutes * 60000 }; hits.set(k, r); if (hits.size > 5000) for (const [kk, v] of hits) if (v.until < now) hits.delete(kk); }
  return ++r.n > max;
}
const ipOf = (req) => req.headers.get('cf-connecting-ip') || '';

// ---------- قاعدة البيانات ----------
let ready = null;
function db(env) {
  if (!env.DB) return null;
  if (!ready) ready = env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS leads (id TEXT PRIMARY KEY, at TEXT NOT NULL, form TEXT, name TEXT, phone TEXT UNIQUE, email TEXT, country TEXT, source TEXT, consent TEXT, test INTEGER DEFAULT 0, stage TEXT, msgs INTEGER DEFAULT 0, touched TEXT)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS events (at TEXT NOT NULL, k TEXT, s TEXT, v TEXT, g TEXT, d TEXT, a TEXT, b INTEGER)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS events_at ON events(at)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS posts (id TEXT PRIMARY KEY, at TEXT NOT NULL, title TEXT NOT NULL, body TEXT, link TEXT, label TEXT, img BLOB, img_type TEXT)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS gtok (g TEXT PRIMARY KEY, dl INTEGER DEFAULT 0, rd INTEGER DEFAULT 0)'),
  ]).catch((e) => { ready = null; throw e; });
  return ready.then(() => env.DB);
}
async function addEvent(env, e) {
  const d = await db(env); if (!d) return;
  await d.prepare('INSERT INTO events (at,k,s,v,g,d,a,b) VALUES (?,?,?,?,?,?,?,?)').bind(new Date().toISOString(), e.k, e.s || null, e.v || null, e.g || null, e.d || null, e.a || null, e.b ? 1 : 0).run();
}

// ---------- الدليل المجاني: تسجيل ← رابط خاص ← تحميل يُحسب مرة ----------
async function makeToken(env, source, test) { const p = b64u(enc.encode(JSON.stringify({ g: randHex(8), s: source, ...(test ? { x: 1 } : {}) }))); return p + '.' + (await sign(env, 'guide', p)).slice(0, 22); }
async function readToken(env, t) {
  const [p, sig] = String(t || '').split('.'); if (!p || !sig || p.length > 200) return null;
  if (!(await sameText(sig, (await sign(env, 'guide', p)).slice(0, 22)))) return null;
  try { return JSON.parse(fromB64u(p)); } catch { return null; }
}
async function countOnce(env, req, kind, tok) { // kind: dl أو read
  if (tok.x || isBot(req.headers.get('user-agent'), ipOf(req))) return;
  const d = await db(env); if (!d) return;
  const col = kind === 'dl' ? 'dl' : 'rd';
  const r = await d.prepare(`INSERT INTO gtok (g, ${col}) VALUES (?, 1) ON CONFLICT(g) DO UPDATE SET ${col} = 1 WHERE ${col} = 0`).bind(tok.g).run();
  if (r.meta && r.meta.changes) await addEvent(env, { k: kind, s: SOURCES[tok.s] ? tok.s : 'other', g: tok.g });
}
const PLACE = 'https://awwal-site-address.' + 'x'.repeat(40) + '.' + 'x'.repeat(40) + '.invalid';
const guides = new Map();
async function guidePdf(env, origin, url) { // يوضع عنوان الموقع داخل الدليل بالطول نفسه، فيبقى الـPDF سليماً
  if (guides.has(origin)) return guides.get(origin);
  const r = await env.ASSETS.fetch(new Request(new URL('/priv/guide.pdf', url))); if (!r.ok) return null;
  const out = new Uint8Array(await r.arrayBuffer());
  if (/^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin) && origin.length <= PLACE.length) {
    const text = new TextDecoder('latin1').decode(out), needle = '(' + PLACE;
    for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + 1)) {
      const end = text.indexOf(')', at), rest = text.slice(at + needle.length, end);
      const put = ('(' + origin + rest + ')').padEnd(end + 1 - at, ' ');
      for (let i = 0; i < put.length; i++) out[at + i] = put.charCodeAt(i);
    }
  }
  if (guides.size > 2) guides.clear(); guides.set(origin, out); return out;
}
async function guideFile(env, req, url, origin) {
  const tok = await readToken(env, url.searchParams.get('t')); if (!tok) return go('/guide');
  const pdf = await guidePdf(env, origin, url); if (!pdf) return json(404, { error: 'not_found' });
  const h = { ...base(false), 'content-type': 'application/pdf', 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex', 'accept-ranges': 'none',
    'content-disposition': `${url.searchParams.get('open') ? 'inline' : 'attachment'}; filename="awwal-alkhatwat-guide.pdf"; filename*=UTF-8''${encodeURIComponent('دليل أوّل الخطوات.pdf')}` };
  if (req.method === 'HEAD') return new Response(null, { status: 200, headers: h });
  await countOnce(env, req, 'dl', tok);
  return new Response(pdf, { status: 200, headers: h });
}
async function guideRead(env, req, url) {
  const tok = await readToken(env, url.searchParams.get('t')); if (!tok) return json(403, { error: 'token' });
  if (req.method === 'GET') await countOnce(env, req, 'read', tok);
  const r = await env.ASSETS.fetch(new Request(new URL('/priv/guide-read', url)));
  return new Response(await r.text(), { status: 200, headers: { ...base(false), 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' } });
}
const cleanEmail = (v) => { const s = String(v || '').trim().toLowerCase(); if (!s) return ''; return s.length <= 120 && /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(s) ? s : null; };
async function readBody(req, max) { const t = await req.text(); if (t.length > max) throw Object.assign(new Error('too large'), { status: 413 }); return t; }
async function lead(env, req) {
  const ua = req.headers.get('user-agent');
  if (tooMany('lead', ipOf(req), 40, 10)) return json(429, { error: 'busy' });
  const raw = await readBody(req, 8000), plain = !/json/.test(req.headers.get('content-type') || '');
  let b; try { b = plain ? Object.fromEntries(new URLSearchParams(raw)) : JSON.parse(raw); } catch { return json(400, { error: 'bad' }); }
  if (!b || typeof b !== 'object') return json(400, { error: 'bad' });
  const source = resolveSource({ q: b.q, ref: b.ref, ua }), test = !!b.owner;
  const done = async () => { const t = await makeToken(env, source, test); return plain ? go('/api/guide?t=' + t, 303) : json(200, { ok: true, t }); };
  const bad = (why) => (plain ? go('/guide?err=' + why, 303) : json(400, { error: why }));
  if (b.website) return done(); // الحقل الخفي لا يملؤه إنسان
  const gate = !no(env.GUIDE_FORM);
  if (!gate && !b.phone) return done();
  const name = String(b.name || '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 60) return bad('name');
  const phone = normPhone(b.phone); if (!phone) return bad('phone');
  const email = cleanEmail(b.email); if (email === null) return bad('email');
  if (!['yes', 'on', 'true', true].includes(b.consent)) return bad('consent');
  const d = await db(env); if (!d) return json(503, { error: 'net' });
  const country = countryOf(phone) || (req.cf && req.cf.country) || '';
  const at = new Date().toISOString();
  const r = await d.prepare('INSERT INTO leads (id,at,form,name,phone,email,country,source,consent,test,stage,msgs) VALUES (?,?,?,?,?,?,?,?,?,?,?,0) ON CONFLICT(phone) DO NOTHING')
    .bind(randHex(6), at, 'guide', name, phone, email || null, country, source, at, test ? 1 : 0, 'new').run();
  if (r.meta && r.meta.changes) { if (!test) await addEvent(env, { k: 'lead', s: source }); }
  else if (email) await d.prepare('UPDATE leads SET email = ? WHERE phone = ? AND (email IS NULL OR email = \'\')').bind(email, phone).run(); // سجّل مرة ثانية ومعه إيميل
  return done();
}
async function hit(env, req) { // زيارة أو فتح صفحة الدليل. لا يُحفظ عنوان إنترنت ولا اسم
  const ua = req.headers.get('user-agent'), end = () => new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
  if (tooMany('hit', ipOf(req), 400, 10)) return end();
  let b; try { b = JSON.parse(await readBody(req, 2000)); } catch { return end(); }
  if (!b || b.owner || (b.k !== 'visit' && b.k !== 'guide')) return end();
  const v = /^[a-z0-9]{8,24}$/.test(b.v) ? b.v : randHex(6);
  await addEvent(env, { k: b.k, s: resolveSource({ q: b.q, ref: b.ref, ua }), v, d: /Mobi|Android|iPhone|iPad/i.test(ua || '') ? 'm' : 'c', a: appOf(ua) || null, b: isBot(ua, ipOf(req)) });
  return end();
}


// ---------- المنشورات: يضيفها صاحب الموقع من لوحة التقرير وتظهر في الرئيسية ----------
const IMG_TYPES = { 'image/jpeg': 1, 'image/png': 1, 'image/webp': 1 };
const sniff = (b) => (b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45 ? 'image/webp' : '');
const cleanLink = (v) => { const s = String(v || '').trim(); if (!s) return ''; if (/^\/[^/\\]/.test(s) && s.length <= 300) return s; try { const u = new URL(s); return u.protocol === 'https:' && s.length <= 500 ? u.href : null; } catch { return null; } };
const oneLine = (v, n) => String(v || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const postOut = (r) => ({ id: r.id, at: r.at, title: r.title, body: r.body || '', link: r.link || '', label: r.label || '', img: !!r.has_img });
async function listPosts(d, n) { return (await d.prepare('SELECT id, at, title, body, link, label, img IS NOT NULL AS has_img FROM posts ORDER BY at DESC LIMIT ?').bind(n).all()).results.map(postOut); }
async function publicPosts(env) {
  const d = await db(env); if (!d) return json(200, { posts: [] });
  return json(200, { posts: await listPosts(d, 12) }, { 'cache-control': 'public, max-age=60' });
}
async function postImage(env, url) {
  const d = await db(env), id = String(url.searchParams.get('id') || '');
  const r = d && /^[0-9a-f]{12}$/.test(id) ? await d.prepare('SELECT img, img_type FROM posts WHERE id = ?').bind(id).first() : null;
  if (!r || !r.img) return json(404, { error: 'not_found' });
  return new Response(new Uint8Array(r.img), { headers: { ...base(false), 'content-type': r.img_type || 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
}
async function addPost(d, req) {
  let f; try { f = await req.formData(); } catch { return json(400, { error: 'bad' }); }
  const title = oneLine(f.get('title'), 120); if (title.length < 2) return json(400, { error: 'title' });
  const body = String(f.get('body') || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, 1500);
  const link = cleanLink(f.get('link')); if (link === null) return json(400, { error: 'link' });
  const label = oneLine(f.get('label'), 40);
  let img = null, type = null; const file = f.get('image');
  if (file && typeof file === 'object' && file.size) {
    if (file.size > 1_500_000) return json(413, { error: 'image_size' });
    img = new Uint8Array(await file.arrayBuffer()); type = sniff(img); if (!IMG_TYPES[type]) return json(415, { error: 'image_type' });
  }
  const id = randHex(6);
  await d.prepare('INSERT INTO posts (id, at, title, body, link, label, img, img_type) VALUES (?,?,?,?,?,?,?,?)').bind(id, new Date().toISOString(), title, body, link, label, img, type).run();
  return json(200, { ok: true, id });
}

// ---------- لوحة التقرير ----------
const adminSig = async (env, exp) => sign(env, 'admin:' + (await sha256hex(adminPass(env))), String(exp)); // تغيير كلمة السر يُخرج كل الأجهزة
async function isAdmin(env, req) {
  const m = /(?:^|;\s*)awwal_admin=(\d+)\.([\w-]+)/.exec(req.headers.get('cookie') || '');
  return !!(adminPass(env).length >= 10 && m && Number(m[1]) > Date.now() && (await sameText(m[2], await adminSig(env, m[1]))));
}
const cookie = (v, age) => `awwal_admin=${v}; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=${age}`;
const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
const csvPhone = (p) => '"=""' + String(p).replace(/[^+\d]/g, '') + '"""';
const baghdad = (iso) => new Date(Date.parse(iso) + 3 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
let names = null;
const countryName = (cc) => { if (!cc) return 'غير معروف'; try { names = names || new Intl.DisplayNames(['ar'], { type: 'region' }); return names.of(cc) || cc; } catch { return cc; } };
const leadOut = (l) => ({ ...l, test: !!l.test, msgs: l.msgs || 0, stage: l.stage || 'new', touched: l.touched || '' });

async function admin(env, req, p, url, origin) {
  const pass = adminPass(env), ok = pass.length >= 10;
  if (p === '/api/admin/login' && req.method === 'POST') {
    if (!ok) return json(503, { error: 'no_password' });
    if (tooMany('login', ipOf(req), 8, 10) || tooMany('login', 'all', 80, 10)) return json(429, { error: 'busy' });
    let b = {}; try { b = JSON.parse(await readBody(req, 2000)) || {}; } catch { /* يُرفض أدناه */ }
    if (!(await sameText(b.password || '', pass))) return json(401, { error: 'wrong' });
    const exp = Date.now() + 30 * 864e5; return json(200, { ok: true }, { 'set-cookie': cookie(exp + '.' + (await adminSig(env, exp)), 30 * 86400) });
  }
  if (!(await isAdmin(env, req))) return json(401, { error: ok ? 'login' : 'no_password' });
  if (p === '/api/admin/logout' && req.method === 'POST') return json(200, { ok: true }, { 'set-cookie': cookie('', 0) });
  const d = await db(env); if (!d) return json(503, { error: 'no_db' });
  if (p === '/api/admin/report' && req.method === 'GET') {
    const n = [7, 30, 90].includes(+url.searchParams.get('days')) ? +url.searchParams.get('days') : 0;
    const now = Date.now(), day = (back) => dayOf(new Date(now - back * 864e5).toISOString());
    const since = new Date(now - (n ? 2 * n + 1 : 400) * 864e5).toISOString();
    const ev = (await d.prepare('SELECT at,k,s,v,g,b FROM events WHERE at >= ? ORDER BY at').bind(since).all()).results;
    const from = n ? day(n - 1) : '', sum = summarise(ev, from), prev = n ? summarise(ev, day(2 * n - 1), day(n)) : null;
    const list = (await d.prepare('SELECT * FROM leads ORDER BY at').all()).results.map(leadOut);
    let open = false; try { open = (await (await book.fetch(new Request(origin + '/api/config'), { ...env, SITE_ORIGIN: origin })).json()).open === true; } catch { /* البيع مغلق */ }
    const people = list.map((l) => ({ id: l.id, at: baghdad(l.at), name: l.name, phone: l.phone, email: l.email || '', country: countryName(l.country), source: SOURCES[l.source] || l.source, test: l.test, touched: l.touched ? dayOf(l.touched) : '', ...followUp(l, now) }));
    const real = list.filter((l) => !l.test), today = day(0), week = day(6), by = {};
    for (const l of real) { const c = countryName(l.country); by[c] = (by[c] || 0) + 1; }
    const reg = { total: real.length, today: real.filter((l) => dayOf(l.at) === today).length, week: real.filter((l) => dayOf(l.at) >= week).length,
      bought: real.filter((l) => l.stage === 'bought').length, emails: real.filter((l) => l.email).length,
      countries: Object.entries(by).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n })) };
    return json(200, { ...sum, from: from || (ev[0] ? dayOf(ev[0].at) : day(0)), to: day(0), notes: conclude(sum, prev), origin, open, stages: STAGES, gate: !no(env.GUIDE_FORM), codes: !!cfg(env, 'SIGNING_KEY'), demo: false, names: SOURCES, main: MAIN, reg,
      leads: [...people.filter((l) => l.due), ...people.filter((l) => !l.due).reverse().slice(0, 1000)], leadsTotal: real.length });
  }
  if (p === '/api/admin/posts' && req.method === 'GET') return json(200, { posts: await listPosts(d, 100) });
  if (p === '/api/admin/posts' && req.method === 'POST') return addPost(d, req);
  if (p === '/api/admin/post-delete' && req.method === 'POST') {
    let b = {}; try { b = JSON.parse(await readBody(req, 2000)) || {}; } catch { /* معرّف فارغ */ }
    const r = await d.prepare('DELETE FROM posts WHERE id = ?').bind(String(b.id || '')).run();
    return json(r.meta && r.meta.changes ? 200 : 404, { ok: true });
  }
  if (p === '/api/admin/leads.csv' && req.method === 'GET') {
    const rows = [['التاريخ (بغداد)', 'الاسم', 'واتساب', 'الإيميل', 'البلد', 'المنصة', 'وافق على المراسلة', 'المتابعة', 'عدد الرسائل', 'آخر رسالة', 'تجربة'].map(csvCell).join(',')];
    for (const l of (await d.prepare('SELECT * FROM leads ORDER BY at').all()).results.map(leadOut))
      rows.push([csvCell(baghdad(l.at)), csvCell(l.name), csvPhone(l.phone), csvCell(l.email || ''), csvCell(countryName(l.country)), csvCell(SOURCES[l.source] || l.source), csvCell(l.consent ? 'نعم' : 'لا'), csvCell(STAGES[l.stage] || STAGES.new), csvCell(l.msgs || 0), csvCell(l.touched ? dayOf(l.touched) : ''), csvCell(l.test ? 'نعم' : '')].join(','));
    return new Response('\uFEFF' + rows.join('\r\n') + '\r\n', { status: 200, headers: { ...base(false), 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': `attachment; filename="leads-${dayOf(new Date().toISOString())}.csv"` } });
  }
  const isJson = /json/.test(req.headers.get('content-type') || '');
  if (p === '/api/admin/lead-delete' && req.method === 'POST' && isJson) {
    let b = {}; try { b = JSON.parse(await readBody(req, 2000)) || {}; } catch { /* معرّف فارغ */ }
    const r = await d.prepare('DELETE FROM leads WHERE id = ?').bind(String(b.id || '')).run();
    return json(r.meta && r.meta.changes ? 200 : 404, { ok: true });
  }
  if (p === '/api/admin/lead-stage' && req.method === 'POST' && isJson) {
    let b = {}; try { b = JSON.parse(await readBody(req, 2000)) || {}; } catch { /* يُرفض أدناه */ }
    if (b.sent !== true && !Object.hasOwn(STAGES, String(b.stage))) return json(400, { error: 'stage' });
    const row = await d.prepare('SELECT * FROM leads WHERE id = ?').bind(String(b.id || '')).first(); if (!row) return json(404, { error: 'not_found' });
    const x = leadOut(row), ch = b.sent === true ? (x.stage === 'no' ? {} : { msgs: x.msgs + 1, touched: new Date().toISOString(), stage: !x.stage || x.stage === 'new' ? 'sent' : x.stage }) : { stage: b.stage, ...(b.stage === 'new' ? { msgs: 0, touched: '' } : {}) };
    const l = { ...x, ...ch };
    await d.prepare('UPDATE leads SET stage = ?, msgs = ?, touched = ? WHERE id = ?').bind(l.stage, l.msgs, l.touched || null, l.id).run();
    return json(200, { ok: true, ...followUp(l) });
  }
  if (p === '/api/admin/code' && req.method === 'POST' && isJson) { // رمز مشترٍ: أجهزته، تفريغها، إيقافه
    let b = {}; try { b = JSON.parse(await readBody(req, 2000)) || {}; } catch { /* رمز فارغ */ }
    const h = await findCode(env, b.code); if (!h || !env.CODES) return json(404, { error: 'code' });
    if (b.do === 'free') await env.CODES.delete('c:' + h.rand);
    if (b.do === 'stop') await env.CODES.put('r:' + h.rand, '1');
    if (b.do === 'resume') await env.CODES.delete('r:' + h.rand);
    return json(200, { code: h.code, test: h.test, devices: ((await env.CODES.get('c:' + h.rand, 'json')) || { devices: [] }).devices.length, max: Number(cfg(env, 'MAX_DEVICES', '3')) || 3, stopped: !!(await env.CODES.get('r:' + h.rand)) });
  }
  return json(404, { error: 'not_found' });
}
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const short = async (env, text, n) => [...(await hmac(cfg(env, 'SIGNING_KEY'), text)).subarray(0, n)].map((x) => ALPHA[x & 31]).join('');
async function findCode(env, input) { // يقبل الرمز (AWL-…) أو مرجع الطلب عند «ويل» (awl_…). لا يقبل إلا ما صنعه مفتاحك
  if (!cfg(env, 'SIGNING_KEY')) return null; const s = String(input || '').trim(); let rand = '';
  const m = /(aw[lt])_([0-9a-f]{32})_([A-Z2-9]{8})/.exec(s);
  if (m) { if ((await short(env, 'ref:' + m[1] + '_' + m[2], 8)) !== m[3]) return null; rand = await short(env, 'order:' + m[0], 10); }
  else { const up = s.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (up.length !== 23 || !up.startsWith('AWL') || !(await sameText(await short(env, 'code:' + up.slice(3, 13), 10), up.slice(13)))) return null; rand = up.slice(3, 13); }
  return { rand, code: 'AWL-' + (rand + (await short(env, 'code:' + rand, 10))).match(/.{5}/g).join('-'), test: !!m && m[1] === 'awt' };
}

// ---------- الملفات ----------
function siteHeaders(p) {
  const h = base(false);
  if (p.startsWith('/fonts/')) h['cache-control'] = 'public, max-age=31536000, immutable';
  else if (p.startsWith('/img/')) h['cache-control'] = 'public, max-age=604800';
  else if (/^\/(css|js)\//.test(p)) h['cache-control'] = 'public, max-age=300, must-revalidate';
  else h['cache-control'] = 'no-cache';
  if (p === '/thanks.html') Object.assign(h, { 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex', 'cache-control': 'no-store' });
  if (p === '/report.html' || p === '/404.html') h['x-robots-tag'] = 'noindex';
  return h;
}
async function asset(env, req, url, rel, headers, origin, status) {
  const ap = rel.endsWith('.html') ? (rel === '/index.html' ? '/' : rel.slice(0, -5)) : rel; // Pages يقدّم صفحة x.html على العنوان /x
  const r = await env.ASSETS.fetch(new Request(new URL(ap, url), { method: req.method === 'HEAD' ? 'HEAD' : 'GET', headers: { accept: req.headers.get('accept') || '*/*' } }));
  if (r.status === 404 || (r.status >= 300 && r.status < 400)) return null;
  const type = r.headers.get('content-type') || '';
  const h = { ...headers, 'content-type': type };
  if (/^text\/(html|plain)|xml/.test(type)) {
    let t = (await r.text()).replaceAll('__ORIGIN__', origin);
    if (yes(env.TERMS_REVIEWED)) t = t.replace(/<!--draft-->[\s\S]*?<!--\/draft-->/g, '');
    return new Response(req.method === 'HEAD' ? null : t, { status: status || r.status, headers: h });
  }
  const etag = r.headers.get('etag'); if (etag) h.etag = etag;
  return new Response(req.method === 'HEAD' ? null : r.body, { status: status || r.status, headers: h });
}

// ---------- التوجيه ----------
const SHORT = { '/ig': 'instagram', '/fb': 'facebook', '/tt': 'tiktok', '/wa': 'whatsapp', '/yt': 'youtube', '/tg': 'telegram' };
const ALIASES = { '/': '/index.html', '/index': '/index.html' };
const TO_GUIDE = new Set(['/join', '/waitlist', '/waitlist.html']);
async function handle(req, env) {
  const url = new URL(req.url); let p;
  try { p = decodeURIComponent(url.pathname); } catch { return json(400, { error: 'bad' }); }
  const origin = originOf(env, url), get = req.method === 'GET' || req.method === 'HEAD';
  if (p === '/healthz') return json(200, { ok: true });
  if (p.startsWith('/api/')) {
    if (WORKER_PATHS.has(p)) {
      if (tooMany('api', ipOf(req), p === '/api/order' ? 600 : 120, 10)) return json(429, { error: 'busy' });
      const r = await book.fetch(req, { ...env, SITE_ORIGIN: origin });
      const out = new Headers(r.headers); for (const [k, v] of Object.entries(base(false))) if (!out.has(k)) out.set(k, v);
      return new Response(r.body, { status: r.status, headers: out });
    }
    if (p === '/api/posts' && get) return publicPosts(env);
    if (p === '/api/post-img' && get) return postImage(env, url);
    if (p === '/api/hit' && req.method === 'POST') return hit(env, req);
    if (p === '/api/lead' && req.method === 'POST') return lead(env, req);
    if (p === '/api/guide' && get) return guideFile(env, req, url, origin);
    if (p === '/api/guide-read' && get) return guideRead(env, req, url);
    if (p.startsWith('/api/admin/')) return admin(env, req, p, url, origin);
    return json(404, { error: 'not_found' });
  }
  if (!get) return json(405, { error: 'method' });
  if (p.length > 1 && p.endsWith('/') && p !== '/app/') return go(p.replace(/\/+$/, '').replace(/^\/+/, '/') + url.search, 301);
  const low = p.toLowerCase();
  if (low.startsWith('/priv/') || low === '/priv' || low.startsWith('/_worker')) return notFound(env, req, url, origin);
  if (TO_GUIDE.has(low)) return go('/guide' + url.search, 301);
  if (SHORT[low]) return go('/guide?source=' + SHORT[low]);
  if (p === '/config.js') return new Response('window.AWWAL=' + JSON.stringify({ reader: '', gate: !no(env.GUIDE_FORM) }) + ';\n', { headers: { ...base(false), 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' } });
  if (p === '/favicon.ico') return (await asset(env, req, url, '/app/icons/icon-192.png', siteHeaders('/img/'), origin)) || notFound(env, req, url, origin);
  if (p === '/app') return go('/app/', 301);
  if (p.startsWith('/app/')) {
    if (p === '/app/read' || p.startsWith('/app/read/')) return go('/app/');
    const rel = p === '/app/' ? '/app/index.html' : p;
    const h = { ...base(true), 'x-robots-tag': 'noindex', 'cache-control': /\/(fonts|icons)\//.test(p) ? 'public, max-age=604800' : 'no-cache', ...(p === '/app/sw.js' ? { 'service-worker-allowed': '/app/' } : {}) };
    return (await asset(env, req, url, rel, h, origin)) || go('/app/');
  }
  let rel = ALIASES[low] || p;
  if (!/\.[a-z0-9]+$/i.test(rel)) rel += '.html';
  return (await asset(env, req, url, rel, siteHeaders(rel), origin)) || notFound(env, req, url, origin);
}
async function notFound(env, req, url, origin) { return (await asset(env, req, url, '/404.html', siteHeaders('/404.html'), origin, 404)) || json(404, { error: 'not_found' }); }

export default {
  async fetch(req, env) {
    try { return await handle(req, env); }
    catch (e) { return json(e && e.status || 500, { error: e && e.status === 413 ? 'too_large' : 'server_error' }); }
  },
};
