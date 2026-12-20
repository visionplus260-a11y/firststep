# -*- coding: utf-8 -*-
"""Builds the static pages of the «أوّل الخطوات» site.
  python build_pages.py                      the review prototype  -> ..\\نموذج\\   (has the demo panel, no real payment)
  python build_pages.py --prod --reader https://read.example.com [--support +9647...] [--waitlist URL] [--strict]
                                             the real site         -> ..\\موقع_للنشر\\  (upload this folder)
Aspect data is read from the real manuscript (التصميم\\book.md), so it stays true to the book."""
import argparse, html as html_mod, json, math, os, re, shutil, sys
from pathlib import Path

_ap = argparse.ArgumentParser()
_ap.add_argument('--prod', action='store_true', help='build the deployable site')
_ap.add_argument('--reader', default='', help='origin of the reader/payment project, e.g. https://read.example.com')
_ap.add_argument('--support', default='', help='support WhatsApp number with country code')
_ap.add_argument('--waitlist', default='', help='URL that receives the waitlist form (optional)')
_ap.add_argument('--turnstile', default=os.environ.get('AWWAL_TURNSTILE_SITEKEY', ''), help='Cloudflare Turnstile site key (optional)')
_ap.add_argument('--strict', action='store_true', help='fail if a placeholder is left in the pages')
_ap.add_argument('--out', default='', help='write somewhere else (tests)')
_ap.add_argument('--legal-reviewed', action='store_true', help='remove the "draft for review" banner from the legal page (only after the author reviewed it)')
_ap.add_argument('--texts', default='', help='folder of the texts the author writes (default: ..\\نصوص_تكتبها_أنت)')
ARGS = _ap.parse_args()
PROD = ARGS.prod

HERE = Path(__file__).resolve().parent
PROTO = HERE.parent / 'نموذج'
OUT = Path(ARGS.out) if ARGS.out else HERE.parent / ('موقع_للنشر' if PROD else 'نموذج')
ROOT = HERE.parent.parent
BOOK = ROOT / 'كتاب ودليل اول الخطوات' / 'التصميم' / 'book.md'
GUIDE_IMG = ROOT / '03_صور_Flow' / 'D31' / 'guide_card.png'

# ---------- بيانات حقيقية من المخطوطة ----------
def load_aspects():
    chapters, cur = [], None
    for ln in BOOK.read_text(encoding='utf-8').splitlines():
        m = re.match(r'^# (.+?)\s*\{(.*)\}\s*$', ln)
        if m:
            cid = re.search(r'#ch(\d)', m.group(2))
            if cid:
                sub = re.search(r'sub="([^"]+)"', m.group(2))
                cur = {'n': int(cid.group(1)), 'title': m.group(1).strip(), 'sub': sub.group(1) if sub else '', 'topics': []}
                chapters.append(cur)
            else:
                cur = None
            continue
        if re.match(r'^# ', ln):
            cur = None
            continue
        m = re.match(r'^## (.+?)\s*\{(.*)\}\s*$', ln)
        if m and cur and re.search(r'#t-\d-\d', m.group(2)):
            k = re.search(r'kicker="[^|"]*\|\s*([^"]+)"', m.group(2))
            cur['topics'].append({'t': m.group(1).strip(), 'k': k.group(1).strip() if k else ''})
    return chapters

ASPECTS = load_aspects()
assert len(ASPECTS) == 8, 'expected 8 aspects, got %d' % len(ASPECTS)
N_TOPICS = sum(len(a['topics']) for a in ASPECTS)

# ---------- ثوابت يحددها المستخدم لاحقاً ----------
PRICE = None                       # لا يُكتب هنا: السعر يأتي من الخادم (PRICE_IQD) فيظهر في الصفحات تلقائياً
_digits = re.sub(r'\D', '', ARGS.support)
SUPPORT_WA = ('<bdi dir="ltr" style="white-space:nowrap">%s</bdi>' % ARGS.support.strip()) if _digits else '[رقم واتساب الدعم]'  # الرقم يُعزل كي لا ينعكس ترتيبه داخل نص عربي
SUPPORT_HREF = ('https://wa.me/' + _digits) if _digits else '#'
READER_ORIGIN = ARGS.reader.rstrip('/') if ARGS.reader else 'https://reader-address-not-set.invalid'  # .invalid لا يُحَلّ أبداً: لو رُفع هكذا بالخطأ يبقى الموقع «قبل الصدور» ولا يبيع
READER_URL = READER_ORIGIN if PROD else '#reader'   # read.<النطاق> في الموقع الحي
GUIDE_URL = 'https://firststepsbook.netlify.app/join?source=guide'
IG_URL = 'https://www.instagram.com/firststeps.book'

# ---------- النجمة ----------
def star_svg():
    cx = cy = 300
    def poly(R, r, rot):
        pts = []
        for k in range(16):
            ang = math.radians(-90 + rot + 22.5 * k)
            rad = R if k % 2 == 0 else r
            pts.append('%.1f,%.1f' % (cx + rad * math.cos(ang), cy + rad * math.sin(ang)))
        return 'M' + ' L'.join(pts) + ' Z'
    return ('<svg viewBox="0 0 600 600" aria-hidden="true" fill="none" stroke="#D4AF5A">'
            '<circle cx="300" cy="300" r="282" stroke-opacity=".18"/>'
            '<path d="%s" stroke-width="2" stroke-linejoin="round"/>'
            '<path d="%s" stroke-width="1.2" stroke-opacity=".5" stroke-linejoin="round"/>'
            '<path d="%s" stroke-width="1" stroke-opacity=".35" stroke-linejoin="round"/>'
            '<circle cx="300" cy="300" r="96" stroke-opacity=".5"/></svg>') % (poly(250, 140, 0), poly(150, 84, 22.5), poly(236, 128, 22.5))

def tip_buttons():
    out = []
    for i, a in enumerate(ASPECTS):
        ang = math.radians(-90 + 45 * i)
        x = (300 + 272 * math.cos(ang)) / 6
        y = (300 + 272 * math.sin(ang)) / 6
        out.append('<button class="tip" style="left:%.2f%%;top:%.2f%%" aria-pressed="false" aria-label="الجانب %d: %s">%d</button>' % (x, y, a['n'], a['title'], a['n']))
    return ''.join(out)

MARK = ('<svg viewBox="-12 -12 24 24" aria-hidden="true"><path fill="none" stroke="#D4AF5A" stroke-width="1.4" stroke-linejoin="round" d="%s"/></svg>' %
        ('M' + ' L'.join('%.2f,%.2f' % ((10 if k % 2 == 0 else 5.6) * math.cos(math.radians(-90 + 22.5 * k)), (10 if k % 2 == 0 else 5.6) * math.sin(math.radians(-90 + 22.5 * k))) for k in range(16)) + ' Z'))

