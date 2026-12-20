// معاينة محلية كاملة للموقع قبل ربطه بأي سيرفر. كل شيء يعمل على جهازك فقط ولا يخرج منه شيء إلى الإنترنت.
//   node tools/preview_site.mjs            (أو انقر مرتين على الملف معاينة_الموقع.bat في مجلد الموقع)
//   node tools/preview_site.mjs --no-open  (لا يفتح المتصفح)
//
// ما تراه: نفس صفحات الموقع الحي تماماً (بناء الإنتاج)، يخدمها خادم الكتاب الحقيقي نفسه، وبدل صفحة «ويل» صفحة محاكاة
// تسمح لك أن تختار نتيجة الدفع (نجح / رُفض / معلّق) فترى كل حالات صفحة الشكر.
// لا اتصال بـ«ويل» الحقيقي، ولا يُستعمل مفتاحك السري: المفتاح هنا عشوائي مؤقت يزول عند الإغلاق.
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const siteRoot = path.resolve(root, '..', '..', 'الموقع');
const buildPages = path.join(siteRoot, 'مصدر_الصفحات', 'build_pages.py');
const noOpen = process.argv.includes('--no-open');
const PRICE = process.env.PREVIEW_PRICE || '1000'; // رقم تجريبي فقط (أقل مبلغ تقبله «ويل»)، وليس سعر الكتاب

