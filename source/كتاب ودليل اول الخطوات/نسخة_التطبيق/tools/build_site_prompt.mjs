// يبني مجلد الموقع الجاهز للرفع (الموقع\موقع_للنشر) بعد أن يسألك عن القيم التي لا أعرفها أنا.
// يُشغَّل بالنقر المزدوج على الملف بناء_الموقع_للنشر.bat في مجلد الموقع. لا يرفع شيئاً ولا يتصل بأي سيرفر.
// إجاباتك تُحفظ في الموقع\إعدادات_النشر.json (فيها عناوين ورقم دعم فقط، لا أسرار) فلا تكتبها مرة ثانية.
import readline from 'node:readline/promises';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const siteRoot = path.resolve(root, '..', '..', 'الموقع');
const buildPages = path.join(siteRoot, 'مصدر_الصفحات', 'build_pages.py');
const cfgFile = path.join(siteRoot, 'إعدادات_النشر.json');
let saved = {}; try { saved = JSON.parse(fs.readFileSync(cfgFile, 'utf8')); } catch { /* أول مرة */ }

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = async (q, key, hint = '') => {
  const def = saved[key] || '';
  const a = (await rl.question(`\n${q}${hint ? '\n   ' + hint : ''}\n   ${def ? `[اضغط Enter لتبقى: ${def}]` : '[اضغط Enter لتتركه فارغاً]'}\n> `)).trim();
  return a || def;
};

console.log('بناء الموقع الجاهز للرفع. لن يُرفع شيء ولن يتصل بأي سيرفر.');
let reader = await ask('١) عنوان مشروع القارئ والدفع على Cloudflare (الذي سترفع إليه مجلد dist)', 'reader', 'مثال: https://awwal.pages.dev   (بلا / في آخره). إن لم تنشئه بعد فاتركه فارغاً: يُبنى الموقع «قبل الصدور» ولا يبيع.');
reader = reader.replace(/\/+$/, '');
if (reader && !/^https:\/\/[^\s/]+$/.test(reader)) { console.log('\nالعنوان يجب أن يبدأ بـ https:// وبلا مسار بعد اسم الموقع. أعد المحاولة.'); rl.close(); process.exit(1); }
const support = await ask('٢) رقم واتساب الدعم (مع رمز الدولة)', 'support', 'مثال: +9647XXXXXXXXX');
const waitlist = await ask('٣) (اختياري) عنوان يستقبل نموذج قائمة الانتظار', 'waitlist', 'إن تركته فارغاً توجّه الصفحة إلى صفحة الدليل المجاني الحالية ولا يجمع الموقع أرقاماً.');
const turnstile = await ask('٤) (اختياري) مفتاح الموقع من Cloudflare Turnstile (التحقق البشري)', 'turnstile', 'هذا هو المفتاح العام وليس السري.');
const reviewed = ((await ask('٥) هل راجعت صفحة الشروط والخصوصية والاسترجاع وتريد إزالة شريط «مسودة للمراجعة»؟ (نعم / لا)', 'reviewed')) || 'لا').startsWith('نعم') ? 'نعم' : 'لا';
rl.close();
fs.writeFileSync(cfgFile, JSON.stringify({ reader, support, waitlist, turnstile, reviewed }, null, 2) + '\n', 'utf8');

const args = ['-I', buildPages, '--prod', '--out', path.join(siteRoot, 'موقع_للنشر')];
if (reader) args.push('--reader', reader);
if (support) args.push('--support', support);
if (waitlist) args.push('--waitlist', waitlist);
if (turnstile) args.push('--turnstile', turnstile);
if (reviewed === 'نعم') args.push('--legal-reviewed');
console.log('\nأبني الموقع…\n');
try {
  const out = execFileSync('python', args, { env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, encoding: 'utf8' });
  const tail = out.split('\n').filter((l) => !l.startsWith('wrote ') && !l.startsWith('aspects:')).join('\n').trim();
  console.log(tail);
} catch (e) { console.log('فشل البناء:\n' + String(e.stderr || e.message).slice(0, 800)); process.exit(1); }
console.log('\nتم. المجلد الجاهز للرفع:\n   ' + path.join(siteRoot, 'موقع_للنشر'));
console.log('ارفعه كاملاً كموقع جديد (القسم 6 في دليل الدفع والنشر).');
if (!reader) console.log('تنبيه: لم تحدد عنوان القارئ، فالموقع المبني «قبل الصدور» ولا يبيع. حين تنشئ مشروع القارئ أعد تشغيل هذا الملف.');