# ---------- الهيكل المشترك ----------
NAV = [('book.html', 'الكتاب'), ('aspects.html', 'الجوانب'), ('author.html', 'المؤلف'), ('faq.html', 'الأسئلة')]

def cta_buttons(cls='btn btn-gold', small=False):
    c = cls + (' btn-sm' if small else '')
    return ('<a class="%s" data-when="pre" href="waitlist.html">سجّل اهتمامك</a>'
            '<a class="%s" data-when="sale" href="buy.html">احصل على الكتاب</a>') % (c, c)

def header(cur):
    links = ''.join('<a href="%s"%s>%s</a>' % (h, ' aria-current="page"' if h == cur else '', t) for h, t in NAV)
    return ('<header class="top"><div class="wrap bar"><a class="brand" href="index.html">%s<span>أوّل الخطوات</span></a>'
            '<nav class="nav" aria-label="التنقل الرئيسي">%s</nav>%s'
            '<button class="menu" aria-label="القائمة" aria-expanded="false"><span></span><span></span><span></span></button></div></header>') % (MARK, links, cta_buttons(small=True))

def footer():
    return ('<footer><div class="wrap"><div class="foot">'
            '<div><a class="brand" href="index.html">%s<span>أوّل الخطوات</span></a><p style="margin-top:14px;max-width:22em">دليل الأسئلة الذكية والحوار الواعي لاختيار الشريك المناسب وبناء حياة مستقرة.</p></div>'
            '<div><h4>الكتاب</h4><a href="book.html">الكتاب التفاعلي</a><a href="aspects.html">الجوانب الثمانية</a><a href="author.html">المؤلف</a></div>'
            '<div><h4>ابدأ</h4><a href="%s">الدليل المجاني</a><a href="waitlist.html" data-when="pre">قائمة الانتظار</a><a href="buy.html" data-when="sale">احصل على الكتاب</a><a href="recover.html">استرجاع الرمز</a><a href="faq.html">الأسئلة الشائعة</a></div>'
            '<div><h4>تواصل</h4><a href="%s">إنستغرام: firststeps.book</a><a href="%s">واتساب الدعم: %s</a><a href="legal.html#privacy">الخصوصية</a><a href="legal.html#terms">الشروط</a><a href="legal.html#refund">الاسترجاع</a></div>'
            '</div><div class="legalline">© 2026 أوّل الخطوات — نورس الشمري. الكتاب لا يقدّم فتاوى ولا أحكاماً قانونية، ولا يغني عن استشارة مختص عند الحاجة.</div></div></footer>') % (MARK, GUIDE_URL, IG_URL, SUPPORT_HREF, SUPPORT_WA)

def sticky():
    # السعر يملؤه الجافاسكربت من الخادم (data-price)؛ النص هنا للنموذج وللحالة قبل التحميل
    return ('<div class="sticky-buy" role="complementary"><span data-when="pre">الكتاب قيد الإصدار</span><span data-when="sale">السعر: <b data-price>%s</b></span>%s</div>' %
            ('' if PROD else '[يُحدَّد]', cta_buttons(small=True)))

def proto_panel(extra=''):
    return ('<div class="proto" role="region" aria-label="نموذج تجريبي"><b>نموذج تجريبي</b>'
            '<div class="seg"><button data-mode-btn="pre" aria-pressed="true">قبل الصدور</button><button data-mode-btn="sale" aria-pressed="false">البيع</button></div>%s</div>' % extra)

TEXTS = Path(ARGS.texts) if ARGS.texts else HERE.parent / 'نصوص_تكتبها_أنت'

def user_paras(name):
    """The author's own text from a plain .txt file: blank line = new paragraph, lines starting with # are notes to the author."""
    f = TEXTS / name
    if not f.exists(): return []
    paras, cur = [], []
    for line in f.read_text(encoding='utf-8-sig').splitlines():
        if line.lstrip().startswith('#'): continue
        if line.strip(): cur.append(line.strip())
        elif cur: paras.append(' '.join(cur)); cur = []
    if cur: paras.append(' '.join(cur))
    return paras

def user_block(name, placeholder, style='margin:18px 0', cls='lead'):
    """paragraphs from the author's file, or the visible placeholder while the file is still empty"""
    ps = user_paras(name)
    if not ps: return placeholder
    return ''.join('<p class="%s" style="%s">%s</p>' % (cls, style, html_mod.escape(p)) for p in ps)

def page(name, title, desc, body, cur='', extra_proto='', scripts='', head_extra=''):
    panel = '' if PROD else proto_panel(extra_proto)           # لوحة المراجعة لا تصل إلى الموقع الحي
    cfg = '<script src="config.js"></script>' if PROD else ''  # عنوان الخادم؛ ملف واحد يتغير عند النشر
    html = ('<!doctype html><html lang="ar" dir="rtl" data-mode="pre"><head><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width,initial-scale=1"><title>%s</title><meta name="description" content="%s">'
            '<meta name="theme-color" content="#070E26"><link rel="icon" href="img/favicon.svg" type="image/svg+xml">%s'
            '<link rel="stylesheet" href="fonts.css"><link rel="stylesheet" href="css/site.css"></head><body>%s%s%s%s%s'
            '%s<script src="js/site.js"></script></body></html>') % (title, desc, head_extra, header(cur), body, footer(), sticky(), panel + scripts, cfg)
    html = html.replace('__PRICEPH__', '' if PROD else '[السعر: يُحدَّد]')  # في الموقع الحي يملؤه الخادم، فلا نترك نصاً ناقصاً
    # نصوص يكتبها المؤلف في ملفات txt (مجلد نصوص_تكتبها_أنت)؛ ما دام الملف فارغاً يبقى المكان الفارغ ظاهراً ويُذكر في قائمة «ما بقي»
    html = html.replace('__BIO_SHORT__', user_block('نبذة_المؤلف_قصيرة.txt', '<div class="ph" style="margin:22px 0">[نبذة المؤلف: يكتبها المؤلف، وتظهر هنا في ثلاثة أسطر.]</div>', 'margin:22px 0'))
    html = html.replace('__BIO_FULL__', user_block('نبذة_المؤلف_كاملة.txt', '<div class="ph" style="margin:28px 0">[نبذة المؤلف: من هو، ولماذا كتب هذا الكتاب، وما خبرته في الموضوع. يكتبها المؤلف بكلماته.]</div>', 'margin:22px 0'))
    html = html.replace('__REFUND__', user_block('سياسة_الاسترجاع.txt', '<div class="ph">[سياسة الاسترجاع: يقررها المؤلف. اقتراح للنقاش: لأن الرمز يُسلَّم فور الدفع، يُحدَّد هنا هل يوجد استرجاع، وخلال كم يوماً، وبأي شرط.]</div>', 'margin:12px 0', ''))
    html = html.replace('__DRAFT_BANNER__', '' if ARGS.legal_reviewed else '<div class="warn" style="margin-bottom:40px">مسودة للمراجعة: هذه النصوص قوالب كتبناها، وليست استشارة قانونية. يراجعها المؤلف قبل فتح البيع.</div>')
    (OUT / name).write_text(html, encoding='utf-8')
    print('wrote', name)

