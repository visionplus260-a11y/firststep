// منشورات صاحب الموقع في الرئيسية. القسم مخفي حتى يوجد منشور.
(function () {
  var box = document.getElementById('posts'), grid = document.getElementById('posts-grid');
  if (!box || !grid || !window.AWWAL) return;
  var MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  var el = function (tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  fetch('/api/posts').then(function (r) { return r.json(); }).then(function (j) {
    var list = (j && j.posts) || []; if (!list.length) return;
    list.forEach(function (p) {
      var c = el('article', 'post');
      if (p.img) { var im = el('img'); im.src = '/api/post-img?id=' + encodeURIComponent(p.id); im.alt = ''; im.loading = 'lazy'; c.appendChild(im); }
      var b = el('div', 'post-body'), d = new Date(p.at);
      var t = el('time', '', d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear()); t.dateTime = p.at; b.appendChild(t);
      b.appendChild(el('h3', '', p.title));
      if (p.body) b.appendChild(el('p', '', p.body));
      if (p.link) { var a = el('a', 'btn btn-main btn-sm', p.label || 'اعرف أكثر'); a.href = p.link; if (/^https?:/.test(p.link)) { a.target = '_blank'; a.rel = 'noopener'; } b.appendChild(a); }
      c.appendChild(b); grid.appendChild(c);
    });
    box.hidden = false;
  }).catch(function () { /* بلا منشورات */ });
})();
