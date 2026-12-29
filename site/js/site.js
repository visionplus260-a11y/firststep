// «أوّل الخطوات» — سلوك الصفحات. لا مكتبات خارجية.
// نسخة النموذج: لا يوجد window.AWWAL فتعمل لوحة المراجعة وحوار الشراء التجريبي.
// النسخة الحقيقية: الخادم يعطي config.js فيه window.AWWAL = {reader: '', gate}؛ فيأتي السعر وحالة البيع منه، ويعمل الدفع والتسجيل والعدّ.
(function () {
  var root = document.documentElement;
  var qs = new URLSearchParams(location.search);
  var A = window.AWWAL || null; // موجود في الموقع الحي فقط
  var $ = function (id) { return document.getElementById(id); };

  // ---------- وضع العرض: pre = البيع مغلق، sale = البيع مفتوح ----------
  function setMode(m) {
    root.dataset.mode = m;
    if (m === 'sale') document.querySelectorAll('[data-usd-fill]').forEach(function (el) { el.textContent = el.dataset.usdFill + root.dataset.launchUsd; }); // لا سعر في الصفحة قبل فتح البيع
    document.querySelectorAll('.proto [data-mode-btn]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.modeBtn === m)); });
  }
  if (A) {
    setMode('pre'); // الأمان أولاً: لا يظهر زر شراء حتى يؤكد الخادم أن البيع مفتوح
    var cfgReq = fetch(A.reader + '/api/config', { cache: 'no-store' }).then(function (r) { return r.json(); }).catch(function () { return null; });
    cfgReq.then(function (c) {
      if (!c) return;
      setMode(c.open ? 'sale' : 'pre');
      if (c.price) { // المبلغ الذي يُخصم فعلاً في «ويل» (بالدينار)، يظهر بجانب سعر الدولار
        var txt = Number(c.price).toLocaleString('en-US') + ' د.ع' + (c.test ? ' (رقم تجريبي)' : '');
        document.querySelectorAll('[data-price-box]').forEach(function (el) { el.textContent = txt; });
        document.querySelectorAll('[data-iqd]').forEach(function (el) { el.hidden = !c.open; });
      }
      if (c.test && c.open) { // بيئة اختبار الدفع: شريط ظاهر حتى لا يخلط أحد بينها وبين البيع الحقيقي. قبل فتح البيع لا دفع، فلا شريط
        var bar = document.createElement('div'); bar.className = 'warn test-bar'; bar.textContent = 'نسخة اختبار: لا تدفع مالاً حقيقياً.'; document.body.prepend(bar);
      }
    });
  } else {
    var mode = qs.get('mode') || localStorage.getItem('awwal-mode') || 'pre';
    setMode(mode); localStorage.setItem('awwal-mode', mode);
    document.querySelectorAll('.proto [data-mode-btn]').forEach(function (b) { b.addEventListener('click', function () { setMode(b.dataset.modeBtn); localStorage.setItem('awwal-mode', b.dataset.modeBtn); }); });
  }

  // ---------- القائمة في الجوال ----------
  var menu = document.querySelector('.menu');
  if (menu) menu.addEventListener('click', function () {
    var open = document.body.classList.toggle('nav-open'); menu.setAttribute('aria-expanded', String(open));
  });

  document.querySelectorAll('.nav a').forEach(function (a) { a.addEventListener('click', function () { document.body.classList.remove('nav-open'); if (menu) menu.setAttribute('aria-expanded', 'false'); }); }); // رابط داخل الصفحة نفسها يغلق القائمة

  // ---------- شريط الشراء السفلي بعد تجاوز البطل ----------
  var hero = document.querySelector('.hero');
  if (hero && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (e) { document.body.classList.toggle('past-hero', !e[0].isIntersecting); }).observe(hero);
  } else { document.body.classList.add('past-hero'); }

  // ---------- الجوانب الثمانية ----------
  var dataEl = $('aspects-data');
  if (dataEl) {
    var ASP = JSON.parse(dataEl.textContent), tabs = [].slice.call(document.querySelectorAll('.disc'));
    var pick = function (i, focus) {
      var a = ASP[i];
      tabs.forEach(function (t, k) { t.setAttribute('aria-selected', String(k === i)); t.tabIndex = k === i ? 0 : -1; });
      if (focus) tabs[i].focus();
      $('p-title').textContent = a.title; $('p-sub').textContent = a.sub || ''; $('p-link').href = 'aspects.html#a' + a.n;
      var ul = $('p-list'); ul.textContent = ''; a.topics.forEach(function (t) { var li = document.createElement('li'); li.textContent = t.t; ul.appendChild(li); });
      $('aspect-panel').setAttribute('aria-labelledby', tabs[i].id);
    };
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { pick(i); });
      t.addEventListener('keydown', function (e) { var d = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0; if (d) { e.preventDefault(); pick((i + d + tabs.length) % tabs.length, true); } }); // الصفحة من اليمين إلى اليسار
    });
    pick(0);
  }
  // ---------- الشراء ----------
  var dlg = $('demo-dlg');
  document.querySelectorAll('[data-demo-pay]').forEach(function (b) { // النموذج فقط: نشرح ما سيحدث
    b.addEventListener('click', function () {
      var box = $('agree');
      if (box && !box.checked) { box.focus(); box.closest('.check').style.outline = '1px solid var(--gold)'; return; }
      if (dlg && dlg.showModal) dlg.showModal();
    });
  });
  document.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', function () { dlg.close(); }); });

  var buyErr = $('buy-err'); // الخادم يعيد الزائر إلى buy.html?err=... حين لا يستطيع إنشاء رابط الدفع
  if (buyErr && qs.get('err')) {
    var MSG = {
      consent: 'يلزم الموافقة على الشروط وسياسة الاسترجاع قبل الدفع.',
      closed: 'البيع غير مفتوح الآن.',
      unavailable: 'تعذّر تجهيز صفحة الدفع الآن. لم يُخصم منك شيء. حاول بعد قليل.',
      captcha: 'لم يكتمل التحقق من أنك إنسان. حاول مرة أخرى.',
      bad: 'حدث خطأ في الطلب. حاول مرة أخرى.'
    };
    buyErr.textContent = MSG[qs.get('err')] || MSG.bad; buyErr.hidden = false;
  }

  // ---------- الشكر ----------
  var states = document.querySelectorAll('.state');
  var show = function (s) { states.forEach(function (el) { el.classList.toggle('on', el.dataset.state === s); }); };
  var cp = $('copy-code');
  if (cp) cp.addEventListener('click', function () {
    var t = $('the-code').textContent.trim();
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { cp.textContent = 'تم النسخ'; }, function () { cp.textContent = 'انسخ الرمز يدوياً'; });
    setTimeout(function () { cp.textContent = 'انسخ الرمز'; }, 2200);
  });

  if (states.length && A) {
    // وكيل الحياة الحقيقية: «ويل» يعيد المشتري إلى هنا ومعه referenceId
    var ref = qs.get('referenceId') || '';
    try { if (ref) localStorage.setItem('awwal-ref', ref); else ref = localStorage.getItem('awwal-ref') || ''; } catch (e) { /* التخزين محجوب: نكتفي بالعنوان */ }
    var started = Date.now(), late = $('pending-late');
    var poll = function () {
      fetch(A.reader + '/api/order?ref=' + encodeURIComponent(ref), { cache: 'no-store' })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d.test) $('test-banner').hidden = false;
          if (d.state === 'ok' && d.code) { $('the-code').textContent = d.code; show('ok'); return; }
          if (d.state === 'pending') {
            show('pending');
            if (late && Date.now() - started > 150000) late.hidden = false;
            if (Date.now() - started < 15 * 60000) setTimeout(poll, 3000);
            return;
          }
          show(d.state === 'failed' || d.state === 'expired' || d.state === 'refunded' ? d.state : 'unknown');
        })
        .catch(function () { show('pending'); setTimeout(poll, 5000); }); // انقطاع الشبكة ليس فشل دفع
    };
    if (!ref) show('unknown'); else { show('pending'); poll(); }
  } else if (states.length) { // النموذج: نعرض الحالة المطلوبة
    var st = qs.get('state') || 'ok';
    show(st);
    document.querySelectorAll('.proto a[data-st]').forEach(function (a) { if (a.dataset.st === st) a.setAttribute('aria-current', 'true'); });
  }

  // ---------- من أي منصة جاء الزائر ----------
  // نحفظ المصدر في هذه الزيارة فقط (يُمحى مع إغلاق الصفحة)، فيبقى معروفاً وإن تنقّل بين الصفحات قبل أن يحمّل.
  var mem = {}, box = null; try { sessionStorage.setItem('awwal-t', '1'); box = sessionStorage; } catch (e) { /* متصفح يمنع الحفظ */ }
  var keep = function (k, v) { if (v === undefined) return box ? box.getItem('awwal-' + k) : (mem[k] || null); if (box) box.setItem('awwal-' + k, v); else mem[k] = v; };
  var owner = false; try { owner = localStorage.getItem('awwal-owner') === '1'; } catch (e) { /* لا شيء */ } // جهاز صاحب الموقع لا يُحسب (من صفحة التقرير)
  var trip = null; try { trip = JSON.parse(keep('trip')); } catch (e) { trip = null; }
  var q = (qs.get('source') || qs.get('from') || qs.get('utm_source') || '').slice(0, 40);
  if (!trip || (q && q !== trip.q)) { // رابط منصة جديد = زيارة جديدة
    var ref = ''; try { var h = new URL(document.referrer).host; if (h !== location.host) ref = h; } catch (e) { ref = ''; }
    trip = { q: q, ref: ref, v: Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-4) };
    keep('trip', JSON.stringify(trip)); keep('sent-visit', ''); keep('sent-guide', '');
  }
  var beacon = function (o) {
    if (!A || owner) return;
    o.q = trip.q; o.ref = trip.ref; o.v = trip.v; var body = JSON.stringify(o);
    if (!(navigator.sendBeacon && navigator.sendBeacon('/api/hit', new Blob([body], { type: 'application/json' })))) fetch('/api/hit', { method: 'POST', body: body, keepalive: true }).catch(function () { /* العدّ لا يعطّل الصفحة */ });
  };
  var count = function (k) { if (keep('sent-' + k)) return; keep('sent-' + k, '1'); beacon({ k: k }); };
  var gf = $('guide-form');
  var countNow = function () { count('visit'); if (gf) count('guide'); };
  var whenSeen = function () { if (document.visibilityState === 'visible') setTimeout(function () { if (document.visibilityState === 'visible') countNow(); }, 700); }; // صفحة فُتحت في الخلفية ولم يرها أحد لا تُحسب
  whenSeen(); document.addEventListener('visibilitychange', whenSeen);

  // ---------- التسجيل للدليل المجاني ----------
  var WHY = {
    name: ['name', 'اكتب اسمك، حرفين على الأقل.'],
    phone: ['phone', 'رقم واتساب غير مكتمل. اكتبه مثل 07701234567، أو برمز بلدك مثل +966501234567.'],
    email: ['email', 'الإيميل غير صحيح. اكتبه مثل name@gmail.com، أو اتركه فارغاً.'],
    consent: ['consent', 'نحتاج موافقتك على المراسلة لنكمل التسجيل.'],
    busy: ['', 'محاولات كثيرة من هذا الاتصال. حاول بعد عشر دقائق.'],
    net: ['', 'لم يصل تسجيلك. تأكد من الإنترنت وحاول مرة أخرى.']
  };
  document.querySelectorAll('form[data-lead]').forEach(function (f) {
    var err = f.querySelector('.form-err'), btn = f.querySelector('button[type=submit]');
    var open = A && A.gate === false; // صاحب الموقع اختار التحميل المباشر بلا تسجيل
    if (open) { f.querySelector('.gated').hidden = true; f.querySelectorAll('.gated input').forEach(function (i) { i.required = false; i.disabled = true; }); }
    f.addEventListener('submit', function (e) {
      e.preventDefault(); err.hidden = true;
      f.querySelectorAll('[aria-invalid]').forEach(function (i) { i.removeAttribute('aria-invalid'); });
      if (!A) return finish('demo'); // النموذج فقط
      var d = { form: 'guide', q: trip.q, ref: trip.ref, owner: owner }; new FormData(f).forEach(function (v, k) { d[k] = v; });
      btn.disabled = true;
      fetch('/api/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) })
        .then(function (r) { return r.json().catch(function () { return {}; }); })
        .then(function (j) {
          btn.disabled = false; if (j.ok) return finish(j.t);
          var w = WHY[j.error] || WHY.net; err.textContent = w[1]; err.hidden = false;
          var i = w[0] && f.elements[w[0]]; if (i) { i.setAttribute('aria-invalid', 'true'); i.focus(); }
        })
        .catch(function () { btn.disabled = false; err.textContent = WHY.net[1]; err.hidden = false; });
    });
  });
  var finish = function (token) {
    try { localStorage.setItem('awwal-guide', token); } catch (e) { /* لا حفظ: يبقى الرابط في الصفحة المفتوحة */ }
    showGuide(token, true);
  };

  // ---------- الدليل بعد التسجيل: تنزيل، أو قراءة هنا، أو نسخ الرابط ----------
  var UA = navigator.userAgent || '', ios = /iPhone|iPad|iPod/.test(UA);
  var inApp = /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Snapchat|TikTok|musical_ly|Bytedance|Telegram/i.test(UA) || /; wv\)/.test(UA) || (ios && !/Safari\//.test(UA));
  var showGuide = function (token, focus) {
    var link = '/api/guide?t=' + encodeURIComponent(token), dl = $('guide-dl'), rd = $('guide-read'), view = $('guide-reader');
    gf.hidden = true; $('guide-ok').hidden = false;
    if (A) dl.href = link + (ios ? '&open=1' : ''); // آيفون يفتح الملف في الصفحة ثم يحفظه من زر المشاركة
    if (inApp) { $('guide-app').hidden = false; rd.className = 'btn btn-main'; dl.className = 'btn btn-line'; rd.parentNode.insertBefore(rd, dl); }
    rd.addEventListener('click', function () {
      var open = function () { view.hidden = false; view.scrollIntoView(); view.focus({ preventScroll: true }); };
      if (view.dataset.ready) return open();
      if (!A) return; // النموذج فقط: القراءة تعمل في المعاينة وعلى السيرفر
      rd.disabled = true;
      fetch('/api/guide-read?t=' + encodeURIComponent(token), { cache: 'no-store' })
        .then(function (r) { if (!r.ok) throw r.status; return r.text(); })
        .then(function (h) { rd.disabled = false; $('guide-text').innerHTML = h; view.dataset.ready = '1'; open(); })
        .catch(function (s) { rd.disabled = false; if (s === 403) { try { localStorage.removeItem('awwal-guide'); } catch (e) { /* لا شيء */ } location.reload(); return; } var w = $('guide-net'); w.hidden = false; }); // رابط لم يعد صالحاً: يسجّل من جديد
    });
    $('guide-copy').addEventListener('click', function () {
      var b = this, full = location.origin + link + '&open=1', say = function (x) { b.textContent = x; setTimeout(function () { b.textContent = 'انسخ رابطه'; }, 2600); };
      (navigator.clipboard ? navigator.clipboard.writeText(full) : Promise.reject()).then(function () { say('تم النسخ'); }, function () { window.prompt('انسخ الرابط:', full); });
    });
    if (focus) $('guide-ok').querySelector('h2').focus();
  };
  if (gf && A) { var old = null; try { old = localStorage.getItem('awwal-guide'); } catch (e) { old = null; } if (old && old !== 'demo') showGuide(old, false); } // سجّل من قبل على هذا الجهاز
})();