def faq_items(items):
    return ''.join('<details><summary>%s</summary><div class="ans">%s</div></details>' % (q, a) for q, a in items)

FAQ = [
    ('ما هذا الكتاب؟', '«أوّل الخطوات» كتاب في ثمانية جوانب يساعدك على طرح الأسئلة الصحيحة قبل قرار الزواج، وعلى سماع الجواب بهدوء ثم القرار. فيه %d موضوعاً، ومعه دليل للإرشاد عند التعثر.' % N_TOPICS),
    ('هل هو ملف PDF؟', 'لا. هو كتاب تفاعلي يُثبَّت على جهازك كتطبيق، فيه بحث داخل الكتاب كله وفهرس واختبارات. بعد أول فتح يعمل بلا إنترنت.'),
    ('كيف أستلم الكتاب؟', 'بعد إتمام الدفع تظهر لك صفحة فيها رمزك الخاص مباشرة. تفتح رابط الكتاب في Chrome أو Safari، وتثبّته، ثم تدخل الرمز مرة واحدة.'),
    ('على كم جهاز يعمل الرمز؟', 'على ثلاثة أجهزة كحد أقصى، مثل الجوال واللابتوب والآيباد. الجهاز الرابع يُرفض. إن غيّرت جهازك راسلنا.'),
    ('هل أحتاج إنترنت دائماً؟', 'تحتاجه عند إدخال الرمز أول مرة فقط. بعدها يُفتح الكتاب بكل ما فيه بلا إنترنت.'),
    ('ماذا لو فقدت الرمز؟', 'صفحة الشكر قابلة للحفظ والعودة إليها. وإن أغلقتها قبل أن ترى الرمز، راسلنا على واتساب من صفحة «استرجاع الرمز» وسنعيده لك.'),
    ('كيف أدفع؟', 'من صفحة الدفع عند «ويل»، بالطرق التي تعرضها الصفحة، ومنها فيزا وماستركارد وزين كاش وكي كارد. نحن لا نرى بيانات بطاقتك.'),
    ('ما سياسة الاسترجاع؟', 'تُحدَّد وتُكتب كاملة في صفحة الاسترجاع قبل فتح البيع.'),
    ('هل يغني الكتاب عن مختص؟', 'لا. الكتاب لا يقدّم فتاوى ولا أحكاماً قانونية ولا تشخيصاً نفسياً. هو أداة للحوار والتفكير، ويُستحسن اللجوء إلى مختص عند الحاجة.'),
]

