// Local test server: runs dist/_worker.js exactly as Cloudflare would call it, with an in-memory KV.
//   node dev_server.mjs [port]            (key from env TEST_KEY)
// Extra routes under /__dev/ exist only here (never in the real worker) so tests can read and edit the KV.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const port = parseInt(process.argv[2] || '8787', 10);
const mod = await import(pathToFileURL(path.join(dist, '_worker.js')).href + '?t=' + Date.now());
const worker = mod.default;

// KV in memory; with env KV_FILE it survives a restart (so tests can "stop the server" and start it again)
const kvFile = process.env.KV_FILE;
const store = new Map(kvFile && fs.existsSync(kvFile) ? Object.entries(JSON.parse(fs.readFileSync(kvFile, 'utf8'))) : []);
const save = () => { if (kvFile) fs.writeFileSync(kvFile, JSON.stringify(Object.fromEntries(store))); };
const CODES = {
  async get(key, type) { const v = store.get(key); if (v === undefined) return null; return type === 'json' ? JSON.parse(v) : v; },
  async put(key, value) { store.set(key, String(value)); save(); },
  async delete(key) { store.delete(key); save(); },
};
const env = {
  SIGNING_KEY: process.env.TEST_KEY || (process.argv[3] ? fs.readFileSync(process.argv[3], 'utf8').trim() : ''),
  CODES,
  MAX_DEVICES: process.env.MAX_DEVICES,
  // payments: tests pass these through; WAYL_API must point at the local mock, never at the real Wayl
  WAYL_API_KEY: process.env.WAYL_API_KEY, WAYL_API: process.env.WAYL_API, WAYL_ENV: process.env.WAYL_ENV,
  PRICE_IQD: process.env.PRICE_IQD, SALES_OPEN: process.env.SALES_OPEN, SITE_ORIGIN: process.env.SITE_ORIGIN,
  OLD_PRICES: process.env.OLD_PRICES, TURNSTILE_SECRET: process.env.TURNSTILE_SECRET, TURNSTILE_URL: process.env.TURNSTILE_URL,
  ASSETS: {
    async fetch(request) {
      const url = new URL(request.url);
      let rel = decodeURIComponent(url.pathname);
      if (rel === '/') rel = '/index.html';
      const file = path.join(dist, rel);
      if (!file.startsWith(dist) || rel === '/_worker.js' || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        // Pages serves the home page for unknown paths when there is no 404.html
        return new Response(fs.readFileSync(path.join(dist, 'index.html')), { headers: { 'content-type': 'text/html; charset=utf-8' } });
      }
      const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
        '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
      return new Response(fs.readFileSync(file), { headers: { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' } });
    },
  },
};

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://localhost:${port}`);
    if (url.pathname === '/__dev/kv') { // dump, or edit: ?del=key  ?put=key&val=json
      if (url.searchParams.get('del')) store.delete(url.searchParams.get('del'));
      if (url.searchParams.get('put')) store.set(url.searchParams.get('put'), url.searchParams.get('val') || '1');
      save();
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(Object.fromEntries(store)));
    }
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) headers[k] = Array.isArray(v) ? v.join(', ') : v;
    const request = new Request(url, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body });
    const r = await worker.fetch(request, env);
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end(String(e && e.stack || e));
  }
}).listen(port, () => console.log(`dev server http://localhost:${port}  (key ${env.SIGNING_KEY ? 'set' : 'MISSING'})`));
