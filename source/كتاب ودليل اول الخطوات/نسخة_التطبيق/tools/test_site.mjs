// Browser test of the REAL site (production build) against the real worker code and a LOCAL MOCK of Wayl.
// Never talks to the real Wayl. Needs Chrome + python (build_pages.py).
//   node build.mjs && node tools/test_site.mjs
// Origins: the site is static on :8891, the reader/payment worker on :8890 (a different origin, like the real deployment),
// so CORS, cookies-free polling and the _headers CSP are all exercised for real.
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { root, launch } from './lib_browser.mjs';

const projectRoot = path.resolve(root, '..', '..');
const buildPages = path.join(projectRoot, 'الموقع', 'مصدر_الصفحات', 'build_pages.py');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'awal-site-'));
const shots = process.env.SHOTS_DIR || '';
const secretsEnv = { ...process.env, AWAL_SECRETS_DIR: path.join(tmp, 'sec') };
fs.mkdirSync(secretsEnv.AWAL_SECRETS_DIR, { recursive: true });
execFileSync('node', [path.join(root, 'make_codes.mjs'), 'init'], { env: secretsEnv, encoding: 'utf8' });
const KEY = fs.readFileSync(path.join(secretsEnv.AWAL_SECRETS_DIR, 'signing.key'), 'utf8').trim();

const READER = 'http://localhost:8890', SITE = 'http://localhost:8891', READER_CLOSED = 'http://localhost:8892'; // 8892 only answers /api/config for the closed-shop case
const MOCK_PORT = 8811, MOCK = `http://localhost:${MOCK_PORT}`, API_KEY = 'test-key-123';

let pass = 0, failed = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { failed++; console.log('  FAIL ' + name + ' ' + extra); } };

// ---------- build the production site ----------
const siteDir = path.join(tmp, 'site');
execFileSync('python', ['-I', buildPages, '--prod', '--reader', READER, '--support', '+964 750 000 0000', '--out', siteDir], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });

// ---------- static server for the site, applying _headers like Netlify / Cloudflare Pages do ----------
const headerRules = []; // [{path, headers}]
{
  let cur = null;
  for (const line of fs.readFileSync(path.join(siteDir, '_headers'), 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (!/^\s/.test(line)) { cur = { path: line.trim(), headers: {} }; headerRules.push(cur); }
    else { const i = line.indexOf(':'); cur.headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim(); }
  }
}
const mimes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.txt': 'text/plain' };
const site = http.createServer((req, res) => {
  const u = new URL(req.url, SITE);
  let p = decodeURIComponent(u.pathname); if (p === '/') p = '/index.html';
  const f = path.join(siteDir, p);
  if (!f.startsWith(siteDir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  const h = { 'content-type': mimes[path.extname(f)] || 'application/octet-stream' };
  for (const r of headerRules) if (r.path === '/*' || r.path === p || (r.path.endsWith('/*') && p.startsWith(r.path.slice(0, -1)))) Object.assign(h, r.headers);
  res.writeHead(200, h); res.end(fs.readFileSync(f));
});
await new Promise((r) => site.listen(8891, r));

// ---------- mock of Wayl, with a payment page that redirects back like the real one ----------
const links = new Map();
let holdPayments = false, waylDown = false;
const mock = http.createServer(async (req, res) => {
  const u = new URL(req.url, MOCK);
  const send = (s, o) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const chunks = []; for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  let m;
  if ((m = /^\/pay\/([^/]+)$/.exec(u.pathname))) { // the visitor lands here from the buy page
    const l = links.get(m[1]); if (!l) { res.writeHead(404); return res.end('no link'); }
    if (holdPayments) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end('<h1>mock pay page (payment on hold)</h1>'); }
    l.status = 'Complete'; l.completedAt = new Date().toISOString();
    res.writeHead(302, { location: `${l.redirectionUrl}?referenceId=${encodeURIComponent(l.referenceId)}&orderid=991` }); return res.end();
  }
  if (u.pathname === '/__mock/set') { const l = links.get(u.searchParams.get('ref')); if (!l) return send(404, {}); l.status = u.searchParams.get('status'); return send(200, {}); }
  if (u.pathname === '/__mock/hold') { holdPayments = u.searchParams.get('on') === '1'; return send(200, { holdPayments }); }
  if (u.pathname === '/__mock/down') { waylDown = u.searchParams.get('on') === '1'; return send(200, { waylDown }); }
  if (u.pathname === '/__mock/refs') return send(200, [...links.keys()]);
  if (waylDown) return send(503, { message: 'down' });
  if (req.headers['x-wayl-authentication'] !== API_KEY) return send(401, { message: 'unauthorized' });
  if (u.pathname === '/api/v1/links' && req.method === 'POST') {
    const b = JSON.parse(raw);
    const l = { ...b, id: 'lnk_' + (links.size + 1), status: 'Created', total: String(b.total), createdAt: new Date().toISOString(), completedAt: null, url: `${MOCK}/pay/${b.referenceId}` };
    links.set(b.referenceId, l);
    return send(201, { data: { referenceId: l.referenceId, id: l.id, total: l.total, currency: 'IQD', status: 'Created', url: l.url, createdAt: l.createdAt }, message: 'ok' });
  }
  if ((m = /^\/api\/v1\/links\/([^/]+)$/.exec(u.pathname)) && req.method === 'GET') {
    const l = links.get(decodeURIComponent(m[1])); if (!l) return send(404, { message: 'nf' });
    return send(200, { data: { referenceId: l.referenceId, id: l.id, total: l.total, currency: 'IQD', status: l.status, completedAt: l.completedAt, createdAt: l.createdAt, url: l.url }, message: 'ok' });
  }
  return send(404, {});
});
await new Promise((r) => mock.listen(MOCK_PORT, r));

// ---------- two workers: one selling, one closed ----------
const procs = [];
async function worker(port, extra = {}) {
  const env = { ...process.env, TEST_KEY: KEY, KV_FILE: path.join(tmp, `kv${port}.json`), WAYL_API: MOCK, WAYL_API_KEY: API_KEY, PRICE_IQD: '35000', SITE_ORIGIN: SITE, SALES_OPEN: 'true', ...extra };
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  const p = spawn('node', [path.join(root, 'tools', 'dev_server.mjs'), String(port)], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((res) => p.stdout.on('data', (d) => String(d).includes('dev server') && res()));
  procs.push(p);
}
await worker(8890);
await worker(8892, { SALES_OPEN: undefined });

const browser = await launch();
// variant: 'open' (normal) | 'closed' (the page's /api/config call is answered by the REAL closed worker on :8892) | 'down' (config call fails)
const mkpage = async (opts = {}, variant = 'open') => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ar', ...opts });
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !(variant === 'down' && /Failed to load resource|ERR_/.test(m.text()))) problems.push('console: ' + m.text()); });
  if (variant === 'closed') await page.route(READER + '/api/config', async (route) => {
    const r = await fetch(READER_CLOSED + '/api/config', { headers: { origin: SITE } });
    await route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: await r.text() });
  });
  if (variant === 'down') await page.route(READER + '/api/config', (route) => route.abort());
  return { ctx, page, problems };
};
const mode = (page) => page.evaluate(() => document.documentElement.dataset.mode);
const visible = (page, sel) => page.locator(sel).first().isVisible();
const shot = async (page, name) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, name + '.png'), fullPage: true }); } };
const setStatus = (ref, status) => fetch(`${MOCK}/__mock/set?ref=${ref}&status=${status}`);