# ============ الرئيسية ============
def build_index():
    aspects_json = json.dumps([{'n': a['n'], 'title': a['title'], 'sub': a['sub'], 'topics': a['topics']} for a in ASPECTS], ensure_ascii=False)
    body = '''
<main>
<section class="hero">
  <div class="wrap">
    <p class="tag" data-when="pre">الكتاب قيد الإصدار</p>
    <h1 class="display">اسأل قبل أن تقول نعم.</h1>
    <p class="lead">دليل الأسئلة الذكية والحوار الواعي لاختيار الشريك المناسب وبناء حياة مستقرة</p>
    <div class="row" style="justify-content:center">%(cta)s
      <a class="link" data-when="pre" href="%(guide)s">حمّل الدليل المجاني</a>
      <a class="link" data-when="sale" href="aspects.html">تصفّح الجوانب الثمانية</a></div>
    <p class="fact">ثمانية جوانب في %(nt)d موضوعاً، في كتاب يُفتح بلا إنترنت على ثلاثة من أجهزتك.</p>
  </div>
  <div class="stage" aria-label="آدم وليان وغلاف الكتاب">
    <div class="fig fig-adam"><img src="img/adam.webp" alt="آدم: شخصية من الورق المطوي ببدلة كحلية" width="383" height="1200"></div>
    <div class="cover"><img src="img/cover.webp" alt="غلاف كتاب أوّل الخطوات" width="512" height="800"></div>
    <div class="fig fig-layan"><img src="img/layan.webp" alt="ليان: شخصية من الورق المطوي ببدلة كحلية" width="331" height="1200"></div>
    <div class="floor"></div>
  </div>
</section>

<section class="band">
  <div class="wrap">
    <h2 class="display statement">الزواج قرار طويل، وأسئلته الجيدة تُطرح في أوله.</h2>
    <p class="lead">لا يقدّم هذا الكتاب أحكاماً ولا وصفات جاهزة. يقدّم أسئلة مرتبة تطرحها بهدوء، وطريقة لسماع الجواب، ثم تقرر. وينتهي بـ«ميثاق ما قبل القرار».</p>
  </div>
</section>

<section class="band deep" id="aspects">
  <div class="wrap">
    <h2 class="display">ثمانية جوانب تُفحص قبل القرار.</h2>
    <p class="lead">المس رأساً من النجمة لترى ما يغطيه الجانب.</p>
    <div class="star-grid">
      <div class="panel" aria-live="polite">
        <h3 id="p-title"></h3><p class="sub" id="p-sub"></p>
        <ul id="p-list"></ul>
        <a class="link" id="p-link" href="aspects.html">تفاصيل هذا الجانب</a>
      </div>
      <div class="star">%(star)s%(tips)s<div class="mid" id="star-mid"></div></div>
    </div>
  </div>
</section>

<section class="band">
  <div class="wrap split">
    <div class="duo-wrap"><div class="duo">
      <div class="fig"><img src="img/adam.webp" alt="" width="383" height="1200" loading="lazy"></div>
      <div class="fig"><img src="img/layan.webp" alt="" width="331" height="1200" loading="lazy"></div>
    </div></div>
    <div>
      <h2 class="display">حوار بين اثنين، لا حكم لأحدهما على الآخر.</h2>
      <p class="lead">في محتوى «أوّل الخطوات» يتحاور آدم وليان في المواقف التي تمرّ بكل بيت: المال، الأهل، الوقت، الحدود. هما شخصيتان من الورق المطوي، تقفان في موقف واحد وتقولان رأيين.</p>
      <p><a class="link" href="%(ig)s">شاهد حواراتهما على إنستغرام</a></p>
    </div>
  </div>
</section>

<section class="band deep">
  <div class="wrap">
    <div class="split">
      <div>
        <h2 class="display">كتاب يُثبَّت على جهازك ويعمل بلا إنترنت.</h2>
        <p class="lead">تفتحه كأي تطبيق. ابحث في الكتاب كله، وانتقل بين الفصول من الفهرس، وغيّر حجم الخط والمظهر، وأجب عن الاختبارات. والكتاب ودليل الإرشاد في تطبيق واحد.</p>
        <ul class="facts"><li>رمز واحد يعمل على ثلاثة أجهزة.</li><li>يعمل بلا إنترنت بعد أول فتح.</li><li>تصل تحديثات الكتاب إلى أجهزتك.</li></ul>
        <p style="margin-top:28px"><a class="link" href="book.html">كيف يعمل الكتاب</a></p>
      </div>
      <div class="devices">
        <div class="browser"><img src="img/app-desk-topic.png" alt="لقطة حقيقية من الكتاب التفاعلي على الحاسوب" loading="lazy"></div>
        <div class="phone"><img src="img/app-phone-topic.png" alt="لقطة حقيقية من الكتاب التفاعلي على الجوال" loading="lazy"></div>
      </div>
    </div>
  </div>
</section>

<section class="band">
  <div class="wrap author">
    <h2 class="display">نورس الشمري</h2>
    __BIO_SHORT__
    <a class="link" href="author.html">عن المؤلف</a>
  </div>
</section>

<section class="band cream">
  <div class="wrap split">
    <div>
      <h2 class="display">ابدأ بالدليل المجاني.</h2>
      <p class="lead">دليل من 22 صفحة فيه أسئلة تطرحونها قبل أي قرار، وطريقة سماع الجواب. ويمكنك قراءته قبل أن تقرر أي شيء.</p>
      <p style="margin-top:28px"><a class="btn btn-gold" href="%(guide)s">حمّل الدليل المجاني</a></p>
    </div>
    <img class="guide-card" src="img/guide.webp" alt="الصفحة الأولى من الدليل المجاني" loading="lazy" width="680" height="960">
  </div>
</section>

<section class="band" id="buy">
  <div class="wrap buy-grid">
    <div>
      <h2 class="display" data-when="pre">يصدر قريباً.</h2>
      <h2 class="display" data-when="sale">احصل على كتابك التفاعلي.</h2>
      <p class="lead" data-when="pre">سجّل اهتمامك لتعرف أولاً حين يصدر الكتاب. نراسلك على واتساب بموافقتك فقط.</p>
      <p class="lead" data-when="sale">الدفع عند «ويل»، ويظهر رمزك فور اكتمال الدفع.</p>
    </div>
    <div class="card">
      <div class="bookbox"><img src="img/cover.webp" alt="" width="110" height="172"><div><h3 style="margin:0">أوّل الخطوات</h3><span class="note">الكتاب التفاعلي ودليل الإرشاد</span></div></div>
      <div class="price empty" data-when="sale" data-price-box>__PRICEPH__</div>
      <ul class="ticks"><li>الكتاب كاملاً بجوانبه الثمانية.</li><li>رمز خاص بك يعمل على ثلاثة أجهزة.</li><li>يعمل بلا إنترنت بعد أول فتح.</li></ul>
      <div class="row">%(cta)s</div>
    </div>
  </div>
</section>

<section class="band deep">
  <div class="wrap" style="max-width:820px">
    <h2 class="display" style="margin-bottom:28px">أسئلة قبل أن تبدأ</h2>
    %(faq)s
    <p style="margin-top:28px"><a class="link" href="faq.html">كل الأسئلة الشائعة</a></p>
  </div>
</section>
</main>''' % {'cta': cta_buttons(), 'guide': GUIDE_URL, 'nt': N_TOPICS, 'star': star_svg(), 'tips': tip_buttons(), 'ig': IG_URL, 'faq': faq_items(FAQ[:3])}
    body += '<script type="application/json" id="aspects-data">%s</script>' % aspects_json
    page('index.html', 'أوّل الخطوات — اسأل قبل أن تقول نعم', 'دليل الأسئلة الذكية والحوار الواعي لاختيار الشريك المناسب وبناء حياة مستقرة. كتاب تفاعلي يعمل بلا إنترنت.', body)

# ============ الكتاب التفاعلي ============
def build_book():
    body = '''
<main>
<section class="band" style="padding-top:calc(64px + 72px)">
  <div class="wrap">
    <h1 class="display" style="font-size:clamp(38px,6vw,76px)">كتاب تفتحه كتطبيق.</h1>
    <p class="lead" style="margin-top:20px">ثبّته مرة واحدة على جهازك، وبعدها يُفتح بكل ما فيه بلا إنترنت.</p>
    <div class="devices" style="margin-top:56px">
      <div class="browser"><img src="img/app-desk-1.png" alt="الصفحة الرئيسية للكتاب التفاعلي مع الفهرس والبحث" width="1440" height="900"></div>
      <div class="phone"><img src="img/app-phone-home.png" alt="الكتاب التفاعلي على الجوال" width="780" height="1688"></div>
    </div>
  </div>
</section>
<section class="band deep">
  <div class="wrap split">
    <div>
      <h2 class="display">ما تجده داخله.</h2>
      <ul class="facts">
        <li>بحث داخل الكتاب كله.</li>
        <li>فهرس ينقلك بين الفصول والمواضيع.</li>
        <li>تغيير حجم الخط والمظهر ليناسب عينيك.</li>
        <li>اختبارات وإرشاد عند التعثر.</li>
        <li>الكتاب ودليل الإرشاد في تطبيق واحد.</li>
      </ul>
    </div>
    <div>
      <h2 class="display">من الشراء إلى القراءة.</h2>
      <ol class="steps" style="margin-top:24px">
        <li><b>اشترِ الكتاب.</b> بعد الدفع يظهر رمزك مباشرة.</li>
        <li><b>افتح الرابط في Chrome أو Safari</b> وثبّت الكتاب على جهازك.</li>
        <li><b>أدخل الرمز مرة واحدة</b> داخل التطبيق.</li>
        <li><b>اقرأ بلا إنترنت</b> على جوالك أو لابتوبك أو آيبادك.</li>
      </ol>
    </div>
  </div>
</section>
<section class="band">
  <div class="wrap" style="max-width:760px">
    <h2 class="display" style="margin-bottom:20px">إن كنت على آيفون أو آيباد.</h2>
    <p class="lead">ثبّت الكتاب أولاً ثم أدخل الرمز داخل التطبيق، حتى لا يُحسب جهازك مرتين. وإن فتحت الرابط من داخل واتساب أو إنستغرام فانسخه وافتحه في Safari أو Chrome، لأن تلك المتصفحات لا تستطيع حفظ الكتاب.</p>
    <div class="row" style="margin-top:28px">%(cta)s<a class="link" href="faq.html">أسئلة التثبيت</a></div>
  </div>
</section>
</main>''' % {'cta': cta_buttons()}
    page('book.html', 'الكتاب التفاعلي — أوّل الخطوات', 'كتاب تفاعلي يُثبَّت على جهازك ويعمل بلا إنترنت.', body, 'book.html')

