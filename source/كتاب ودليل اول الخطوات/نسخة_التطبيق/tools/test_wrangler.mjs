// The same checks against `wrangler pages dev dist` (the real Cloudflare runtime, workerd) with a real KV store.
//   node tools/test_wrangler.mjs <base-url> <signing.key file>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { root, launch } from './lib_browser.mjs';

const base = process.argv[2];
const key = fs.readFileSync(process.argv[3], 'utf8').trim();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'awal-w-'));
fs.writeFileSync(path.join(tmp, 'signing.key'), key + '\n');
const codes = execFileSync('node', [path.join(root, 'make_codes.mjs'), 'make', '2'], { env: { ...process.env, AWAL_SECRETS_DIR: tmp }, encoding: 'utf8' }).split('\n').filter((l) => l.startsWith('AWL-'));

let pass = 0, failed = 0;
const ok = (c, n, e = '') => { if (c) { pass++; console.log('  ok   ' + n); } else { failed++; console.log('  FAIL ' + n + ' ' + e); } };
const post = (code, id) => fetch(base + '/api/activate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, deviceId: id }) });
const get = (p, t) => fetch(base + p, { headers: t ? { Authorization: 'Bearer ' + t } : {}, redirect: 'manual' });
const dev = (n) => 'device-' + n + '-bbbbbbbbbbbbbbbb';

let r = await get('/'); ok(r.status === 200 && (await r.text()).includes('أوّل الخطوات'), 'home page');
r = await get('/sw.js'); ok(r.status === 200 && (r.headers.get('content-type') || '').includes('javascript'), 'sw.js served as JavaScript', r.headers.get('content-type'));
ok(/no-cache/.test(r.headers.get('cache-control') || ''), 'sw.js is sent with no-cache (from _headers)', r.headers.get('cache-control'));
r = await get('/manifest.webmanifest'); ok((r.headers.get('content-type') || '').includes('manifest+json'), 'manifest type', r.headers.get('content-type'));
r = await get('/read'); ok(r.status === 302, '/read does not return the book (redirect)', r.status);
r = await get('/_worker.js'); ok(r.status === 404, '/_worker.js is not downloadable', r.status);
r = await get('/_headers'); const th = await r.text(); ok(!th.includes('Service-Worker-Allowed') , '/_headers is not shown as a file', r.status);
r = await get('/api/book'); ok(r.status === 401, 'book needs a token');
r = await post(codes[0], dev(1)); ok(r.status === 200, 'activate device 1'); const tok = (await r.json()).token;
r = await post(codes[0], dev(2)); ok(r.status === 200, 'device 2');
r = await post(codes[0], dev(3)); ok(r.status === 200, 'device 3');
r = await post(codes[0], dev(4)); ok(r.status === 403 && (await r.json()).error === 'limit', 'device 4 refused (real KV)');
r = await get('/api/book', tok); const html = await r.text(); ok(r.status === 200 && html.includes('data-book-id') && html.length > 500000, 'book returned (' + Math.round(html.length / 1024) + ' KB, Arabic intact: ' + html.includes('الاختلاف') + ')');
ok(html.includes('الاختلاف'), 'Arabic text survived inside the worker');

const browser = await launch();
try {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(base + '/');
  await page.waitForSelector('#p-code:not([hidden])', { timeout: 10000 });
  await page.fill('#code', codes[1]); await page.click('#go');
  await page.waitForSelector('#p-ready:not([hidden]), #msg.bad', { timeout: 20000 });
  ok(await page.isVisible('#p-ready'), 'Chrome: install with a code on workerd');
  await page.click('#open-book'); await page.waitForURL('**/read', { timeout: 8000 });
  ok(await page.evaluate(() => !!document.documentElement.dataset.bookId), 'Chrome: the book opens from the device');
} finally { await browser.close(); }
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
