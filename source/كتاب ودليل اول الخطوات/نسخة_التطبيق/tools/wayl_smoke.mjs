// فحص الربط مع «ويل» الحقيقي في وضع الاختبار (env=test). يشغّله صاحب المشروع على جهازه.
//
//   PowerShell:   $env:WAYL_API_KEY = Read-Host "الصق المفتاح"   ← لا تكتب المفتاح داخل الأمر: PowerShell يحفظ الأوامر المكتوبة في سجل على الجهاز
//                 node tools/wayl_smoke.mjs
//   (اختياري)     node tools/wayl_smoke.mjs --webhook https://عنوان-استقبال-تجريبي
//
// ما يفعله: يتحقق من المفتاح، ينشئ رابط دفع تجريبياً بمبلغ 1000 د.ع، يعرض لك رابط الدفع، وينتظر.
// أنت تدفع بوسيلة الاختبار التي تعرضها «ويل»، وهو يطبع كل تغيّر في حالة الرابط كما يرجع من «ويل» حرفياً.
// الهدف: معرفة اسم الحالة التي تعني «تم الدفع» عند «ويل» فعلاً، وهو غير موثّق في وصفهم.
//
// أمان: المفتاح يُقرأ من متغير البيئة فقط. لا يُطبع ولا يُكتب في أي ملف ولا يُرسل إلا إلى api.thewayl.com.
import crypto from 'node:crypto';

const KEY = (process.env.WAYL_API_KEY || '').trim();
const argv = process.argv.slice(2);
const opt = (n, d = '') => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const BASE = opt('api', 'https://api.thewayl.com');
const WEBHOOK = opt('webhook', 'https://example.com/awwal-smoke-hook'); // «ويل» يطلب عنوان استقبال؛ هذا الافتراضي لا يستقبل شيئاً
const REDIRECT = opt('redirect', 'https://example.com/thanks.html');

if (!KEY) {
  console.log('لم أجد المفتاح. اكتب في نافذة PowerShell نفسها:');
  console.log('  $env:WAYL_API_KEY = Read-Host "الصق المفتاح"');
  console.log('ثم الصق المفتاح عند السؤال، وأعد تشغيل الأمر. (لا تكتب المفتاح داخل الأمر نفسه لأن PowerShell يحفظ ما يُكتب في سجل.)');
  console.log('لا ترسل المفتاح لأحد، ولا تكتبه في أي ملف. وأغلق النافذة بعد الانتهاء.');
  process.exit(1);
}
if (!/^https:\/\//.test(BASE)) { console.log('عنوان الواجهة يجب أن يبدأ بـ https'); process.exit(1); }

const call = async (method, p, body) => {
  const r = await fetch(BASE + p, { method, headers: { 'X-WAYL-AUTHENTICATION': KEY, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* ليس JSON */ }
  return { status: r.status, text, json };
};
const redact = (s) => String(s).split(KEY).join('[مفتاح]');

console.log('1) فحص المفتاح…');
let r = await call('GET', '/api/v1/verify-auth-key').catch((e) => ({ status: 0, text: String(e.message) }));
console.log('   الجواب:', r.status, redact(r.text).slice(0, 200));
if (r.status !== 200) { console.log('المفتاح غير مقبول أو «ويل» لا يردّ. لن أكمل.'); process.exit(1); }

console.log('2) إنشاء رابط دفع تجريبي (env=test، 1000 د.ع)…');
const referenceId = 'smoke_' + crypto.randomBytes(12).toString('hex');
const secret = crypto.randomBytes(16).toString('hex');
r = await call('POST', '/api/v1/links', {
  env: 'test', referenceId, total: 1000, currency: 'IQD',
  customParameter: 'awwal-smoke',
  lineItem: [{ label: 'اختبار ربط الدفع', amount: 1000, type: 'increase' }],
  webhookUrl: WEBHOOK, webhookSecret: secret, redirectionUrl: REDIRECT, linkExpiresIn: '1h',
});
console.log('   الجواب:', r.status, redact(r.text).slice(0, 600));
const url = r.json && r.json.data && r.json.data.url;
if (r.status !== 201 || !url) { console.log('لم يُنشأ الرابط. أرسل لي الأسطر أعلاه (ليس فيها مفتاحك).'); process.exit(1); }
console.log('\nافتح هذا الرابط وادفع بوسيلة الاختبار فقط، وإن لم تعرض «ويل» وسيلة اختبار فلا تدفع شيئاً حقيقياً وأوقف السكربت (Ctrl+C):');
console.log('   ' + url + '\n');

console.log('3) أراقب الحالة كل 5 ثوانٍ لمدة 10 دقائق…');
let last = '';
const t0 = Date.now();
while (Date.now() - t0 < 10 * 60 * 1000) {
  const g = await call('GET', '/api/v1/links/' + encodeURIComponent(referenceId)).catch((e) => ({ status: 0, text: String(e.message) }));
  const st = g.json && g.json.data ? g.json.data.status : '(لا حالة: ' + g.status + ')';
  const line = st + ' | completedAt=' + (g.json && g.json.data ? g.json.data.completedAt : '?');
  if (line !== last) {
    last = line;
    console.log('[' + new Date().toLocaleTimeString('en-GB') + '] ' + line);
    console.log('   الرد الخام: ' + redact(g.text).slice(0, 700));
  }
  if (/^(Complete|Delivered|Cancelled|Rejected|Returned)\b/i.test(st)) { console.log('\nوصلت الحالة إلى حالة نهائية. انسخ لي الأسطر أعلاه.'); break; }
  await new Promise((res) => setTimeout(res, 5000));
}
console.log('انتهى. (المرجع: ' + referenceId + ')');