# ============ الجوانب ============
def build_aspects():
    blocks = ''
    for a in ASPECTS:
        lis = ''.join('<li>%s</li>' % (t['t']) for t in a['topics'])
        blocks += ('<div class="aspect" id="a%d"><div class="no" aria-hidden="true">%d</div><div><h3>%s</h3><p class="note" style="margin:0">%s</p><ul>%s</ul></div></div>' %
                   (a['n'], a['n'], a['title'], a['sub'] or '', lis))
    body = '''
<main>
<section class="band" style="padding-top:calc(64px + 72px);padding-bottom:40px">
  <div class="wrap"><h1 class="display" style="font-size:clamp(38px,6vw,76px)">ثمانية جوانب.</h1>
  <p class="lead" style="margin-top:20px">كل جانب فصل كامل بمواضيعه. هذه أسماء المواضيع كما وردت في الكتاب.</p></div>
</section>
<section class="band" style="padding-top:0"><div class="wrap">%s
  <div class="row" style="margin-top:48px">%s</div></div></section>
</main>''' % (blocks, cta_buttons())
    page('aspects.html', 'الجوانب الثمانية — أوّل الخطوات', 'ثمانية جوانب في %d موضوعاً.' % N_TOPICS, body, 'aspects.html')

# ============ المؤلف ============
def build_author():
    body = '''
<main><section class="band" style="padding-top:calc(64px + 72px)"><div class="wrap author">
  <h1 class="display" style="font-size:clamp(38px,6vw,76px)">نورس الشمري</h1>
  __BIO_FULL__
  <p class="lead">«أوّل الخطوات» كتاب عن الوعي قبل الزواج، يرافقه محتوى حواري قصير بين آدم وليان على إنستغرام وفيسبوك وتيك توك.</p>
  <div class="row" style="margin-top:28px">%s<a class="link" href="%s">تابعنا على إنستغرام</a></div>
</div></section></main>''' % (cta_buttons(), IG_URL)
    page('author.html', 'المؤلف — أوّل الخطوات', 'نورس الشمري، مؤلف كتاب أوّل الخطوات.', body, 'author.html')

# ============ الشراء ============
def build_buy():
    body = '''
<main><section class="band" style="padding-top:calc(64px + 64px)"><div class="wrap buy-grid">
  <div>
    <h1 class="display" style="font-size:clamp(36px,5.4vw,64px)" data-when="sale">احصل على الكتاب.</h1>
    <h1 class="display" style="font-size:clamp(36px,5.4vw,64px)" data-when="pre">يصدر قريباً.</h1>
    <p class="lead" style="margin-top:18px" data-when="sale">تدفع عند «ويل»، ويظهر رمزك فور اكتمال الدفع. لا نرى بيانات بطاقتك.</p>
    <p class="lead" style="margin-top:18px" data-when="pre">لم يبدأ البيع بعد. سجّل اهتمامك لنخبرك أولاً.</p>
    <ol class="steps" style="margin-top:36px" data-when="sale">
      <li>تدفع عند «ويل» بالطريقة التي تناسبك.</li>
      <li>تعود إلى هنا ويظهر رمزك.</li>
      <li>تثبّت الكتاب وتدخل الرمز مرة واحدة.</li>
    </ol>
  </div>
  <div class="card">
    <div class="bookbox"><img src="img/cover.webp" alt="" width="110" height="172"><div><h3 style="margin:0">أوّل الخطوات</h3><span class="note">الكتاب التفاعلي ودليل الإرشاد</span></div></div>
    <div data-when="sale">
      <div class="price empty" data-price-box>__PRICEPH__</div>
      <ul class="ticks"><li>الكتاب كاملاً بجوانبه الثمانية.</li><li>رمز خاص بك يعمل على ثلاثة أجهزة.</li><li>يعمل بلا إنترنت بعد أول فتح.</li><li>التحديثات تصل إلى أجهزتك.</li></ul>
      __FORM__
      <p class="pay-note">طرق الدفع تظهر في صفحة «ويل»، ومنها فيزا وماستركارد وزين كاش وكي كارد.</p>
    </div>
    <div data-when="pre">
      <p class="lead" style="margin-bottom:24px">نراسلك على واتساب بموافقتك فقط، ولن نرسل لك غير موعد الإصدار.</p>
      <a class="btn btn-gold" style="width:100%" href="waitlist.html">سجّل اهتمامك</a>
    </div>
  </div>
</div></section></main>
__DEMO__'''
    agree = ('<label class="check"><input type="checkbox" id="agree"%s><span>أوافق على <a class="link" href="legal.html#terms">الشروط</a> و<a class="link" href="legal.html#refund">سياسة الاسترجاع</a>.</span></label>')
    if PROD:
        # نموذج HTML عادي: يرسل إلى الخادم الذي ينشئ رابط «ويل» ثم يحوّل المتصفح إليه (لا جافاسكربت في الدفع نفسه)
        ts = ''
        if ARGS.turnstile:
            ts = '<div class="cf-turnstile" data-sitekey="%s" data-language="ar" style="margin:0 0 16px"></div><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>' % ARGS.turnstile
        form = ('<form id="buy-form" action="%s/api/checkout" method="post"><p class="warn" id="buy-err" role="alert" hidden style="margin-bottom:16px"></p>'
                + (agree % ' name="agree" value="on" required') + ts +
                '<button class="btn btn-gold" style="width:100%%" type="submit">ادفع عبر ويل</button></form>') % READER_ORIGIN
        demo = ''
    else:
        form = ('<form action="/api/checkout" method="post" onsubmit="return false">' + (agree % '') +
                '<button class="btn btn-gold" style="width:100%" type="button" data-demo-pay>ادفع عبر ويل</button></form>')
        demo = ('<dialog id="demo-dlg"><h3>هذا نموذج تجريبي</h3><p>في الموقع الحي ينتقل الزائر هنا إلى صفحة الدفع عند «ويل»، ثم يعود إلى صفحة الشكر ليرى رمزه.</p>'
                '<div class="row"><a class="btn btn-gold btn-sm" href="thanks.html?state=ok">شاهد صفحة الشكر</a><button class="btn btn-line btn-sm" data-close>إغلاق</button></div></dialog>')
    body = body.replace('__FORM__', form).replace('__DEMO__', demo)
    page('buy.html', 'الشراء — أوّل الخطوات', 'احصل على كتاب أوّل الخطوات التفاعلي.', body)

