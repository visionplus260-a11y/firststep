// تقرير المنصات: يجلب الأرقام من الخادم بعد كلمة السر ويعرضها. لا مكتبات.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var el = function (tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  var days = 30;
  var MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  var nice = function (d) { return Number(d.slice(8)) + ' ' + MONTHS[Number(d.slice(5, 7)) - 1]; };
  var LINKS = [['instagram', '/ig'], ['facebook', '/fb'], ['tiktok', '/tt'], ['whatsapp', '/wa'], ['youtube', '/yt'], ['telegram', '/tg']];
  var post = function (u, o) { return fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(o || {}) }); };

  function showLogin(why, hint) {
    $('view').hidden = true; $('logout').hidden = true; $('login').hidden = false;
    if (hint) { var h = $('login-hint'); h.textContent = 'هذه معاينة على جهازك. كلمة السر التجريبية: '; var c = el('b', 'ltr', hint); c.style.display = 'inline-block'; h.appendChild(c); h.hidden = false; }
    if (why === 'no_password') { $('login-form').hidden = true; $('login-lead').textContent = 'لم تُوضع كلمة سر بعد. افتح ملف settings.env في مجلد awwal-data، واكتب ADMIN_PASSWORD من 10 أحرف على الأقل، ثم أعد تشغيل الموقع.'; }
  }
  function load() {
    return fetch('/api/admin/report?days=' + days, { cache: 'no-store' }).then(function (r) { return r.json().then(function (j) { return { s: r.status, j: j }; }); }).then(function (x) {
      if (x.s !== 200) return showLogin(x.j.error, x.j.hint); draw(x.j);
    });
  }

  // رسائل المتابعة: تُفتح في واتساب مكتوبة، وصاحب الموقع يعدّلها ويرسلها بنفسه
  var group = '', ORDER = ['الأولى', 'الثانية', 'الثالثة'];
  function message(p, d) {
    var name = p.name.split(' ')[0], link = d.origin + (d.open ? '/buy' : '/book') + '?source=whatsapp';
    if (p.stage === 'bought') return 'مرحباً ' + name + '، شكراً لثقتكم. هل فُتح الكتاب على أجهزتكم بسهولة؟ إن واجهتكم مشكلة في الرمز نحلّها هنا.';
    return ['', 'السلام عليكم ' + name + '، معكم «أوّل الخطوات». طلبتم الدليل المجاني من موقعنا، فهل فُتح عندكم بسهولة؟ إن لم يفتح نرسله لكم هنا.\n\nلإيقاف الرسائل اكتبوا «إيقاف».',
      'مرحباً ' + name + '. أي سؤال في الدليل توقفتم عنده أكثر؟ يهمّنا أن نعرف، ويسعدنا أن نسمع رأيكم.',
      'مرحباً ' + name + '. الدليل يشرح كيف يبدأ الحوار، وفي كتاب «أوّل الخطوات» الأسئلة نفسها: 58 موضوعاً في ثمانية جوانب، ومعها إرشاد حين يتعثر الحوار.\n\n' + (d.open ? 'تجدونه هنا: ' : 'شاهدوا ما فيه هنا: ') + link][p.next] || '';
  }

  // منشورات الرئيسية
  var PERR = { title: 'اكتب عنواناً، حرفين على الأقل.', link: 'الرابط يبدأ بـ / لصفحة من الموقع، أو بـ https://', image_size: 'الصورة أكبر من 1.5 ميغابايت. صغّرها وجرّب.', image_type: 'الصورة لازم تكون JPG أو PNG أو WebP.' };
  function loadPosts() {
    fetch('/api/admin/posts').then(function (r) { return r.json(); }).then(function (j) {
      var ul = $('posts-list'); if (!ul) return; ul.textContent = ''; var list = (j && j.posts) || [];
      $('posts-n').textContent = '(' + list.length + ')';
      if (!list.length) ul.appendChild(el('li', 'note', 'ما نشرت شيئاً بعد.'));
      list.forEach(function (p) {
        var li = el('li'); li.appendChild(el('b', '', p.title)); li.appendChild(el('span', 'note', nice(p.at.slice(0, 10)) + (p.img ? '، مع صورة' : '')));
        var del = el('button', 'btn btn-line btn-sm', 'احذف'); del.type = 'button';
        del.addEventListener('click', function () {
          if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = 'متأكد؟'; setTimeout(function () { del.dataset.sure = ''; del.textContent = 'احذف'; }, 4000); return; }
          post('/api/admin/post-delete', { id: p.id }).then(loadPosts);
        });
        li.appendChild(del); ul.appendChild(li);
      });
    }).catch(function () {});
  }
  document.addEventListener('DOMContentLoaded', function () {
    var f = $('post-form'); if (!f) return;
    f.addEventListener('submit', function (e) {
      e.preventDefault(); var err = $('post-err'), btn = f.querySelector('button[type=submit]'); err.hidden = true; btn.disabled = true;
      fetch('/api/admin/posts', { method: 'POST', body: new FormData(f) }).then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (j) {
        btn.disabled = false;
        if (j.ok) { f.reset(); loadPosts(); return; }
        err.textContent = PERR[j.error] || 'ما انحفظ المنشور. حاول مرة ثانية.'; err.hidden = false;
      }).catch(function () { btn.disabled = false; err.textContent = 'ما انحفظ المنشور. تأكد من الإنترنت.'; err.hidden = false; });
    });
  });
  var regList = [];
  function drawReg(d) { // المسجّلون بالأرقام: العدد، والبلدان، والإيميلات
    var R = d.reg; $('reg').hidden = !R; if (!R) return;
    var cards = $('reg-cards'); cards.textContent = '';
    [['كل المسجّلين', R.total], ['اليوم', R.today], ['آخر 7 أيام', R.week], ['معهم إيميل', R.emails], ['اشتروا', R.bought]].forEach(function (c) {
      var b = el('div', 'reg-card'); b.appendChild(el('span', '', c[0])); b.appendChild(el('b', '', String(c[1]))); cards.appendChild(b);
    });
    var box = $('reg-countries'); box.textContent = '';
    var top = R.countries.length ? R.countries[0].n : 1;
    if (!R.countries.length) box.appendChild(el('p', 'note', 'يظهر هنا بلد كل مسجّل حسب رمز رقمه.'));
    R.countries.forEach(function (c) {
      var r = el('div', 'reg-c'); r.appendChild(el('span', '', c.name)); var bar = el('div'); var i = el('i'); i.style.width = Math.max(2, c.n / top * 100) + '%'; bar.appendChild(i); r.appendChild(bar); r.appendChild(el('em', '', String(c.n))); box.appendChild(r);
    });
    regList = d.leads.filter(function (p) { return !p.test; }).slice().sort(function (a, b) { return a.at < b.at ? 1 : -1; });
    $('reg-emails-n').textContent = '(' + R.emails + ')';
    paintReg();
  }
  function paintReg() {
    var q = ($('reg-q').value || '').trim().toLowerCase(), tb = $('reg-rows'); tb.textContent = '';
    var shown = regList.filter(function (p) { return !q || [p.name, p.email, p.country, p.phone].join(' ').toLowerCase().indexOf(q) > -1; });
    $('reg-empty').hidden = !!shown.length;
    shown.forEach(function (p) {
      var tr = el('tr'); tr.appendChild(el('td', '', p.name));
      var e = el('td', 'ltr'); if (p.email) { var a = el('a', '', p.email); a.href = 'mailto:' + p.email; e.appendChild(a); } else e.textContent = '—'; tr.appendChild(e);
      tr.appendChild(el('td', 'ltr', p.phone)); tr.appendChild(el('td', '', p.country || '')); tr.appendChild(el('td', '', nice(p.at.slice(0, 10)))); tb.appendChild(tr);
    });
  }
  document.addEventListener('DOMContentLoaded', function () { var q = $('reg-q'); if (q) q.addEventListener('input', paintReg); });
  function draw(d) {
    $('login').hidden = true; $('view').hidden = false; $('logout').hidden = false;
    document.querySelectorAll('[data-days]').forEach(function (b) { b.setAttribute('aria-pressed', String(Number(b.dataset.days) === days)); });
    $('range').textContent = 'من ' + nice(d.from) + ' إلى ' + nice(d.to) + '.';

    if (d.demo && !document.querySelector('.test-bar')) document.body.prepend(el('div', 'warn test-bar', 'هذه أرقام وأسماء مخترعة لعرض شكل التقرير، وليست من حساباتك.'));
    var ul = $('notes'); ul.textContent = ''; d.notes.forEach(function (n) { ul.appendChild(el('li', n.kind, n.text)); });

    var max = Math.max.apply(null, [1].concat(d.rows.map(function (r) { return r.got; })));
    var rate = function (r) { return r.guide ? String(Math.round(Math.min(1, r.got / r.guide) * 100)) : '–'; };
    var cells = function (tr, r) {
      [['زاروا الموقع', r.visit], ['فتحوا صفحة الدليل', r.guide], ['سجّلوا', r.lead], ['وصلهم الدليل', r.got], ['من كل 100 زائر', rate(r)]].forEach(function (c, i) {
        var td = el('td', i === 3 ? 'got' : ''); td.dataset.t = c[0]; td.appendChild(el('span', 'num', String(c[1])));
        if (i === 3 && !r.sum) { var bar = el('i'); bar.style.width = (r.got / max * 100) + '%'; var w = el('span', 'bar'); w.setAttribute('aria-hidden', 'true'); w.appendChild(bar); td.appendChild(w); }
        tr.appendChild(td);
      });
    };
    var tb = $('rows'); tb.textContent = '';
    d.rows.forEach(function (r) { var tr = el('tr'), th = el('th', '', r.name); th.scope = 'row'; tr.appendChild(th); cells(tr, r); tb.appendChild(tr); });
    var tf = $('sum'); tf.textContent = ''; var t = el('tr'), h = el('th', '', 'المجموع'); h.scope = 'row'; t.appendChild(h); d.total.sum = 1; cells(t, d.total); tf.appendChild(t);
    $('auto').textContent = d.auto ? 'لم نحسب ' + d.auto + ' من الزيارات الآلية (برامج فيسبوك وغوغل التي تفحص الروابط).' : '';

    // أعمدة الأيام: عمود واحد لكل يوم، والتفصيل في السطر أعلاه عند اللمس أو المرور
    var list = [], end = Date.parse(d.to + 'T00:00:00Z'), start = Math.max(Date.parse(d.from + 'T00:00:00Z'), end - 89 * 864e5);
    for (var x = start; x <= end; x += 864e5) { var k = new Date(x).toISOString().slice(0, 10), by = d.days[k] || {}; list.push({ k: k, by: by, n: Object.keys(by).reduce(function (a, s) { return a + by[s]; }, 0) }); }
    var top = Math.max.apply(null, [1].concat(list.map(function (z) { return z.n; }))), box = $('days'); box.textContent = '';
    var line = function (z) { return nice(z.k) + ': ' + (z.n ? z.n + ' (' + Object.keys(z.by).map(function (s) { return d.names[s] + ' ' + z.by[s]; }).join('، ') + ')' : 'لا شيء'); };
    list.forEach(function (z) {
      var b = el('button'); b.type = 'button'; b.setAttribute('aria-label', line(z)); var i = el('i'); i.style.height = z.n ? Math.max(4, z.n / top * 100) + '%' : '2px'; if (!z.n) i.className = 'zero'; b.appendChild(i);
      var on = function () { $('day-line').textContent = line(z); }; b.addEventListener('mouseenter', on); b.addEventListener('focus', on); b.addEventListener('click', on); box.appendChild(b);
    });
    var best = list.reduce(function (a, z) { return z.n > a.n ? z : a; }, list[0]);
    $('day-line').textContent = best.n ? 'أعلى يوم: ' + line(best) : 'لا تحميلات في هذه الفترة بعد.';
    var ax = $('days-x'); ax.textContent = ''; ax.appendChild(el('span', '', nice(list[0].k))); if (list.length > 1) ax.appendChild(el('span', '', nice(list[list.length - 1].k)));

    var lu = $('links'); lu.textContent = '';
    LINKS.forEach(function (l) {
      var li = el('li'), url = d.origin + l[1]; li.appendChild(el('b', '', d.names[l[0]])); var c = el('code', '', url.replace(/^https?:\/\//, '')); li.appendChild(c);
      var b = el('button', 'btn btn-line btn-sm', 'انسخ'); b.type = 'button';
      b.addEventListener('click', function () { (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { b.textContent = 'تم النسخ'; setTimeout(function () { b.textContent = 'انسخ'; }, 2000); }, function () { window.prompt('انسخ الرابط:', url); }); });
      li.appendChild(b); lu.appendChild(li);
    });

    drawReg(d);
    loadPosts();
    $('leads-n').textContent = d.leadsTotal ? '(' + d.leadsTotal + ')' : '';
    var L = $('leads'); L.textContent = '';
    var due = d.leads.filter(function (p) { return p.due; }).length;
    $('follow-say').textContent = !d.leads.length ? 'لا مسجّلين بعد. يظهر هنا كل من يسجّل للدليل.' : due ? 'رسائل اليوم: ' + due + '. ابدأ بها.' : 'لا رسائل مستحقة اليوم.';
    var groups = [['due', 'رسائل اليوم']].concat(Object.keys(d.stages).map(function (k) { return [k, d.stages[k]]; }), [['all', 'الكل']]);
    var inGroup = function (p, g) { return g === 'all' || (g === 'due' ? p.due : p.stage === g); };
    if (!group) group = due ? 'due' : 'all';
    var bar = $('stages'); bar.textContent = ''; bar.hidden = !d.leads.length;
    groups.forEach(function (g) {
      var n = d.leads.filter(function (p) { return inGroup(p, g[0]); }).length, b = el('button', '', g[1] + ' ' + n); b.type = 'button'; b.dataset.g = g[0]; b.setAttribute('aria-pressed', String(group === g[0]));
      b.addEventListener('click', function () { group = g[0]; draw(d); }); bar.appendChild(b);
    });
    var shown = d.leads.filter(function (p) { return inGroup(p, group); });
    if (d.leads.length && !shown.length) L.appendChild(el('p', 'note', 'لا أحد هنا الآن.'));
    shown.forEach(function (p) {
      var r = el('div', 'lead-row'), who = el('div', 'who'); who.appendChild(el('b', '', p.name)); who.appendChild(el('span', 'note ltr', p.phone)); if (p.email) who.appendChild(el('span', 'note ltr', p.email)); r.appendChild(who);
      var what = el('div', 'what'); what.appendChild(el('span', 'note', 'من ' + p.source + '، ' + nice(p.at.slice(0, 10)) + (p.test ? '، تجربة منك' : '')));
      what.appendChild(el('span', 'note', p.stage === 'no' ? 'لا تراسله' : p.due ? 'حان وقت الرسالة ' + ORDER[p.next - 1] : p.next ? 'الرسالة ' + ORDER[p.next - 1] + ' في ' + nice(p.on) : p.msgs ? 'آخر رسالة ' + nice(p.touched) : 'لم تراسله بعد')); r.appendChild(what);
      var sel = el('select'); sel.setAttribute('aria-label', 'أين وصل ' + p.name); Object.keys(d.stages).forEach(function (k) { var o = el('option', '', d.stages[k]); o.value = k; o.selected = k === p.stage; sel.appendChild(o); });
      sel.addEventListener('change', function () { post('/api/admin/lead-stage', { id: p.id, stage: sel.value }).then(load); }); r.appendChild(sel);
      var a = el('a', 'btn btn-sm ' + (p.due ? 'btn-main' : 'btn-line'), p.next || p.stage === 'bought' ? 'افتح رسالته' : 'افتح المحادثة');
      if (p.stage === 'no') { a.className += ' off'; a.setAttribute('aria-disabled', 'true'); }
      else {
        var text = message(p, d); a.href = 'https://wa.me/' + p.phone.replace(/\D/g, '') + (text ? '?text=' + encodeURIComponent(text) : ''); a.target = '_blank'; a.rel = 'noopener noreferrer';
        if (p.next) a.addEventListener('click', function () { post('/api/admin/lead-stage', { id: p.id, sent: true }).then(load); });
      }
      r.appendChild(a);
      var del = el('button', 'btn btn-sm del', 'احذف'); del.type = 'button'; del.setAttribute('aria-label', 'احذف ' + p.name);
      del.addEventListener('click', function () { // ضغطتان، حتى لا يُحذف أحد بالخطأ
        if (!del.dataset.sure) { del.dataset.sure = '1'; del.textContent = 'متأكد؟ لا رجوع'; setTimeout(function () { delete del.dataset.sure; del.textContent = 'احذف'; }, 4000); return; }
        post('/api/admin/lead-delete', { id: p.id }).then(load);
      });
      r.appendChild(del); L.appendChild(r);
    });
    $('codes').hidden = !d.codes;
    var mine = $('mine'); try { mine.checked = localStorage.getItem('awwal-owner') === '1'; } catch (e) { mine.disabled = true; }
  }

  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault(); var err = $('login-err'); err.hidden = true;
    post('/api/admin/login', { password: $('pw').value }).then(function (r) {
      if (r.ok) { $('pw').value = ''; try { if (localStorage.getItem('awwal-owner') === null) localStorage.setItem('awwal-owner', '1'); } catch (x) { /* لا شيء */ } return load(); } // جهازك لا يُحسب من أول دخول
      err.textContent = r.status === 429 ? 'محاولات كثيرة. انتظر عشر دقائق ثم حاول.' : r.status === 503 ? 'لم تُوضع كلمة سر في ملف الإعدادات بعد.' : 'كلمة السر غير صحيحة.'; err.hidden = false;
    }).catch(function () { err.textContent = 'لا يوجد اتصال بالموقع.'; err.hidden = false; });
  });
  // رمز مشترٍ: كم جهازاً يعمل عليه، وتفريغ الأجهزة، والإيقاف
  var cur = '';
  var code = function (what) {
    $('code-err').hidden = true;
    return post('/api/admin/code', { code: cur, do: what }).then(function (r) { return r.json().then(function (j) { return { s: r.status, j: j }; }); }).then(function (x) {
      if (x.s === 401) return showLogin();
      $('code-box').hidden = x.s !== 200;
      if (x.s !== 200) { $('code-err').textContent = 'لا يوجد رمز بهذا الشكل من صنع موقعك. الصقه كاملاً كما وصل المشتري، أو الصق مرجع الطلب الذي يبدأ بـ awl.'; $('code-err').hidden = false; return; }
      var c = x.j, n = c.devices; cur = c.code; $('code-out').textContent = c.code;
      $('code-say').textContent = (c.stopped ? 'موقوف. ' : 'يعمل. ') + (n === 0 ? 'لم يُستعمل على أي جهاز بعد.' : 'مستعمل على ' + (n === 1 ? 'جهاز واحد' : n === 2 ? 'جهازين' : n + ' أجهزة') + ' من ' + c.max + '.') + (c.test ? ' (طلب تجريبي)' : '');
      $('code-free').textContent = 'أفرغ أجهزته'; $('code-free').disabled = n === 0; delete $('code-stop').dataset.sure; $('code-stop').dataset.do = c.stopped ? 'resume' : 'stop'; $('code-stop').textContent = c.stopped ? 'أعد تشغيل الرمز' : 'أوقف الرمز';
      $('code-note').textContent = what === 'free' ? 'صار يستطيع إدخال الرمز على ' + c.max + ' أجهزة من جديد. نسخته القديمة تبقى على أجهزته السابقة.' : what === 'stop' ? 'توقف الرمز. تُمسح النسخة من أجهزته عند أول اتصال لها بالإنترنت.' : what === 'resume' ? 'عاد الرمز يعمل.' : '';
    }).catch(function () { $('code-err').textContent = 'لا يوجد اتصال بالموقع.'; $('code-err').hidden = false; });
  };
  $('code-form').addEventListener('submit', function (e) { e.preventDefault(); cur = $('code-in').value; code('look'); });
  $('code-free').addEventListener('click', function () { code('free'); });
  $('code-stop').addEventListener('click', function () { var b = this; if (b.dataset.do === 'stop' && !b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'متأكد؟ يُمسح الكتاب من أجهزته'; return; } code(b.dataset.do); });
  $('logout').addEventListener('click', function () { post('/api/admin/logout').then(function () { showLogin(); }); });
  document.querySelectorAll('[data-days]').forEach(function (b) { b.addEventListener('click', function () { days = Number(b.dataset.days); load(); }); });
  $('mine').addEventListener('change', function () { try { localStorage.setItem('awwal-owner', this.checked ? '1' : '0'); } catch (e) { /* لا شيء */ } });
  load();
})();
