// Service worker: keeps the entry page + the book on the device so it opens with no internet.
// build.mjs fills in the version and the list of files to keep (see the two constants below).
//
// Two caches:
//   awwal-static-<ver>  the entry page, fonts, icons (replaced on every new version)
//   awwal-data          the device token, the book (/read) and its version. Never deleted by a version change.
//
// Safety rule: the book is wiped from a device ONLY when the server answers 403 with "revoked" (the seller stopped the code).
// "device_removed" (the seller reset the device list) only stops updates: KV is eventually consistent, so that answer
// can be a stale read right after an install, and it must never delete a paying buyer's book.
// A network error, a 5xx, a 401 or a strange answer never wipes anything.

const VER = "52cecb3a1b";
const STATIC = 'awwal-static-' + VER;
const DATA = 'awwal-data';
const SHELL = ["/app/","/app/fonts.css","/app/manifest.webmanifest","/app/icons/apple-touch-icon.png","/app/icons/cover-small.jpg","/app/icons/favicon-32.png","/app/icons/icon-192.png","/app/icons/icon-512.png","/app/icons/icon-maskable-512.png","/app/fonts/noto-naskh-arabic-arabic-400-normal.woff2","/app/fonts/noto-naskh-arabic-arabic-600-normal.woff2","/app/fonts/noto-naskh-arabic-arabic-700-normal.woff2","/app/fonts/noto-naskh-arabic-latin-400-normal.woff2","/app/fonts/noto-naskh-arabic-latin-600-normal.woff2","/app/fonts/noto-naskh-arabic-latin-700-normal.woff2","/app/fonts/readex-pro-arabic-400-normal.woff2","/app/fonts/readex-pro-arabic-600-normal.woff2","/app/fonts/readex-pro-arabic-700-normal.woff2","/app/fonts/readex-pro-latin-400-normal.woff2","/app/fonts/readex-pro-latin-600-normal.woff2","/app/fonts/readex-pro-latin-700-normal.woff2"];

const jsonResponse = (obj) => new Response(JSON.stringify(obj), { headers: { 'content-type': 'application/json' } });
const home = () => new URL('/app/', self.location.origin).href;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(STATIC).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('awwal-static-') && name !== STATIC) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // the network decides
  if (url.pathname === '/app/read') {
    event.respondWith(serveReader(event));
    return;
  }
  event.respondWith(serveStatic(req));
});

async function serveReader(event) {
  const data = await caches.open(DATA);
  const hit = await data.match('/read');
  if (!hit) return Response.redirect(home(), 302); // never the book without a cached copy
  event.waitUntil(backgroundCheck());
  return hit;
}

async function serveStatic(req) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit; // the cache is named by version, so no background re-download (saves data and free Worker requests)
  const res = await fetch(req).catch(() => null);
  if (res && res.ok && res.type === 'basic') cache.put(req, res.clone());
  return res || new Response('أنت غير متصل بالإنترنت.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

async function notify(msg) {
  const all = await self.clients.matchAll({ includeUncontrolled: true });
  for (const c of all) c.postMessage(msg);
}

async function backgroundCheck() {
  try {
    const data = await caches.open(DATA);
    const t = await data.match('/__token');
    if (!t) return;
    const { token } = await t.json();
    const headers = { Authorization: 'Bearer ' + token };

    const r = await fetch('/api/check', { headers, cache: 'no-store' });
    if (r.status === 403) {
      let j = {};
      try { j = await r.json(); } catch (e) { /* keep {} */ }
      if (j.error === 'revoked') {
        await caches.delete(DATA);
        await notify({ type: 'revoked' });
      }
      return; // device_removed: keep the book, just no more updates
    }
    if (!r.ok) return; // 401, 5xx ...: keep everything as it is
    const j = await r.json();
    const metaRes = await data.match('/__meta');
    const meta = metaRes ? await metaRes.json() : {};
    if (!j.version || j.version === meta.version) return;

    const b = await fetch('/api/book', { headers, cache: 'no-store' });
    if (!b.ok) return;
    const html = await b.text();
    if (html.length < 10000 || !html.includes('data-book-id')) return; // not a real book: keep the old one
    await data.put('/read', new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
    await data.put('/__meta', jsonResponse({ version: j.version }));
    await notify({ type: 'updated' });
  } catch (e) { /* offline or any failure: nothing changes */ }
}

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'check') event.waitUntil(backgroundCheck());
});