# ============ الشكر ============
def build_thanks():
    states = [('ok', 'مدفوع'), ('pending', 'قيد المعالجة'), ('failed', 'لم يكتمل'), ('expired', 'منتهي'), ('unknown', 'غير معروف'), ('refunded', 'مسترجع')]
    extra = '<div class="seg"><span>حالة الصفحة:</span>%s</div>' % ''.join('<a data-st="%s" href="thanks.html?state=%s">%s</a>' % (k, k, v) for k, v in states)
    body = '''
<main><section class="band" style="padding-top:calc(64px + 64px)"><div class="wrap" style="max-width:780px">
<div class="warn" id="test-banner" hidden style="margin-bottom:32px"><b>هذا طلب تجريبي.</b> لم يُدفع فيه مال حقيقي، والرمز الذي يظهر هنا للاختبار فقط.</div>

<div class="state" data-state="ok">
  <h1 class="display" style="font-size:clamp(36px,5.4vw,64px)">تم الدفع. هذا رمزك.</h1>
  <p class="lead" style="margin:18px 0 28px">احفظه أو انسخه، فهو مفتاح كتابك على أجهزتك الثلاثة.</p>
  <p><span class="code" id="the-code">AWL-XXXXX-XXXXX-XXXXX-XXXXX</span></p>
  <div class="row" style="margin:28px 0 40px"><button class="btn btn-gold" id="copy-code">انسخ الرمز</button><a class="btn btn-line" href="%(reader)s">افتح الكتاب</a></div>
  <div class="warn" style="margin-bottom:40px"><b>افتح الرابط في Chrome أو Safari.</b> إن كنت داخل إنستغرام أو واتساب فانسخ الرابط وافتحه في المتصفح، لأن التطبيق لا يستطيع حفظ الكتاب هناك.</div>
  <h2 class="display" style="font-size:30px;margin-bottom:24px">ثبّت الكتاب وأدخل الرمز.</h2>
  <ol class="steps">
    <li><b>ثبّت الكتاب.</b> آيفون وآيباد: زر «المشاركة» ثم «إضافة إلى الشاشة الرئيسية». أندرويد: «تثبيت التطبيق» من القائمة. لابتوب: أيقونة التثبيت في شريط العنوان.</li>
    <li><b>افتحه من الأيقونة الجديدة</b> وأدخل رمزك. تحتاج إنترنت هذه المرة فقط.</li>
    <li><b>اقرأ بلا إنترنت</b> بعد ذلك على كل جهاز ثبّتّه، حتى ثلاثة أجهزة.</li>
  </ol>
  <p class="note" style="margin-top:32px">صفحة الشكر هذه قابلة للحفظ: ارجع إليها من الرابط نفسه في أي وقت لترى رمزك. وإن احتجت مساعدة فاذهب إلى <a class="link" href="recover.html">استرجاع الرمز</a>.</p>
</div>

<div class="state center" data-state="pending">
  <h1 class="display" style="font-size:clamp(34px,5vw,56px)">ننتظر تأكيد الدفع.</h1>
  <p class="lead" style="margin:18px auto 0">قد يستغرق التأكيد دقيقة. اترك هذه الصفحة مفتوحة، وسيظهر رمزك هنا تلقائياً.</p>
  <div class="bar-wait"><i></i></div>
  <p class="note" id="pending-late" hidden style="margin:24px auto 0;max-width:34em">تأخر التأكيد أكثر من المعتاد. إن كنت قد دفعت فلا تدفع مرة ثانية، وسيظهر رمزك هنا حين يصل التأكيد. وإن طال الأمر فراسلنا من صفحة <a class="link" href="recover.html">استرجاع الرمز</a>.</p>
</div>

<div class="state center" data-state="failed">
  <h1 class="display" style="font-size:clamp(34px,5vw,56px)">لم يكتمل الدفع.</h1>
  <p class="lead" style="margin:18px auto 28px">لم يصلنا تأكيد الدفع. يمكنك المحاولة مرة أخرى، وإن كنت ترى أن مبلغاً خُصم منك فراسلنا.</p>
  <div class="row"><a class="btn btn-gold" href="buy.html">حاول مرة أخرى</a><a class="link" href="recover.html">دفعت وتظن أن الخصم تم؟</a></div>
</div>

<div class="state center" data-state="expired">
  <h1 class="display" style="font-size:clamp(34px,5vw,56px)">انتهت صلاحية رابط الدفع.</h1>
  <p class="lead" style="margin:18px auto 28px">روابط الدفع تنتهي بعد ساعة. ابدأ من جديد وسنجهز لك رابطاً آخر.</p>
  <div class="row"><a class="btn btn-gold" href="buy.html">ابدأ من جديد</a></div>
</div>

<div class="state center" data-state="unknown">
  <h1 class="display" style="font-size:clamp(34px,5vw,56px)">لم نجد هذا الطلب.</h1>
  <p class="lead" style="margin:18px auto 28px">تأكد من أنك فتحت الرابط كاملاً كما وصلك بعد الدفع. وإن دفعت فعلاً فراسلنا وسنجده لك.</p>
  <div class="row"><a class="btn btn-gold" href="recover.html">استرجاع الرمز</a></div>
</div>

<div class="state center" data-state="refunded">
  <h1 class="display" style="font-size:clamp(34px,5vw,56px)">أُوقف هذا الرمز.</h1>
  <p class="lead" style="margin:18px auto 28px">أُوقف الرمز لأن مبلغ هذا الطلب أُعيد إليك. إن كان ذلك خطأ فراسلنا.</p>
  <div class="row"><a class="link" href="recover.html">راسلنا</a></div>
</div>

</div></section></main>''' % {'reader': READER_URL}
    # العنوان يحمل مرجع الطلب وهو سرّ المشتري: لا فهرسة ولا تسريب عبر Referer
    page('thanks.html', 'شكراً — أوّل الخطوات', 'رمز كتابك التفاعلي.', body, '', extra,
         head_extra='<meta name="robots" content="noindex"><meta name="referrer" content="no-referrer">')