const P = { readerOpen: 8900, siteOpen: 8901, readerClosed: 8902, siteClosed: 8903, mock: 8904, hub: 8905 };
const url = (p) => `http://localhost:${p}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'awal-preview-'));
const procs = []; const servers = [];
const cleanup = () => { for (const p of procs) try { p.kill(); } catch { /* مغلق */ } for (const s of servers) try { s.close(); } catch { /* مغلق */ } try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ملفات مفتوحة */ } };
process.on('SIGINT', () => { cleanup(); process.exit(0); });
process.on('SIGTERM', () => { cleanup(); process.exit(0); });
const fail = (m) => { console.log('\n' + m); cleanup(); process.exit(1); };

if (!fs.existsSync(path.join(root, 'dist', '_worker.js'))) fail('لم أجد مجلد dist. شغّل أولاً:  node build.mjs');
if (!fs.existsSync(buildPages)) fail('لم أجد build_pages.py في مجلد الموقع.');

// ---- 1) نبني الموقع مرتين: مرة والبيع مفتوح، ومرة «قبل الصدور» ----
console.log('أبني صفحات الموقع…');
const build = (reader, out) => execFileSync('python', ['-I', buildPages, '--prod', '--reader', reader, '--out', out], { env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const dirOpen = path.join(tmp, 'site-open'), dirClosed = path.join(tmp, 'site-closed');
try { build(url(P.readerOpen), dirOpen); build(url(P.readerClosed), dirClosed); } catch (e) { fail('فشل بناء الصفحات (هل python مثبت؟):\n' + String(e.stderr || e.message).slice(0, 600)); }

// ---- 2) خادم الصفحات مع ملف _headers كما يفعل Netlify وCloudflare ----
const mimes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.txt': 'text/plain' };
function staticServer(dir, port) {
  const rules = []; let cur = null;
  for (const line of fs.readFileSync(path.join(dir, '_headers'), 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (!/^\s/.test(line)) { cur = { path: line.trim(), headers: {} }; rules.push(cur); } else { const i = line.indexOf(':'); cur.headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim(); }
  }
  const s = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, url(port)).pathname); if (p === '/') p = '/index.html';
    const f = path.join(dir, p);
    if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('غير موجود'); }
    const h = { 'content-type': mimes[path.extname(f)] || 'application/octet-stream' };
    for (const r of rules) if (r.path === '/*' || r.path === p || (r.path.endsWith('/*') && p.startsWith(r.path.slice(0, -1)))) Object.assign(h, r.headers);
    res.writeHead(200, h); res.end(fs.readFileSync(f));
  });
  servers.push(s); return new Promise((ok, no) => { s.once('error', no); s.listen(port, '127.0.0.1', ok); });
}

// ---- 3) محاكاة «ويل» ----
const links = new Map();
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const page = (title, body) => `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font-family:"Segoe UI",Tahoma,sans-serif;background:#0b1330;color:#f3efe3;margin:0;line-height:1.9}main{max-width:640px;margin:0 auto;padding:40px 20px}
h1{font-size:26px}.box{background:#121c42;border:1px solid #2a3768;border-radius:14px;padding:20px;margin:18px 0}.warn{background:#3a2a10;border:1px solid #d6a63a;color:#ffe9b0;border-radius:12px;padding:12px 16px}
a.b,button{display:block;width:100%;box-sizing:border-box;text-align:center;font:inherit;font-weight:700;padding:12px;margin:10px 0;border-radius:999px;border:0;cursor:pointer;text-decoration:none}
.ok{background:#d2ac52;color:#0b1330}.no{background:#7a2e2e;color:#fff}.mid{background:#33406e;color:#fff}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #2a3768;padding:8px;text-align:right;font-size:14px}
code{direction:ltr;unicode-bidi:plaintext;background:#0b1330;padding:1px 6px;border-radius:6px}</style></head><body><main>${body}</main></body></html>`;
const send = (res, s, type, body, extra = {}) => { res.writeHead(s, { 'content-type': type, ...extra }); res.end(body); };
const mock = http.createServer(async (req, res) => {
  const u = new URL(req.url, url(P.mock)); const chunks = []; for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8'); let m;
  const json = (s, o) => send(res, s, 'application/json', JSON.stringify(o));
  if ((m = /^\/pay\/([^/]+)$/.exec(u.pathname))) {
    const l = links.get(m[1]); if (!l) return send(res, 404, 'text/html; charset=utf-8', page('غير موجود', '<h1>رابط الدفع غير موجود</h1>'));
    return send(res, 200, 'text/html; charset=utf-8', page('محاكاة صفحة الدفع', `<div class="warn"><b>هذه صفحة محاكاة بدل صفحة «ويل».</b> لا يُدفع فيها مال. في الموقع الحي ستظهر هنا صفحة «ويل» الحقيقية بوسائل الدفع.</div>
<h1>الكتاب التفاعلي «أوّل الخطوات»</h1><div class="box">المبلغ: <b>${Number(l.total).toLocaleString('en-US')} د.ع</b><br>اختر نتيجة الدفع التي تريد رؤيتها:</div>
<a class="b ok" href="/pay/${esc(m[1])}/do?r=complete">نجح الدفع</a><a class="b no" href="/pay/${esc(m[1])}/do?r=reject">رُفض الدفع</a><a class="b mid" href="/pay/${esc(m[1])}/do?r=hold">الدفع لم يكتمل بعد (تبقى صفحة الانتظار)</a>`));
  }
  if ((m = /^\/pay\/([^/]+)\/do$/.exec(u.pathname))) {
    const l = links.get(m[1]); if (!l) return send(res, 404, 'text/plain', 'nf');
    const r = u.searchParams.get('r');
    if (r === 'complete') { l.status = 'Complete'; l.completedAt = new Date().toISOString(); } else if (r === 'reject') l.status = 'Rejected';
    return send(res, 302, 'text/plain', '', { location: `${l.redirectionUrl}?referenceId=${encodeURIComponent(l.referenceId)}&orderid=${1000 + links.size}` });
  }
  if (u.pathname === '/orders') {
    const rows = [...links.values()].reverse().map((l) => `<tr><td><code>${esc(l.referenceId.slice(0, 12))}…</code></td><td>${esc(l.status)}</td><td>
<a href="/orders/set?ref=${encodeURIComponent(l.referenceId)}&s=Complete">تم الدفع</a> · <a href="/orders/set?ref=${encodeURIComponent(l.referenceId)}&s=Rejected">رُفض</a> · <a href="/orders/set?ref=${encodeURIComponent(l.referenceId)}&s=Returned">استرجاع</a></td></tr>`).join('');
    return send(res, 200, 'text/html; charset=utf-8', page('الطلبات التجريبية', `<h1>الطلبات التجريبية</h1><p>غيّر هنا حالة أي طلب، ثم ارجع إلى صفحة الشكر وستتحدث خلال ثوانٍ. مثلاً: طلب «معلّق» اجعله «تم الدفع»، أو اجعل طلباً مدفوعاً «استرجاع» لترى كيف تظهر الصفحة.</p>
<div class="box"><table><tr><th>الطلب</th><th>الحالة</th><th>غيّرها إلى</th></tr>${rows || '<tr><td colspan="3">لا طلبات بعد. جرّب الشراء من الموقع أولاً.</td></tr>'}</table></div>`));
  }
  if (u.pathname === '/orders/set') { const l = links.get(u.searchParams.get('ref')); if (l) { l.status = u.searchParams.get('s'); if (l.status === 'Complete') l.completedAt = new Date().toISOString(); } return send(res, 302, 'text/plain', '', { location: '/orders' }); }
  // واجهة «ويل» المحاكاة (للخادم فقط)
  if (req.headers['x-wayl-authentication'] !== KEYS.api) return json(401, { message: 'unauthorized' });
  if (u.pathname === '/api/v1/links' && req.method === 'POST') {
    const b = JSON.parse(raw);
    const l = { ...b, id: 'lnk_' + (links.size + 1), status: 'Created', total: String(b.total), createdAt: new Date().toISOString(), completedAt: null, url: `${url(P.mock)}/pay/${b.referenceId}` };
    links.set(b.referenceId, l);
    return json(201, { data: { referenceId: l.referenceId, id: l.id, total: l.total, currency: 'IQD', status: 'Created', url: l.url, createdAt: l.createdAt }, message: 'ok' });
  }
  if ((m = /^\/api\/v1\/links\/([^/]+)$/.exec(u.pathname)) && req.method === 'GET') {
    const l = links.get(decodeURIComponent(m[1])); if (!l) return json(404, { message: 'nf' });
    return json(200, { data: { referenceId: l.referenceId, id: l.id, total: l.total, currency: 'IQD', status: l.status, completedAt: l.completedAt, createdAt: l.createdAt, url: l.url }, message: 'ok' });
  }
  return json(404, {});
});
servers.push(mock);
const listen = (s, port) => new Promise((ok, no) => { s.once('error', no); s.listen(port, '127.0.0.1', ok); });

// ---- 4) خادم الكتاب الحقيقي نفسه: واحد يبيع وواحد مغلق ----
const KEYS = { signing: crypto.randomBytes(32).toString('hex'), api: 'preview-' + crypto.randomBytes(6).toString('hex') };
async function worker(port, site, open) {
  const env = { ...process.env, TEST_KEY: KEYS.signing, KV_FILE: path.join(tmp, `kv${port}.json`), WAYL_API: url(P.mock), WAYL_API_KEY: KEYS.api, PRICE_IQD: PRICE, SITE_ORIGIN: url(site), SALES_OPEN: open ? 'true' : 'false' };
  const p = spawn('node', [path.join(root, 'tools', 'dev_server.mjs'), String(port)], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  procs.push(p);
  await new Promise((ok, no) => { p.on('exit', (c) => no(new Error('خادم الكتاب توقف (المنفذ ' + port + ')'))); p.stdout.on('data', (d) => String(d).includes('dev server') && ok()); });
}

// ---- 5) صفحة البداية للمعاينة ----
const hub = http.createServer((req, res) => send(res, 200, 'text/html; charset=utf-8', page('معاينة موقع أوّل الخطوات', `
<h1>معاينة موقع «أوّل الخطوات»</h1>
<div class="warn">هذه المعاينة على جهازك فقط، ولا شيء منها على الإنترنت. صفحة الدفع محاكاة وليست «ويل». السعر الظاهر (${Number(PRICE).toLocaleString('en-US')} د.ع) رقم تجريبي وليس سعر الكتاب.</div>
<div class="box"><h2 style="margin-top:0">١) الموقع والبيع مفتوح</h2><p>جرّب رحلة المشتري كاملة: «احصل على الكتاب» ← وافق على الشروط ← «ادفع عبر ويل» ← في صفحة المحاكاة اختر النتيجة ← تظهر صفحة الشكر. إن اخترت «نجح الدفع» فسترى الرمز، وتستطيع فتح الكتاب به.</p><a class="b ok" href="${url(P.siteOpen)}/index.html" target="_blank">افتح الموقع (البيع مفتوح)</a></div>
<div class="box"><h2 style="margin-top:0">٢) الموقع قبل الصدور</h2><p>هذا ما يراه الزائر حين تنشر الموقع قبل فتح البيع: بلا زر دفع، وفيه «يصدر قريباً» وقائمة الانتظار.</p><a class="b mid" href="${url(P.siteClosed)}/index.html" target="_blank">افتح الموقع (قبل الصدور)</a></div>
<div class="box"><h2 style="margin-top:0">٣) الطلبات التجريبية</h2><p>غيّر حالة أي طلب (تم الدفع / رُفض / استرجاع) وشاهد صفحة الشكر تتبدل.</p><a class="b mid" href="${url(P.mock)}/orders" target="_blank">افتح الطلبات التجريبية</a></div>
<p style="opacity:.7;font-size:14px">لإيقاف المعاينة أغلق نافذة الأوامر (أو اضغط Ctrl+C فيها).</p>`)));
servers.push(hub);

try {
  await staticServer(dirOpen, P.siteOpen); await staticServer(dirClosed, P.siteClosed);
  await listen(mock, P.mock);
  await worker(P.readerOpen, P.siteOpen, true); await worker(P.readerClosed, P.siteClosed, false);
  await listen(hub, P.hub);
} catch (e) { fail(e.code === 'EADDRINUSE' ? 'المعاينة تعمل بالفعل في نافذة أخرى، أو أن أحد المنافذ 8900 إلى 8905 مشغول. أغلق النافذة الأخرى وأعد المحاولة.' : 'تعذّر تشغيل المعاينة: ' + e.message); }

console.log(`\nالمعاينة جاهزة. افتح:  ${url(P.hub)}\n(لإيقافها أغلق هذه النافذة أو اضغط Ctrl+C)`);
if (!noOpen && process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url(P.hub)], { stdio: 'ignore', detached: true }).unref();