try {
  console.log('the build');
  const html = (n) => fs.readFileSync(path.join(siteDir, n), 'utf8');
  ok(!/class="proto"|demo-dlg|data-demo-pay/.test(['index', 'buy', 'thanks', 'faq'].map((n) => html(n + '.html')).join('')), 'production pages carry no review panel and no demo dialog');
  ok(html('buy.html').includes(`action="${READER}/api/checkout"`) && html('buy.html').includes('name="agree"'), 'buy form posts to the reader origin with the agree box');
  ok(/noindex/.test(html('thanks.html')) && /no-referrer/.test(html('thanks.html')), 'thanks page: noindex and no-referrer');
  ok(html('legal.html').includes('مسودة للمراجعة'), 'legal draft banner is still there (the author must replace it before opening the sale)');
  ok(fs.existsSync(path.join(siteDir, 'config.js')) && fs.existsSync(path.join(siteDir, '_headers')) && fs.existsSync(path.join(siteDir, 'robots.txt')), 'config.js, _headers and robots.txt written');

  console.log('closed shop: visitors see "coming soon", no buy button');
  {
    const { ctx, page, problems } = await mkpage({}, 'closed');
    await page.goto(SITE + '/buy.html'); await page.waitForTimeout(800);
    ok(await mode(page) === 'pre', 'closed server: page stays in pre-release mode');
    ok(!(await visible(page, '#buy-form')), 'closed: the pay form is not shown');
    ok(await visible(page, 'a[href="waitlist.html"].btn'), 'closed: waitlist button is shown');
    await shot(page, 'buy_closed');
    ok(problems.length === 0, 'closed: no console errors / CSP violations', problems.join(' | '));
    await ctx.close();
  }

  console.log('server unreachable: stays in the safe pre-release mode');
  {
    const { ctx, page } = await mkpage({}, 'down');
    await page.goto(SITE + '/buy.html'); await page.waitForTimeout(1200);
    ok(await mode(page) === 'pre' && !(await visible(page, '#buy-form')), 'config unreachable: no pay form, pre mode');
    await ctx.close();
  }

  console.log('open shop: the whole purchase');
  let boughtCode = '';
  {
    const { ctx, page, problems } = await mkpage();
    await page.goto(SITE + '/buy.html'); await page.waitForSelector('#buy-form', { state: 'visible' });
    ok(await mode(page) === 'sale', 'open server: sale mode');
    const priceTxt = await page.locator('[data-price-box]').first().innerText();
    ok(/35,000/.test(priceTxt), 'price comes from the server', priceTxt);
    ok(await visible(page, 'text=نسخة اختبار'), 'test bar is visible while the server runs in test mode');
    await shot(page, 'buy_open');
    const before = page.url();
    await page.click('#buy-form button[type=submit]'); // no consent ticked: the browser must stop it
    await page.waitForTimeout(400);
    ok(page.url() === before, 'submitting without the agree box does nothing');
    await page.check('#agree');
    await Promise.all([page.waitForURL(/thanks\.html\?referenceId=/, { timeout: 15000 }), page.click('#buy-form button[type=submit]')]);
    ok(/referenceId=awt_[0-9a-f]{32}_/.test(page.url()), 'redirected through the pay page and back with a test reference', page.url());
    await page.waitForSelector('.state.on[data-state=ok]', { timeout: 15000 });
    boughtCode = (await page.locator('#the-code').innerText()).trim();
    ok(/^AWL-[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/.test(boughtCode), 'thanks page shows a code', boughtCode);
    ok(await visible(page, '#test-banner'), 'the order is labelled as a test');
    await shot(page, 'thanks_ok');
    ok(problems.length === 0, 'purchase: no console errors / CSP violations', problems.join(' | '));
    // reopen the thanks page later without the query string: the reference was kept on this device
    await page.goto(SITE + '/thanks.html'); await page.waitForSelector('.state.on[data-state=ok]', { timeout: 15000 });
    ok((await page.locator('#the-code').innerText()).trim() === boughtCode, 'reopening thanks.html later shows the same code');
    await ctx.close();
    // the code is real for the worker: activates on 3 devices, the 4th is refused
    const act = (n) => fetch(READER + '/api/activate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: boughtCode, deviceId: 'device-' + n + '-aaaaaaaaaaaaaaaa' }) });
    const codes = [];
    for (let i = 1; i <= 4; i++) codes.push((await act(i)).status);
    ok(codes.slice(0, 3).every((s) => s === 200) && codes[3] !== 200, 'the code activates 3 devices and refuses the 4th', JSON.stringify(codes));
  }

  console.log('payment still pending, then confirmed while the visitor waits');
  {
    await fetch(`${MOCK}/__mock/hold?on=1`);
    const { ctx, page } = await mkpage();
    await page.goto(SITE + '/buy.html'); await page.waitForSelector('#buy-form', { state: 'visible' });
    await page.check('#agree'); await page.click('#buy-form button[type=submit]');
    await page.waitForURL(/localhost:8811\/pay\//); // parked on the mock pay page, payment on hold
    const ref = page.url().split('/pay/')[1];
    await page.goto(`${SITE}/thanks.html?referenceId=${ref}&orderid=991`);
    await page.waitForSelector('.state.on[data-state=pending]', { timeout: 10000 });
    ok(true, 'unpaid order shows the waiting state');
    await shot(page, 'thanks_pending');
    await setStatus(ref, 'Complete');
    await page.waitForSelector('.state.on[data-state=ok]', { timeout: 15000 });
    ok(/^AWL-/.test((await page.locator('#the-code').innerText()).trim()), 'the page switched to the code by itself once Wayl confirmed');
    // a rejected payment
    await fetch(`${MOCK}/__mock/hold?on=1`);
    await page.goto(SITE + '/buy.html'); await page.waitForSelector('#buy-form', { state: 'visible' });
    await page.check('#agree'); await page.click('#buy-form button[type=submit]'); await page.waitForURL(/localhost:8811\/pay\//);
    const ref2 = page.url().split('/pay/')[1];
    await setStatus(ref2, 'Rejected');
    await page.goto(`${SITE}/thanks.html?referenceId=${ref2}`);
    await page.waitForSelector('.state.on[data-state=failed]', { timeout: 10000 });
    ok(!(await page.locator('#the-code').isVisible()), 'rejected payment: failed state and no code shown');
    await shot(page, 'thanks_failed');
    await fetch(`${MOCK}/__mock/hold?on=0`);
    await ctx.close();
  }

  console.log('bad or foreign references never show a code');
  {
    const { ctx, page } = await mkpage();
    await page.goto(SITE + '/thanks.html?referenceId=awt_' + '0'.repeat(32) + '_AAAAAAAA'); await page.waitForSelector('.state.on[data-state=unknown]', { timeout: 10000 });
    ok(true, 'forged reference: "unknown" state');
    const ctx2 = await mkpage();
    await ctx2.page.goto(SITE + '/thanks.html'); await ctx2.page.waitForSelector('.state.on[data-state=unknown]', { timeout: 10000 });
    ok(true, 'no reference at all: "unknown" state');
    await ctx2.ctx.close(); await ctx.close();
  }

  console.log('Wayl down when the visitor presses pay');
  {
    await fetch(`${MOCK}/__mock/down?on=1`);
    const { ctx, page } = await mkpage();
    await page.goto(SITE + '/buy.html'); await page.waitForSelector('#buy-form', { state: 'visible' });
    await page.check('#agree'); await page.click('#buy-form button[type=submit]');
    await page.waitForURL(/buy\.html\?err=unavailable/, { timeout: 15000 });
    await page.waitForSelector('#buy-err:not([hidden])');
    ok(/لم يُخصم/.test(await page.locator('#buy-err').innerText()), 'the buy page explains nothing was charged');
    await shot(page, 'buy_error');
    await fetch(`${MOCK}/__mock/down?on=0`);
    await ctx.close();
  }

  console.log('mobile layout');
  {
    const { ctx, page, problems } = await mkpage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    for (const n of ['index', 'book', 'aspects', 'author', 'buy', 'faq', 'recover', 'legal', 'waitlist']) {
      await page.goto(`${SITE}/${n}.html`); await page.waitForTimeout(500);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      ok(over <= 1, `mobile ${n}: no sideways scroll`, 'overflow ' + over);
    }
    await page.goto(SITE + '/buy.html'); await page.waitForTimeout(800); await shot(page, 'buy_mobile');
    ok(problems.length === 0, 'mobile: no console errors', problems.join(' | '));
    await ctx.close();
  }

  console.log('support link');
  {
    const { ctx, page } = await mkpage();
    await page.goto(SITE + '/recover.html');
    const href = await page.locator('main a[href^="https://wa.me/"]').first().getAttribute('href');
    ok(href === 'https://wa.me/9647500000000', 'recover page: WhatsApp link built from --support', href);
    await ctx.close();
  }
} finally {
  await browser.close();
  for (const p of procs) p.kill();
  site.close(); mock.close();
  console.log(`\n${pass} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