# ============ استرجاع الرمز ============
def build_recover():
    body = '''
<main><section class="band" style="padding-top:calc(64px + 64px)"><div class="wrap" style="max-width:720px">
  <h1 class="display" style="font-size:clamp(36px,5.4vw,64px)">لم يظهر لك الرمز؟</h1>
  <p class="lead" style="margin:18px 0 32px">هذا يحدث إن أغلقت صفحة الشكر قبل أن ترى الرمز. دفعتك محفوظة ونعيد لك الرمز.</p>
  <ol class="steps">
    <li><b>أولاً:</b> افتح صفحة الشكر من الرابط نفسه إن كان لا يزال في المتصفح أو في الرسائل. الرمز يظهر فيها دائماً.</li>
    <li><b>إن لم تجده:</b> راسلنا على واتساب واكتب اسمك، ورقم الهاتف الذي دفعت به، ووقت الدفع التقريبي.</li>
    <li><b>نجد طلبك</b> في لوحة «ويل» ونرسل لك رمزك.</li>
  </ol>
  <p style="margin-top:36px"><a class="btn btn-gold" href="%s">راسلنا على واتساب: %s</a></p>
  <p class="note" style="margin-top:14px">لا ترسل لنا بيانات بطاقتك أبداً. نحتاج فقط ما ذُكر أعلاه.</p>
</div></section></main>''' % (SUPPORT_HREF, SUPPORT_WA)
    page('recover.html', 'استرجاع الرمز — أوّل الخطوات', 'كيف تسترجع رمز كتابك إن لم يظهر لك.', body)

# ============ الأسئلة ============
def build_faq():
    body = '''
<main><section class="band" style="padding-top:calc(64px + 64px)"><div class="wrap" style="max-width:820px">
  <h1 class="display" style="font-size:clamp(36px,5.4vw,64px);margin-bottom:36px">الأسئلة الشائعة</h1>
  %s
  <p style="margin-top:36px" class="lead">لم تجد سؤالك؟ راسلنا على واتساب: %s</p>
</div></section></main>''' % (faq_items(FAQ), SUPPORT_WA)
    page('faq.html', 'الأسئلة الشائعة — أوّل الخطوات', 'إجابات عن الكتاب والدفع والرمز والتثبيت.', body, 'faq.html')

# ============ قائمة الانتظار ============
def build_waitlist():
    body = '''
<main><section class="band" style="padding-top:calc(64px + 64px)"><div class="wrap split">
  <div>
    <h1 class="display" style="font-size:clamp(36px,5.4vw,64px)">اعرف أولاً حين يصدر الكتاب.</h1>
    <p class="lead" style="margin-top:18px">اكتب اسمك ورقم واتساب. نرسل لك موعد الإصدار فقط، وتستطيع التوقف متى شئت.</p>
    <p style="margin-top:28px"><a class="link" href="%s">أو ابدأ بالدليل المجاني</a></p>
  </div>
  <div class="card">
    __WL__
  </div>
</div></section></main>''' % GUIDE_URL
    form = '''<form id="waitlist-form" action="#" method="post">
      <div class="field"><label for="nm">الاسم</label><input id="nm" name="name" type="text" autocomplete="name" required></div>
      <div class="field"><label for="ph">رقم واتساب (مع رمز الدولة)</label><input class="ltr" id="ph" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="+964…" required></div>
      <label class="check"><input type="checkbox" name="consent" value="yes" required><span>أوافق على أن يراسلني «أوّل الخطوات» على واتساب بشأن موعد الإصدار فقط. وأعلم أن بإمكاني الإيقاف في أي وقت. <a class="link" href="legal.html#privacy">سياسة الخصوصية</a></span></label>
      <button class="btn btn-gold" style="width:100%" type="submit">سجّل اهتمامي</button>
    </form>
    <p class="warn" id="waitlist-err" role="alert" hidden style="margin-top:16px">لم يصل تسجيلك. حاول مرة أخرى بعد قليل.</p>
    <div id="waitlist-ok" hidden><h3>تم التسجيل.</h3><p class="lead">سنراسلك حين يصدر الكتاب.</p></div>'''
    if PROD and not ARGS.waitlist:
        # لا توجد جهة تستقبل الأرقام بعد: نوجّه إلى صفحة الدليل المجاني الحالية التي فيها موافقة صريحة، ولا نجمع أرقاماً بلا مكان آمن لها
        form = ('<h3 style="margin-top:0">التسجيل عبر الدليل المجاني</h3><p class="lead" style="margin:12px 0 24px">سجّل اسمك ورقمك مع تحميل الدليل المجاني، وهناك موافقتك على المراسلة مكتوبة بوضوح.</p>'
                '<a class="btn btn-gold" style="width:100%%" href="%s">ابدأ بالدليل المجاني</a>' % GUIDE_URL)
    body = body.replace('__WL__', form)
    page('waitlist.html', 'قائمة الانتظار — أوّل الخطوات', 'سجّل اهتمامك لتعرف أولاً حين يصدر الكتاب.', body)

# ============ القانونية ============
def build_legal():
    body = '''
<main><section class="band" style="padding-top:calc(64px + 64px)"><div class="wrap">
__DRAFT_BANNER__
<div class="legal">
  <nav aria-label="أقسام الصفحة"><a href="#privacy">الخصوصية</a><a href="#terms">الشروط</a><a href="#refund">الاسترجاع</a></nav>
  <div>
  <section id="privacy"><h2>الخصوصية</h2>
    <p>نجمع الحد الأدنى من البيانات:</p>
    <ul><li><b>قائمة الانتظار:</b> الاسم ورقم واتساب، وبموافقتك فقط، لنراسلك بشأن الإصدار. تستطيع طلب الحذف في أي وقت.</li>
    <li><b>الشراء:</b> يتم الدفع عند «ويل». لا نرى ولا نحفظ بيانات بطاقتك. يصلنا من «ويل» رقم الطلب وحالة الدفع.</li>
    <li><b>الكتاب:</b> نحفظ معرّفاً عشوائياً لكل جهاز يستعمل الرمز، لنطبق حد الأجهزة الثلاثة. لا نربطه باسمك.</li>
    <li><b>متصفحك:</b> بعد الدفع نحفظ على جهازك مرجع طلبك فقط، لتعيد فتح صفحة الشكر وترى رمزك. لا نستعمل ملفات تعريف ارتباط للتتبع.</li>
    <li><b>الزيارات:</b> لا يستعمل هذا الموقع أدوات تتبع ولا إعلانات.</li></ul>
    <p>لا نبيع بياناتك ولا نشاركها مع جهة إعلانية.</p></section>
  <section id="terms"><h2>الشروط</h2>
    <ul><li>الرمز لك وحدك، ويعمل على ثلاثة أجهزة كحد أقصى.</li>
    <li>لا يجوز مشاركة الرمز أو بيعه أو نشر محتوى الكتاب. نحتفظ بحق إيقاف الرمز المخالف.</li>
    <li>الكتاب أداة للحوار والتفكير. لا يقدّم فتاوى ولا أحكاماً قانونية ولا تشخيصاً نفسياً، ولا يغني عن استشارة مختص.</li>
    <li>قد يُحدَّث الكتاب، وتصل التحديثات إلى أجهزتك.</li></ul></section>
  <section id="refund"><h2>الاسترجاع</h2>
    __REFUND__
    <p style="margin-top:20px">عند الموافقة على الاسترجاع يُعاد المبلغ بالطريقة التي دفعت بها، وتحدد «ويل» مدة المعالجة، ويُوقف رمزك عند الاسترجاع.</p></section>
  </div>
</div></div></section></main>'''
    page('legal.html', 'الخصوصية والشروط والاسترجاع — أوّل الخطوات', 'سياسة الخصوصية وشروط الاستعمال وسياسة الاسترجاع.', body)

