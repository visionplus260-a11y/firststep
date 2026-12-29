// الصفحة الرئيسية فقط: الكتاب الذي يدور، الشخصيتان اللتان تتحاوران، المشي إلى الطاولة، والإحصائيات. بلا مكتبات خارجية.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var seg = function (p, a, b) { return clamp((p - a) / (b - a), 0, 1); };
  var ease = function (t) { return t * t * (3 - 2 * t); };

  // ================= 1) الكتاب يميل مع المؤشر أو الإصبع =================
  var hero = document.querySelector('.hero'), stage = document.querySelector('.stage3d'), book = document.querySelector('.book3d');
  if (hero && stage && book) {
    var ry = -26, rx = 2, tRy = -26, tRx = 2, px = 0, tPx = 0, raf = 0;
    var paint = function () {
      ry += (tRy - ry) * .12; rx += (tRx - rx) * .12; px += (tPx - px) * .12;
      book.style.setProperty('--ry', ry.toFixed(2) + 'deg'); book.style.setProperty('--rx', rx.toFixed(2) + 'deg'); stage.style.setProperty('--px', px.toFixed(3));
      raf = Math.abs(tRy - ry) + Math.abs(tRx - rx) + Math.abs(tPx - px) > .02 ? requestAnimationFrame(paint) : 0;
    };
    var aim = function (y, x, p) { tRy = y; tRx = x; tPx = p; if (!raf) raf = requestAnimationFrame(paint); };
    if (!calm) {
      hero.addEventListener('pointermove', function (e) {
        if (e.pointerType === 'touch' && !drag) return;
        var b = hero.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height;
        if (drag) aim(clamp(drag.ry + (e.clientX - drag.x) * .32, -62, 62), 2, 0); else aim(-44 + x * 76, 6 - y * 9, x * 2 - 1);
      });
      hero.addEventListener('pointerleave', function (e) { if (!drag && e.pointerType !== 'touch') aim(-26, 2, 0); }); // بعد رفع الإصبع يبقى الكتاب حيث تركه الزائر
      var drag = null; // السحب بالإصبع فوق الكتاب نفسه يديره
      book.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, ry: tRy }; try { book.setPointerCapture(e.pointerId); } catch (_) { /* لا يهم */ } });
      ['pointerup', 'pointercancel'].forEach(function (n) { window.addEventListener(n, function () { drag = null; }); });
    }

    // ================= 2) آدم وليان: اضغط على أحدهما فيسأل، والآخر يستمع =================
    // الأسئلة منقولة حرفياً من الكتاب والدليل المجاني. ليان تخاطب آدم، وأسئلة آدم بلا صيغة مخاطب.
    var LINES = {
      layan: ['إذا مررنا بضغط مالي بعد الزواج، فكيف تتوقع أن نتعامل معه معًا؟', 'متى حدث معك شيء مشابه؟', 'ما التصرف الذي تتمنى أن يصدر مني لحظة الإساءة نفسها؟'],
      adam: ['ما الذي يعنيه الاعتذار المقبول بالنسبة لكل منا؟', 'كيف نعيد فتح الموضوع بعد الهدوء؟ ومن يبادر؟', 'ما السلوك الذي نعده «ممنوعاً أثناء الخلاف» حتى لو كنا غاضبين؟']
    };
    var at = { adam: 0, layan: 0 }, spoken = false;
    var say = function (who) {
      ['adam', 'layan'].forEach(function (w) {
        var f = $('fig-' + w), b = $('say-' + w), on = w === who;
        f.classList.toggle('speaking', on); f.setAttribute('aria-pressed', String(on)); b.classList.toggle('on', on);
        if (on) { b.textContent = LINES[w][at[w]++ % LINES[w].length]; f.classList.remove('hop'); void f.offsetWidth; f.classList.add('hop'); }
      });
    };
    ['adam', 'layan'].forEach(function (w) { $('fig-' + w).addEventListener('click', function () { spoken = true; say(w); }); });
    setTimeout(function () { if (!spoken) say('layan'); }, calm ? 0 : 1300); // بداية واحدة تدلّ الزائر على اللمس
  }

  // ================= 3) المشي إلى الطاولة =================
  var walk = document.querySelector('.walk');
  if (walk) {
    if (calm) walk.classList.add('still');
    else {
      var st = walk.querySelector('.walk-stage'), world = walk.querySelector('.world'), adam = walk.querySelector('.walker.adam'), layan = walk.querySelector('.walker.layan');
      var tb = walk.querySelector('.table-sit'), te = walk.querySelector('.table-empty'), cover = walk.querySelector('.big-cover'), ground = walk.querySelector('.ground');
      var caps = walk.querySelectorAll('.walk-cap'), dots = walk.querySelectorAll('.walk-dots i');
      // رسم الغلاف (الكراسي والطاولة) على غلاف 512×800: من 168 إلى 346 عرضاً، وأسفله عند 304
      var D = { x0: 168, x1: 346, y1: 304, w: 512, h: 800 };
      var LOOP = [0, 1, 2, 3], G = {}, tick = 0;
      var measure = function () {
        var W = st.clientWidth, H = st.clientHeight, fh = Math.min(H * .56, W * .74), tw = fh * 1.13, th = tw * 650 / 872, small = W < 600, floor = H * (small ? .8 : .91);
        G = { W: W, H: H, fh: fh, aw: fh * (1644 / 6) / 586, lw: fh * (1668 / 6) / 583, tw: tw, th: th, tx: (W - tw) / 2, floor: floor, s0: small ? .6 : 1 }; // على الجوال تبدأ الكاميرا بعيدة ثم تقترب، فيُرى المشي كاملاً
        ground.style.top = floor + 'px'; ground.style.bottom = 'auto';
        [[adam, G.aw], [layan, G.lw]].forEach(function (a) { a[0].style.width = a[1] + 'px'; a[0].style.height = fh + 'px'; });
        [tb, te].forEach(function (t) { t.style.width = tw + 'px'; t.style.height = th + 'px'; t.style.left = G.tx + 'px'; t.style.top = (floor - th) + 'px'; });
        var k = tw / (D.x1 - D.x0); G.k = k; G.cx = G.tx - D.x0 * k; G.cy = floor - D.y1 * k;
        cover.style.width = D.w * k + 'px'; cover.style.height = D.h * k + 'px'; cover.style.left = G.cx + 'px'; cover.style.top = G.cy + 'px';
        var ch = Math.min(H * .66, W * .8 * D.h / D.w); G.s1 = ch / (D.h * k); // حجم الغلاف في النهاية
        G.capB = H * .955 - ch; // أعلى الغلاف في النهاية
        draw();
      };
      var step = function (el, x, dist, stopAt, moving) { // إطارات توقّف حركة: يتغير الإطار مع المسافة لا مع الوقت
        var f = moving ? LOOP[Math.floor(Math.abs(dist) / (G.fh * .115)) % 4] : stopAt;
        el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + (G.floor - G.fh).toFixed(1) + 'px)';
        el.style.backgroundPosition = (f * 20) + '% 0';
      };
      var draw = function () {
        tick = 0;
        var r = walk.getBoundingClientRect(), top = parseFloat(getComputedStyle(st).top) || 0, p = clamp((top - r.top) / (r.height - G.H), 0, 1);
        document.body.classList.toggle('in-walk', r.top < innerHeight * .4 && r.bottom > innerHeight * .9);
        var go = seg(p, 0, .46), sit = p >= .49, out = seg(p, .66, .94);
        // ليان من اليسار وآدم من اليمين، كما في رسم الغلاف
        var edge = G.W / 2 * (1 / G.s0 - 1), lx1 = G.tx + G.tw * .13 - G.lw / 2, lx0 = Math.max(-edge - G.lw * .3, lx1 - G.fh * 1.5), ax1 = G.tx + G.tw * .87 - G.aw / 2, ax0 = Math.min(G.W + edge - G.aw * .7, ax1 + G.fh * 1.5);
        step(layan, lx0 + (lx1 - lx0) * go, (lx1 - lx0) * go, 5, go < 1); step(adam, ax0 + (ax1 - ax0) * go, (ax1 - ax0) * go, 2, go < 1);
        layan.style.opacity = adam.style.opacity = sit ? 0 : 1;
        var paper = 1 - seg(p, .7, .79);
        te.style.opacity = sit ? 0 : 1; tb.style.opacity = sit ? paper : 0;
        cover.style.opacity = seg(p, .63, .73); ground.style.opacity = .75 * (1 - seg(p, .62, .72));
        // الكاميرا تبتعد: ما كان مشهداً يصير رسماً على الغلاف
        var z = G.s0 + (1 - G.s0) * ease(seg(p, .3, .5));
        var e = ease(out), s = Math.exp(Math.log(G.s1) * e), endX = (G.W - D.w * G.k * G.s1) / 2, endY = G.capB;
        // نحافظ على مركز الرسم في مكانه بينما يصغر، ثم ننزلق إلى الموضع الأخير
        var mx = G.W / 2, my = G.floor - G.th / 2;
        var tx = mx - mx * s + ((endX - G.cx * G.s1) - (mx - mx * G.s1)) * e, ty = my - my * s + ((endY - G.cy * G.s1) - (my - my * G.s1)) * e;
        if (e === 0) { s = z; tx = G.W / 2 * (1 - z); ty = G.floor * (1 - z); }
        world.style.transform = 'translate(' + tx.toFixed(2) + 'px,' + ty.toFixed(2) + 'px) scale(' + s.toFixed(5) + ')';
        var c = p < .47 ? 0 : p < .66 ? 1 : p > .84 ? 2 : -1;
        caps.forEach(function (n, i) { n.classList.toggle('on', i === c); });
        dots.forEach(function (n, i) { n.classList.toggle('on', i === (p < .47 ? 0 : p < .74 ? 1 : 2)); });
      };
      var ask = function () { if (!tick) tick = requestAnimationFrame(draw); };
      measure(); window.addEventListener('scroll', ask, { passive: true }); window.addEventListener('resize', measure);
      if ('ResizeObserver' in window) new ResizeObserver(measure).observe(st);
    }
  }

  // ================= 4) الإحصائيات =================
  var sd = $('stats-data');
  if (sd) {
    var S = JSON.parse(sd.textContent), NS = 'http://www.w3.org/2000/svg', BLUE = '#2A4FB0', GOLD = '#B8862B', RING = '#FBF6EA';
    var el = function (n, a, t) { var e = document.createElementNS(NS, n); for (var k in a) e.setAttribute(k, a[k]); if (t !== undefined) e.textContent = t; return e; };
    var n1 = function (v) { return v.toFixed(1); }, n0 = function (v) { return Number(v).toLocaleString('en-US'); };
    var cur = 0, sel = $('country'), dotsBox = $('dots'), lineBox = $('eu-line');
    var tipFor = function (box) { var t = document.createElement('div'); t.className = 'tip-box'; box.appendChild(t); return t; };
    var tipD = tipFor(dotsBox), tipL = tipFor(lineBox);
    var fill = function (tip, head, rows) { // نصوص فقط، لا HTML
      tip.textContent = ''; var h = document.createElement('div'); h.textContent = head; tip.appendChild(h);
      rows.forEach(function (r) { var d = document.createElement('div'), i = document.createElement('i'), b = document.createElement('b'); i.style.background = r[0]; b.textContent = r[1]; d.appendChild(i); d.appendChild(b); d.appendChild(document.createTextNode(' ' + r[2])); tip.appendChild(d); });
    };
    var place = function (tip, box, x, y) { var w = tip.offsetWidth, W = box.clientWidth; tip.style.left = clamp(x - w / 2, 0, W - w) + 'px'; tip.style.top = (y - tip.offsetHeight - 14) + 'px'; tip.style.opacity = 1; };

    // --- كل البلدان نقاطاً على مقياس واحد ---
    var swarm = function (key, X, r) {
      var put = [];
      S.countries.map(function (c, i) { return { i: i, x: X(c[key]) }; }).sort(function (a, b) { return a.x - b.x || a.i - b.i; }).forEach(function (o) {
        var y = 0, s = 0, hit = function (yy) { return put.some(function (q) { var dx = q.x - o.x, dy = q.y - yy; return dx * dx + dy * dy < 4 * r * r + 5 * r; }); };
        while (hit(y)) { s++; y = (s % 2 ? 1 : -1) * Math.ceil(s / 2) * 1.5; }
        o.y = y; put.push(o);
      });
      return put;
    };
    var pts = [];
    var drawDots = function () {
      var W = dotsBox.clientWidth; if (!W) return;
      var small = W < 520, r = small ? 3.6 : 5, L = 12, R = 16, max = 10, X = function (v) { return L + v / max * (W - L - R); }, old = dotsBox.querySelector('svg'); if (old) old.remove();
      var svg = el('svg', { role: 'img', 'aria-label': 'كل بلد نقطة: معدل الزواج ومعدل الطلاق لكل 1000 نسمة' }), y = 0; pts = [];
      [['m', 'الزواج', BLUE], ['d', 'الطلاق', GOLD]].forEach(function (s) {
        var P = swarm(s[0], X, r), up = Math.max.apply(null, P.map(function (o) { return Math.abs(o.y); })) + r, top = y + 34, mid = top + up + 26, c = S.countries[cur], me = P.filter(function (o) { return o.i === cur; })[0];
        svg.appendChild(el('text', { x: W - R, y: y + 16, 'text-anchor': 'end', 'class': 't-strong' }, s[1]));
        [0, 2, 4, 6, 8, 10].forEach(function (v) { svg.appendChild(el('line', { x1: X(v), x2: X(v), y1: top, y2: mid + up + 6, 'class': 'grid' })); });
        P.forEach(function (o) {
          if (o.i !== cur) svg.appendChild(el('circle', { cx: o.x, cy: mid + o.y, r: r, fill: s[2], opacity: .42 }));
          pts.push({ i: o.i, x: o.x, y: mid + o.y });
        });
        var ly = mid - up - 12, a = me.x < 60 ? 'start' : me.x > W - 90 ? 'end' : 'middle';
        svg.appendChild(el('line', { x1: me.x, x2: me.x, y1: ly + 5, y2: mid + me.y, stroke: '#0F1E4A', 'stroke-width': 1.5 }));
        svg.appendChild(el('circle', { cx: me.x, cy: mid + me.y, r: r + 4.5, fill: s[2], stroke: RING, 'stroke-width': 2 }));
        svg.appendChild(el('text', { x: me.x, y: ly - 2, 'text-anchor': a, 'class': 't-strong' }, c.name));
        y = mid + up + 12;
      });
      [0, 2, 4, 6, 8, 10].forEach(function (v) { svg.appendChild(el('text', { x: X(v), y: y + 14, 'text-anchor': 'middle' }, v)); });
      y += 24; svg.setAttribute('viewBox', '0 0 ' + W + ' ' + y); svg.setAttribute('height', y); dotsBox.insertBefore(svg, tipD);
    };
    var near = function (e) { var b = dotsBox.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, best = null, d = 26 * 26; pts.forEach(function (o) { var q = (o.x - x) * (o.x - x) + (o.y - y) * (o.y - y); if (q < d) { d = q; best = o; } }); return best; };
    dotsBox.addEventListener('pointermove', function (e) { var o = near(e); dotsBox.style.cursor = o ? 'pointer' : ''; if (!o) { tipD.style.opacity = 0; return; } var c = S.countries[o.i]; fill(tipD, c.name + '، ' + c.year, [[BLUE, n1(c.m), 'زواج'], [GOLD, n1(c.d), 'طلاق']]); place(tipD, dotsBox, o.x, o.y); });
    dotsBox.addEventListener('pointerleave', function () { tipD.style.opacity = 0; });
    dotsBox.addEventListener('click', function (e) { var o = near(e); if (o) choose(o.i); });

    // --- أوروبا عبر السنوات ---
    var hover = null;
    var drawLine = function () {
      var W = lineBox.clientWidth; if (!W) return;
      var H = W < 420 ? 270 : 330, L = 26, R = 78, T = 12, B = 26, E = S.eu, y0 = E[0].y, y1 = E[E.length - 1].y, X = function (v) { return L + (v - y0) / (y1 - y0) * (W - L - R); }, Y = function (v) { return T + (1 - v / 8) * (H - T - B); };
      var old = lineBox.querySelector('svg'); if (old) old.remove();
      var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, height: H, role: 'img', tabindex: 0, 'aria-label': 'الاتحاد الأوروبي: الزواج من ' + n1(E[0].m) + ' إلى ' + n1(E[E.length - 1].m) + '، والطلاق من ' + n1(E[0].d) + ' إلى ' + n1(E[E.length - 1].d) + ' لكل 1000 نسمة' });
      [0, 2, 4, 6, 8].forEach(function (v) { svg.appendChild(el('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), 'class': 'grid' })); svg.appendChild(el('text', { x: L - 8, y: Y(v) + 4, 'text-anchor': 'end' }, v)); });
      [1964, 1984, 2004, 2024].forEach(function (v) { svg.appendChild(el('text', { x: X(v), y: H - 6, 'text-anchor': 'middle' }, v)); });
      [['m', BLUE, 'زواج'], ['d', GOLD, 'طلاق']].forEach(function (s) {
        var d = ''; E.forEach(function (r, i) { d += (i && r.y - E[i - 1].y === 1 ? 'L' : 'M') + X(r.y).toFixed(1) + ' ' + Y(r[s[0]]).toFixed(1); }); // سنة بلا بيانات = فراغ في الخط
        svg.appendChild(el('path', { d: d, fill: 'none', stroke: s[1], 'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
        var z = E[E.length - 1]; svg.appendChild(el('circle', { cx: X(z.y), cy: Y(z[s[0]]), r: 5, fill: s[1], stroke: RING, 'stroke-width': 2 }));
        svg.appendChild(el('text', { x: W - R + 12, y: Y(z[s[0]]) + 5, 'class': 't-strong' }, n1(z[s[0]]) + ' ' + s[2]));
      });
      hover = el('g', { opacity: 0 }); hover.appendChild(el('line', { y1: T, y2: H - B, stroke: '#0F1E4A', 'stroke-width': 1 })); hover.appendChild(el('circle', { r: 5, fill: BLUE, stroke: RING, 'stroke-width': 2 })); hover.appendChild(el('circle', { r: 5, fill: GOLD, stroke: RING, 'stroke-width': 2 })); svg.appendChild(hover);
      lineBox.insertBefore(svg, tipL); lineBox.geo = { X: X, Y: Y };
      var k = E.length - 1; svg.addEventListener('keydown', function (e) { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); k = clamp(k + (e.key === 'ArrowRight' ? 1 : -1), 0, E.length - 1); showYear(k); } }); svg.addEventListener('blur', hideYear);
    };
    var showYear = function (i) { var r = S.eu[i], g = lineBox.geo, k = hover.childNodes, x = g.X(r.y); k[0].setAttribute('x1', x); k[0].setAttribute('x2', x); k[1].setAttribute('cx', x); k[1].setAttribute('cy', g.Y(r.m)); k[2].setAttribute('cx', x); k[2].setAttribute('cy', g.Y(r.d)); hover.setAttribute('opacity', 1); fill(tipL, String(r.y), [[BLUE, n1(r.m), 'زواج'], [GOLD, n1(r.d), 'طلاق']]); place(tipL, lineBox, x, g.Y(r.m)); };
    var hideYear = function () { if (hover) hover.setAttribute('opacity', 0); tipL.style.opacity = 0; };
    lineBox.addEventListener('pointermove', function (e) { var x = e.clientX - lineBox.getBoundingClientRect().left, best = 0, d = 1e9; S.eu.forEach(function (r, i) { var q = Math.abs(lineBox.geo.X(r.y) - x); if (q < d) { d = q; best = i; } }); showYear(best); });
    lineBox.addEventListener('pointerleave', hideYear);

    var chips = document.querySelectorAll('.chip');
    var choose = function (i) {
      cur = i; var c = S.countries[i]; sel.value = String(i);
      $('v-m').textContent = n1(c.m); $('v-d').textContent = n1(c.d);
      $('u-m').textContent = n0(c.mn) + ' عقد زواج سُجّل في ' + c.year; $('u-d').textContent = n0(c.dn) + ' حالة طلاق سُجّلت في ' + c.year;
      $('c-note').textContent = c.note || ''; $('c-note').hidden = !c.note;
      chips.forEach(function (b) { b.setAttribute('aria-pressed', String(Number(b.dataset.i) === i)); }); drawDots();
    };
    sel.addEventListener('change', function () { choose(Number(sel.value)); });
    chips.forEach(function (b) { b.addEventListener('click', function () { choose(Number(b.dataset.i)); }); });
    choose(0); drawLine();
    var lastW = 0; window.addEventListener('resize', function () { if (innerWidth !== lastW) { lastW = innerWidth; drawDots(); drawLine(); } });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { drawDots(); drawLine(); });
  }
})();
