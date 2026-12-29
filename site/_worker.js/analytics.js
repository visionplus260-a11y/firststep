// معرفة المنصة التي جاء منها الزائر، والأرقام، والاستنتاج. دوال صافية بلا ملفات ولا شبكة، فتُختبر وحدها.

export const SOURCES = { // الترتيب هو ترتيب الظهور في التقرير
  instagram: 'إنستغرام', facebook: 'فيسبوك', tiktok: 'تيك توك', whatsapp: 'واتساب', youtube: 'يوتيوب', telegram: 'تيليغرام',
  search: 'بحث الإنترنت', guide: 'من داخل الدليل', direct: 'مباشر أو غير معروف', other: 'روابط أخرى',
};
export const MAIN = ['instagram', 'facebook', 'tiktok']; // المنصات الثلاث تظهر دائماً ولو كانت أرقامها صفراً

const ALIAS = {
  instagram: 'instagram', ig: 'instagram', insta: 'instagram', facebook: 'facebook', fb: 'facebook', meta: 'facebook', tiktok: 'tiktok', tt: 'tiktok', tik_tok: 'tiktok',
  whatsapp: 'whatsapp', wa: 'whatsapp', youtube: 'youtube', yt: 'youtube', telegram: 'telegram', tg: 'telegram', guide: 'guide', pdf: 'guide', google: 'search', search: 'search',
  website: 'direct', site: 'direct', direct: 'direct',
};
/** اسم المصدر المكتوب في الرابط ← اسم موحّد، أو '' إن لم يُكتب شيء */
export function normSource(x) {
  const k = String(x || '').trim().toLowerCase().slice(0, 40);
  if (!k) return '';
  return ALIAS[k] || 'other';
}
function fromReferrer(ref) {
  const h = String(ref || '').trim().toLowerCase().replace(/^https?:\/\//, '').split(/[/?#:]/)[0];
  if (!h) return '';
  const is = (d) => h === d || h.endsWith('.' + d);
  if (is('instagram.com')) return 'instagram';
  if (is('facebook.com') || is('fb.com') || is('fb.me') || is('messenger.com')) return 'facebook';
  if (is('tiktok.com')) return 'tiktok';
  if (is('whatsapp.com') || is('wa.me')) return 'whatsapp';
  if (is('youtube.com') || is('youtu.be')) return 'youtube';
  if (is('t.me') || is('telegram.org')) return 'telegram';
  if (/(^|\.)google\./.test(h) || is('bing.com') || is('duckduckgo.com') || is('yandex.com')) return 'search';
  return 'other';
}
/** المتصفح المدمج داخل تطبيق: يدل على المنصة حين يغيب اسمها من الرابط */
export function appOf(ua) {
  const u = String(ua || '');
  if (/Instagram/i.test(u)) return 'instagram';
  if (/FBAN|FBAV|FB_IAB|FBIOS/i.test(u)) return 'facebook';
  if (/musical_ly|TikTok|BytedanceWebview|trill/i.test(u)) return 'tiktok';
  if (/WhatsApp/i.test(u)) return 'whatsapp';
  if (/Telegram/i.test(u)) return 'telegram';
  return '';
}
/** الأولوية: الرابط الذي وضعته أنت، ثم الموقع المحيل، ثم التطبيق المفتوح فيه الموقع */
export function resolveSource({ q, ref, ua } = {}) {
  return normSource(q) || fromReferrer(ref) || appOf(ua) || 'direct';
}

const BOT_UA = /bot\b|bot[/;) ]|crawl|spider|slurp|facebookexternalhit|facebookcatalog|meta-external|meta-webindexer|bytespider|headless|lighthouse|pagespeed|preview|python-|curl\/|wget\/|okhttp|axios|node-fetch|go-http|java\/|dalvik/i;
// عناوين خوادم Meta نفسها: تفتح الروابط آلياً وتتظاهر أحياناً بأنها هاتف (ظهر هذا في سجلات الموقع القديم)
const META_V4 = [['31.13.24.0', 21], ['31.13.64.0', 18], ['66.220.144.0', 20], ['69.63.176.0', 20], ['69.171.224.0', 19], ['129.134.0.0', 16], ['157.240.0.0', 16], ['173.252.64.0', 18], ['179.60.192.0', 22], ['185.60.216.0', 22]];
const v4 = (s) => { const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s); return m ? ((+m[1] << 24) | (+m[2] << 16) | (+m[3] << 8) | +m[4]) >>> 0 : null; };
export function isBot(ua, ip) {
  if (!ua || BOT_UA.test(ua)) return true;
  const a = String(ip || '').toLowerCase().replace(/^::ffff:/, '');
  if (a.startsWith('2a03:2880:')) return true;
  const n = v4(a);
  if (n === null) return false;
  return META_V4.some(([net, bits]) => (n >>> (32 - bits)) === (v4(net) >>> (32 - bits)));
}