def csp():
    origins = {READER_ORIGIN}
    if ARGS.waitlist:
        m = re.match(r'^(https?://[^/]+)', ARGS.waitlist)
        if m: origins.add(m.group(1))
    ts = ' https://challenges.cloudflare.com' if ARGS.turnstile else ''
    parts = ["default-src 'self'", "script-src 'self'" + ts, "style-src 'self' 'unsafe-inline'", "img-src 'self' data:", "font-src 'self'",
             "connect-src 'self' " + ' '.join(sorted(origins)), 'frame-src ' + (ts.strip() or "'none'"), "object-src 'none'", "base-uri 'none'"]
    return '; '.join(parts)

def write_deploy_files():
    """config.js + headers + robots for the deployable folder"""
    (OUT / 'config.js').write_text('window.AWWAL=%s;\n' % json.dumps({'reader': READER_ORIGIN, 'waitlist': ARGS.waitlist, 'guide': GUIDE_URL}, ensure_ascii=False), encoding='utf-8')
    (OUT / 'robots.txt').write_text('User-agent: *\nAllow: /\nDisallow: /thanks.html\n', encoding='utf-8')
    (OUT / '_headers').write_text(
        '/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Frame-Options: DENY\n'
        '  Permissions-Policy: camera=(), microphone=(), geolocation=()\n  Content-Security-Policy: %s\n\n'
        '/thanks.html\n  Referrer-Policy: no-referrer\n  X-Robots-Tag: noindex\n  Cache-Control: no-store\n\n'
        '/fonts/*\n  Cache-Control: public, max-age=31536000, immutable\n\n'
        '/img/*\n  Cache-Control: public, max-age=604800\n\n'
        '/css/*\n  Cache-Control: public, max-age=300, must-revalidate\n\n'
        '/js/*\n  Cache-Control: public, max-age=300, must-revalidate\n\n'
        '/config.js\n  Cache-Control: no-cache\n' % csp(), encoding='utf-8')

def leftovers():
    """placeholders still in the pages: things the author has to decide before the real release"""
    found = {}  # الرسالة -> الصفحات
    def put(msg, f):
        found.setdefault(msg, [])
        if f not in found[msg]: found[msg].append(f)
    for f in sorted(OUT.glob('*.html')):
        t = re.sub(r'<script.*?</script>|<svg.*?</svg>', '', f.read_text(encoding='utf-8'), flags=re.S)
        for m in re.finditer(r'\[[^\]\n<>]{0,200}[\u0600-\u06FF][^\]\n<>]{0,200}\]', t):
            s = m.group(0)
            if 'نبذة المؤلف' in s: put('نبذة المؤلف: اكتبها في الموقع\\نصوص_تكتبها_أنت\\نبذة_المؤلف_قصيرة.txt و\\نبذة_المؤلف_كاملة.txt', f.name)
            elif 'سياسة الاسترجاع' in s: put('سياسة الاسترجاع: اكتبها في الموقع\\نصوص_تكتبها_أنت\\سياسة_الاسترجاع.txt', f.name)
            elif 'رقم واتساب الدعم' in s: put('رقم واتساب الدعم لم يُحدَّد بعد (يسألك عنه بناء_الموقع_للنشر.bat)', f.name)
            else: put('نص ناقص: ' + s[:60], f.name)
        if 'مسودة للمراجعة' in t: put('شريط «مسودة للمراجعة» في صفحة الشروط (يزول بعد أن تراجع النصوص وتجيب «نعم» في بناء_الموقع_للنشر.bat)', f.name)
    if PROD and ('.invalid' in READER_ORIGIN or 'example.com' in READER_ORIGIN): put('عنوان مشروع القارئ لم يُحدَّد بعد، فالموقع يبقى «قبل الصدور» ولا يبيع', 'config.js')
    return found

def main():
    for sub in ('img', 'css', 'js'):
        (OUT / sub).mkdir(parents=True, exist_ok=True)
    if PROD:  # the assets come from the prototype folder (same files, one copy to maintain)
        for d in ('css', 'js', 'img', 'fonts'):
            shutil.copytree(PROTO / d, OUT / d, dirs_exist_ok=True)
        shutil.copy2(PROTO / 'fonts.css', OUT / 'fonts.css')
    # صورة الدليل المجاني
    if GUIDE_IMG.exists() and not (OUT / 'img' / 'guide.webp').exists():
        from PIL import Image
        im = Image.open(GUIDE_IMG).convert('RGB')
        im.thumbnail((680, 960))
        im.save(OUT / 'img' / 'guide.webp', 'WEBP', quality=85)
    # أيقونة الموقع
    (OUT / 'img' / 'favicon.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-12 -12 24 24"><rect x="-12" y="-12" width="24" height="24" rx="5" fill="#0F1E4A"/>%s</svg>' % MARK.split('>', 1)[1].rsplit('</svg>', 1)[0], encoding='utf-8')
    build_index(); build_book(); build_aspects(); build_author(); build_buy()
    build_thanks(); build_recover(); build_faq(); build_waitlist(); build_legal()
    if PROD: write_deploy_files()
    print('aspects:', [(a['n'], a['title'], len(a['topics'])) for a in ASPECTS], 'topics total', N_TOPICS)
    left = leftovers()
    if PROD:
        print('\nما بقي لتقرره قبل الإعلان (%d):' % len(left) if left else '\nلا شيء ناقص في الصفحات.')
        for msg, files in left.items(): print('  - %s  [%s]' % (msg, '، '.join(files)))
        if left and ARGS.strict:
            print('STRICT: رفضت إنهاء البناء لأن في الصفحات نصوصاً ناقصة.'); sys.exit(1)

if __name__ == '__main__':
    main()
