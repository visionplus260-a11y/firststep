// «أوّل الخطوات» — سلوك الصفحات. لا مكتبات خارجية.
// نسخة النموذج: لا يوجد window.AWWAL فتعمل لوحة المراجعة وحوار الشراء التجريبي.
// نسخة النشر: config.js يضع window.AWWAL = {reader, waitlist}؛ فيأتي السعر وحالة البيع من الخادم، ويعمل الدفع الحقيقي.
(function () {
  var root = document.documentElement;
  var qs = new URLSearchParams(location.search);
  var A = window.AWWAL || null; // موجود في الموقع الحي فقط
  var $ = function (id) { return document.getElementById(id); };

  // ---------- وضع العرض: pre = قبل الصدور، sale = البيع ----------
  function setMode(m) {
    root.dataset.mode = m;
    document.querySelectorAll('.proto [data-mode-btn]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.modeBtn === m)); });
  }
  if (A) {
    setMode('pre'); // الأمان أولاً: لا يظهر زر شراء حتى يؤكد الخادم أن البيع مفتوح
    var cfgReq = fetch(A.reader + '/api/config', { cache: 'no-store' }).then(function (r) { return r.json(); }).catch(function () { return null; });
    cfgReq.then(function (c) {
      if (!c) return;
      setMode(c.open ? 'sale' : 'pre');
      if (c.price) {
        var txt = Number(c.price).toLocaleString('en-US') + ' د.ع';
        document.querySelectorAll('[data-price]').forEach(function (el) { el.textContent = txt; });
        document.querySelectorAll('[data-price-box]').forEach(function (el) { el.textContent = txt; el.classList.remove('empty'); });
      }
      if (c.test) { // بيئة الاختبار: شريط ظاهر حتى لا يخلط أحد بينها وبين البيع الحقيقي
        var bar = document.createElement('div');
        bar.className = 'warn'; bar.style.cssText = 'position:fixed;top:76px;inset-inline-start:12px;z-index:60;padding:6px 14px;font-size:13px;border-radius:999px;margin:0;pointer-events:none';
        bar.textContent = 'نسخة اختبار: لا تدفع مالاً حقيقياً.';
        document.body.appendChild(bar);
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

  // ---------- شريط الشراء السفلي بعد تجاوز البطل ----------
  var hero = document.querySelector('.hero');
  if (hero && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (e) { document.body.classList.toggle('past-hero', !e[0].isIntersecting); }).observe(hero);
  } else { document.body.classList.add('past-hero'); }

  // ---------- النجمة التفاعلية ----------
  var dataEl = $('aspects-data');
  if (dataEl) {
    var ASP = JSON.parse(dataEl.textContent);
    var tips = document.querySelectorAll('.star .tip');
    var pT = $('p-title'), pS = $('p-sub'), pL = $('p-list'), pK = $('p-link'), mid = $('star-mid');
    var pick = function (i) {
      var a = ASP[i];
      tips.forEach(function (t, k) { t.setAttribute('aria-pressed', String(k === i)); });
      pT.textContent = a.title; pS.textContent = a.sub || '';
      pL.innerHTML = ''; a.topics.slice(0, 9).forEach(function (t) { var li = document.createElement('li'); li.textContent = t.k || t.t; pL.appendChild(li); });
      pK.href = 'aspects.html#a' + a.n;
      if (mid) mid.textContent = a.n;
    };
    tips.forEach(function (t, i) { t.addEventListener('click', function () { pick(i); }); });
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
    document.querySelectorAll('a[data-reader]').forEach(function (a) { a.href = A.reader; });
    if (!ref) show('unknown'); else { show('pending'); poll(); }
  } else if (states.length) { // النموذج: نعرض الحالة المطلوبة
    var st = qs.get('state') || 'ok';
    show(st);
    document.querySelectorAll('.proto a[data-st]').forEach(function (a) { if (a.dataset.st === st) a.setAttribute('aria-current', 'true'); });
  }

  // ---------- قائمة الانتظار ----------
  var wf = $('waitlist-form');
  if (wf) wf.addEventListener('submit', function (e) {
    e.preventDefault();
    var done = function () { wf.hidden = true; $('waitlist-ok').hidden = false; };
    if (!(A && A.waitlist)) return done(); // النموذج فقط
    fetch(A.waitlist, { method: 'POST', body: new FormData(wf) })
      .then(function (r) { if (!r.ok) throw new Error(); done(); })
      .catch(function () { $('waitlist-err').hidden = false; });
  });
})();