/** رقم واتساب بصيغة دولية واحدة، أو '' إن كان غير صالح. نفس قاعدة صفحة الدليل القديمة */
export function normPhone(input) {
  let s = String(input || '').replace(/[\u0660-\u0669]/g, (d) => d.charCodeAt(0) - 0x660).replace(/[\u06F0-\u06F9]/g, (d) => d.charCodeAt(0) - 0x6F0).replace(/[\s\-().\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  if (/^07\d{9}$/.test(s)) s = '+964' + s.slice(1);
  else if (/^7\d{9}$/.test(s)) s = '+964' + s;
  else if (/^00\d+$/.test(s)) s = '+' + s.slice(2);
  else if (/^964\d+$/.test(s)) s = '+' + s;
  if (/^\+9640/.test(s)) s = '+964' + s.slice(5); // +964 07.. خطأ شائع
  if (/^\+964/.test(s)) return /^\+9647\d{9}$/.test(s) ? s : '';
  return /^\+[1-9]\d{7,14}$/.test(s) ? s : '';
}

/** يوم بغداد (UTC+3 طوال السنة) من وقت ISO */
export const dayOf = (iso) => new Date(Date.parse(iso) + 3 * 3600e3).toISOString().slice(0, 10);

// أنواع الأحداث: visit زيارة للموقع، guide فتح صفحة الدليل، lead تسجيل للدليل، dl تنزيل الملف، read قراءته في الصفحة
/** من = أول يوم داخل الفترة (YYYY-MM-DD) أو '' لكل الأيام */
export function summarise(events, from = '', to = '9999') {
  const zero = () => ({ visit: 0, guide: 0, lead: 0, dl: 0, read: 0, got: 0 });
  const by = {}; const days = {}; const total = zero(); let auto = 0;
  const seen = new Set(), got = new Set();
  for (const e of events) {
    const d = dayOf(e.at); if (d < from || d > to) continue;
    if (e.b) { auto++; continue; }
    if (!(e.k in total)) continue;
    const s = SOURCES[e.s] ? e.s : 'other';
    if ((e.k === 'visit' || e.k === 'guide') && e.v) { const id = e.k + e.v; if (seen.has(id)) continue; seen.add(id); } // الزائر نفسه في الجلسة نفسها يُحسب مرة
    const r = by[s] || (by[s] = zero()); r[e.k]++; total[e.k]++;
    if (e.k === 'dl' || e.k === 'read') { // «وصله الدليل»: من نزّله أو قرأه، مرة واحدة لكل تسجيل
      const id = e.g || Math.random(); if (!got.has(id)) { got.add(id); r.got++; total.got++; const x = days[d] || (days[d] = {}); x[s] = (x[s] || 0) + 1; }
    }
  }
  const rows = Object.keys(SOURCES).filter((s) => by[s] || MAIN.includes(s)).map((s) => ({ s, name: SOURCES[s], ...(by[s] || zero()) }));
  return { rows, total, days, auto };
}

// ---------- المتابعة على واتساب: ثلاث رسائل لا أكثر، يرسلها صاحب الموقع بنفسه واحداً واحداً ----------
export const STAGES = { new: 'جديد', sent: 'راسلناه', replied: 'ردّ', bought: 'اشترى', no: 'لا يريد' };
export const MESSAGES = 3, GAP_DAYS = [0, 3, 4]; // الأولى بعد التسجيل، والثانية بعدها بثلاثة أيام، والثالثة بعد الثانية بأربعة
/** أين وصل هذا الشخص: رقم الرسالة التالية (0 = لا رسالة)، واليوم الذي تحين فيه، وهل حانت */
export function followUp(l, now = Date.now()) {
  const stage = STAGES[l.stage] ? l.stage : 'new', n = Math.min(l.msgs || 0, MESSAGES);
  const next = stage === 'new' || stage === 'sent' ? (n < MESSAGES ? n + 1 : 0) : 0;
  const on = next ? dayOf(new Date(Date.parse(l.touched || l.at) + GAP_DAYS[next - 1] * 864e5).toISOString()) : '';
  return { stage, msgs: n, next, on, due: !!next && !l.test && on <= dayOf(new Date(now).toISOString()) };
}

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
/** مجال ويلسون 95%: ما المدى الذي قد تقع فيه النسبة الحقيقية بهذا العدد القليل أو الكثير من الزوار */
export function wilson(k, n) {
  if (!n) return [0, 1];
  const z = 1.96, p = k / n, c = p + (z * z) / (2 * n), m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n)), q = 1 + (z * z) / n;
  return [Math.max(0, (c - m) / q), Math.min(1, (c + m) / q)];
}
export const ENOUGH_VISITS = 30, ENOUGH_GOT = 10; // قاعدة عملية للبدء بالمقارنة، وليست حداً علمياً
const count = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${many}`);
const gets = (n) => count(n, 'تحميل واحد', 'تحميلان', 'تحميلات', 'تحميلاً');
const vis = (n) => count(n, 'زيارة واحدة', 'زيارتان', 'زيارات', 'زيارة');

/** جمل عربية جاهزة: ماذا تقول الأرقام، ومتى لا تقول شيئاً بعد */
export function conclude(sum, prev = null) {
  const out = []; const say = (kind, text) => out.push({ kind, text });
  const main = sum.rows.filter((r) => MAIN.includes(r.s)); const t = sum.total;
  if (!t.guide && !t.got) { say('wait', 'لا توجد زيارات لصفحة الدليل في هذه الفترة بعد. ضع رابط كل منصة في حسابها (الروابط أسفل الصفحة)، وتبدأ الأرقام بالظهور هنا.'); return out; }
  const social = sum.rows.filter((r) => r.s !== 'direct' && r.s !== 'other');
  const lead = [...social].sort((a, b) => b.got - a.got);
  if (t.got < ENOUGH_GOT) say('wait', `العدد ما زال قليلاً (${t.got ? gets(t.got) : 'لا تحميلات بعد'}). نحتاج نحو ${ENOUGH_GOT} تحميلات قبل أن نقول أي منصة أقوى.`);
  else if (lead[0].got > 0) {
    if (lead[1] && lead[1].got === lead[0].got) say('info', `${lead[0].name} و${lead[1].name} متساويتان في التحميلات: ${lead[0].got} لكل منهما.`);
    else say('good', `أكثر التحميلات جاءت من ${lead[0].name}: ${lead[0].got} من أصل ${t.got} (${pct(lead[0].got, t.got)}%).`);
  }
  const ready = main.filter((r) => r.guide >= ENOUGH_VISITS);
  if (ready.length >= 2) { // أي منصة زوارها أكثر جدية: نسبة من حمّل من زوار صفحة الدليل
    const s = ready.map((r) => ({ r, p: Math.min(1, r.got / r.guide), ci: wilson(Math.min(r.got, r.guide), r.guide) })).sort((a, b) => b.p - a.p);
    if (s[0].ci[0] > s[1].ci[1]) say('good', `زوار ${s[0].r.name} هم الأكثر تحميلاً: ${Math.round(s[0].p * 100)} من كل 100 زائر، مقابل ${Math.round(s[1].p * 100)} من ${s[1].r.name}. هذا فرق واضح.`);
    else say('info', `نسبة التحميل متقاربة: ${s.map((x) => `${x.r.name} ${Math.round(x.p * 100)}%`).join('، ')}. الفرق ليس واضحاً بهذا العدد من الزوار.`);
  } else if (t.guide) {
    const few = main.filter((r) => r.guide < ENOUGH_VISITS && r.guide > 0).map((r) => `${r.name} ${vis(r.guide)}`);
    if (few.length) say('wait', `للمقارنة بين نسب المنصات نحتاج نحو ${ENOUGH_VISITS} زيارة لصفحة الدليل من منصتين على الأقل. الآن: ${few.join('، ')}.`);
  }
  const silent = main.filter((r) => !r.visit && !r.guide && !r.got).map((r) => r.name);
  if (silent.length && silent.length < 3) say('todo', `لم تصل أي زيارة من ${silent.join(' ولا من ')}. تأكد أن رابط الموقع الجديد موضوع في الحساب.`);
  if (t.guide >= ENOUGH_VISITS) {
    say('info', `من كل 100 زائر لصفحة الدليل سجّل ${pct(Math.min(t.lead, t.guide), t.guide)}، ووصل الدليل إلى ${pct(Math.min(t.got, t.guide), t.guide)}.`);
    if (t.lead && t.got < t.lead * 0.8) say('todo', `${t.lead - t.got} من المسجّلين لم يفتحوا الدليل بعد التسجيل. جرّب الصفحة من داخل التطبيق نفسه لتتأكد أن زر التحميل يعمل.`);
  }
  const unknown = sum.rows.filter((r) => r.s === 'direct').reduce((a, r) => a + r.visit, 0);
  if (t.visit >= ENOUGH_VISITS && unknown / t.visit > 0.4) say('todo', `${pct(unknown, t.visit)}% من الزيارات بلا منصة معروفة. استعمل رابط كل منصة كما هو أسفل الصفحة، لا رابط الموقع العام.`);
  if (prev && prev.total.got + t.got >= ENOUGH_GOT && prev.total.got !== t.got) say('info', `التحميلات في هذه الفترة ${t.got}، وفي الفترة التي قبلها ${prev.total.got}.`);
  return out;
}
