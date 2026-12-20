// Browser test in real Chrome: install, offline, 3-device limit, stop code, update, in-app browsers.
//   node tools/test_browser.mjs
import { Server, setupSecrets, launch } from './lib_browser.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { root } from './lib_browser.mjs';

const s = setupSecrets();
const srv = new Server(8794, s.key, s.kvFile);
const base = srv.base();
let pass = 0, failed = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  ok   ' + name); } else { failed++; console.log('  FAIL ' + name + ' ' + extra); } };

const newDevice = async (browser, opts = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 }, ...opts });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  return { ctx, page };
};
const activate = async (page, code) => {
  await page.goto(base + '/');
  await page.waitForSelector('#p-code:not([hidden]), #p-ready:not([hidden]), #p-external:not([hidden]), #p-ios:not([hidden])', { timeout: 10000 });
  await page.fill('#code', code);
  await page.click('#go');
  await page.waitForSelector('#p-ready:not([hidden]), #msg.bad', { timeout: 20000 });
};
const openBook = async (page) => {
  await page.click('#open-book');
  await page.waitForURL('**/read', { timeout: 8000 });
  await page.waitForSelector('[data-book-id], html[data-book-id]', { state: 'attached', timeout: 8000 });
};

await srv.start();
const browser = await launch();
try {
  // ---------- device 1: install, then everything offline ----------
  console.log('device 1: first install');
  const d1 = await newDevice(browser);
  let page = d1.page;
  await page.goto(base + '/');
  await page.waitForSelector('#p-code:not([hidden])', { timeout: 10000 });
  ok(true, 'fresh browser shows the code box');
  await activate(page, s.codes[0]);
  ok(await page.isVisible('#p-ready'), 'after the code: "book is ready" panel');
  await openBook(page);
  ok((await page.title()).includes('أوّل الخطوات'), 'the book opens at /read');
  const fontsOk = await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter((f) => f.status === 'loaded').length; });
  ok(fontsOk >= 4, 'fonts load from the local copy (' + fontsOk + ' loaded)');
  const externals = await page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name).filter((n) => !n.startsWith(location.origin)));
  ok(externals.length === 0, 'the book makes no request outside its own site', JSON.stringify(externals));
  const imgs = await page.evaluate(() => [...document.images].map((i) => i.naturalWidth));
  ok(imgs.length > 0 && imgs.every((w) => w > 0), 'every image in the book is drawn (' + imgs.length + ')', JSON.stringify(imgs));
  const stillAlive = await page.evaluate(() => navigator.storage && navigator.storage.persisted ? 'api' : 'noapi');
  ok(stillAlive === 'api', 'storage.persist API is present');

  console.log('device 1: SERVER STOPPED (real offline)');
  await srv.stop();
  await page.goto(base + '/');
  await page.waitForSelector('#p-ready:not([hidden]), #p-code:not([hidden])', { timeout: 8000 }).catch(() => {});
  ok((await page.title()).includes('أوّل الخطوات') && (await page.isVisible('#p-ready') || await page.isVisible('#p-code')), 'home page opens with the server stopped', await page.title());
  ok(await page.isVisible('#p-ready'), 'and it knows the book is installed (no code asked again)');
  await openBook(page);
  const hasBook = await page.evaluate(() => !!document.documentElement.dataset.bookId);
  ok(hasBook, '/read opens the book from the device with the server stopped');
  await page.goto(base + '/read'); // direct reload on /read, offline
  ok(await page.evaluate(() => !!document.documentElement.dataset.bookId), 'reloading /read directly offline works');
  const imgs2 = await page.evaluate(() => [...document.images].map((i) => i.naturalWidth));
  ok(imgs2.length > 0 && imgs2.every((w) => w > 0), 'offline: every image still draws');
  const fonts2 = await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter((f) => f.status === 'loaded').length; });
  ok(fonts2 >= 4, 'offline: fonts still load (' + fonts2 + ')');

  console.log('device 1: the book features offline');
  // search
  await page.click('button[aria-label="ابحث في الكتاب"], .btn-ic:has-text("ابحث")').catch(() => {});
  const box = page.locator('input[aria-label="ابحث في الكتاب"], input[placeholder*="ابحث"]').first();
  await box.waitFor({ state: 'visible', timeout: 4000 }).catch(() => {});
  await box.fill('الاختلاف').catch(() => {});
  await page.waitForTimeout(700);
  const resultCount = await page.evaluate(() => document.querySelectorAll('.search-res li, .sr-item, .results li, [class*="result"] li, [class*="hit"]').length);
  ok(resultCount > 0, 'search finds results offline (' + resultCount + ')');
  await page.keyboard.press('Escape');
  // guide dialog
  await page.evaluate(() => document.querySelector('.guide-btn').scrollIntoView({ block: 'center' }));
  await page.locator('.guide-btn').first().click({ force: true });
  await page.waitForTimeout(500);
  const dlgOpen = await page.evaluate(() => !!document.querySelector('dialog.guide-dlg[open]'));
  ok(dlgOpen, 'the guide opens offline');
  const dlgText = await page.evaluate(() => (document.querySelector('dialog.guide-dlg[open]') || {}).textContent?.length || 0);
  ok(dlgText > 200, 'the guide has its content (' + dlgText + ' chars)');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  // theme
  const before = await page.evaluate(() => document.documentElement.getAttribute('data-theme') || document.documentElement.getAttribute('data-preset') + '|' + getComputedStyle(document.body).backgroundColor);
  await page.click('.btn-settings').catch(() => {});
  await page.waitForTimeout(300);
  const themeBtn = page.locator('[data-theme], [data-set-theme], button:has-text("داكن"), button:has-text("ليلي")').first();
  let themeChanged = false;
  if (await themeBtn.count()) { await themeBtn.click({ force: true }).catch(() => {}); await page.waitForTimeout(300); }
  const after = await page.evaluate(() => document.documentElement.getAttribute('data-theme') || document.documentElement.getAttribute('data-preset') + '|' + getComputedStyle(document.body).backgroundColor);
  themeChanged = before !== after;
  ok(themeChanged, 'theme toggle works offline', before + ' -> ' + after);
  // resume reading
  await page.keyboard.press('Escape');
  // the book remembers the section in view and offers «تابع من …» on the next visit
  await page.evaluate(() => { const a = [...document.querySelectorAll('nav a')][9]; document.getElementById(a.getAttribute('href').slice(1)).scrollIntoView(); });
  await page.waitForTimeout(1200);
  await page.goto(base + '/read');
  await page.waitForTimeout(1500);
  const toast = await page.evaluate(() => { const t = document.querySelector('.toast'); return t && !t.hidden ? t.textContent.trim().slice(0, 60) : ''; });
  ok(toast.includes('تابع من'), 'resume reading offers "continue from" after reopening offline', toast);
  ok(d1.page.errors.length === 0, 'no page errors', d1.page.errors.join(' | '));

  console.log('device 1: server comes back, nothing is lost');
  await srv.start();
  await page.goto(base + '/read');
  await page.waitForTimeout(1500);
  ok(await page.evaluate(() => !!document.documentElement.dataset.bookId), 'book still opens after the server returns (check passes)');

  // ---------- version update ----------
  console.log('update: a new book version');
  const distBook = path.join(root, 'dist', '_worker.js');
  const metaBefore = await page.evaluate(async () => (await (await (await caches.open('awwal-data')).match('/__meta')).json()).version);
  const original = fs.readFileSync(distBook, 'utf8');
  const bumped = original.replace(/const BOOK_VERSION = "[0-9a-f]+";/, 'const BOOK_VERSION = "updatetest01";').replace('</body>', '<!--v2--></body>');
  fs.writeFileSync(distBook, bumped);
  await srv.stop(); await srv.start();
  await page.goto(base + '/read');
  await page.waitForTimeout(2500);
  const metaAfter = await page.evaluate(async () => (await (await (await caches.open('awwal-data')).match('/__meta')).json()).version);
  ok(metaBefore !== metaAfter && metaAfter === 'updatetest01', 'the device downloads the new version in the background', metaBefore + ' -> ' + metaAfter);
  ok(await page.evaluate(async () => (await (await (await caches.open('awwal-data')).match('/read')).text()).includes('<!--v2-->')), 'the stored book is the new one');
  fs.writeFileSync(distBook, original);
  await srv.stop(); await srv.start();

  // ---------- devices 2 and 3 and the 4th ----------
  console.log('three devices, the fourth is refused');
  const d2 = await newDevice(browser); await activate(d2.page, s.codes[0]);
  ok(await d2.page.isVisible('#p-ready'), 'device 2 installs with the same code');
  const d3 = await newDevice(browser); await activate(d3.page, s.codes[0]);
  ok(await d3.page.isVisible('#p-ready'), 'device 3 installs with the same code');
  const d4 = await newDevice(browser); await activate(d4.page, s.codes[0]);
  const msg4 = await d4.page.textContent('#msg');
  ok(!(await d4.page.isVisible('#p-ready')) && /3 أجهزة|الحد الأقصى/.test(msg4), 'device 4 is refused with a clear Arabic message', msg4);
  const hasData4 = await d4.page.evaluate(async () => !!(await (await caches.open('awwal-data')).match('/read')));
  ok(!hasData4, 'device 4 stored nothing');
  const bad = await newDevice(browser); await activate(bad.page, 'AWL-AAAAA-AAAAA-AAAAA-AAAAA');
  ok(/غير صحيح/.test(await bad.page.textContent('#msg')), 'a wrong code shows "not correct"');
  const typo = await newDevice(browser);
  await activate(typo.page, s.codes[1].toLowerCase().replace(/-/g, ' '));
  ok(await typo.page.isVisible('#p-ready'), 'a code typed in lower case with spaces still works');

  // ---------- stop a code ----------
  console.log('stop a code while the buyer is online');
  const rand = s.codes[0].replace(/-/g, '').slice(3, 13);
  await fetch(base + '/__dev/kv?put=' + encodeURIComponent('r:' + rand) + '&val=1');
  await d2.page.goto(base + '/read');
  await d2.page.waitForTimeout(2500);
  const wiped = await d2.page.evaluate(async () => !(await (await caches.open('awwal-data')).match('/read')));
  ok(wiped, 'the stopped code wipes the book from the device');
  await d2.page.waitForURL(base + '/', { timeout: 8000 }).catch(() => {});
  ok(new URL(d2.page.url()).pathname === '/', 'and sends the reader to the home page');
  await d2.page.goto(base + '/read'); await d2.page.waitForTimeout(500);
  ok(new URL(d2.page.url()).pathname === '/', '/read no longer shows the book on that device');
  await fetch(base + '/__dev/kv?del=' + encodeURIComponent('r:' + rand));

  // ---------- device list reset / stale KV must not wipe ----------
  console.log('safety: a reset device list (or a stale KV read) does not delete the book');
  const r3 = s.codes[3].replace(/-/g, '').slice(3, 13);
  const d5 = await newDevice(browser); await activate(d5.page, s.codes[3]); await openBook(d5.page);
  await fetch(base + '/__dev/kv?del=' + encodeURIComponent('c:' + r3)); // the device list vanishes, as with a stale read
  await d5.page.goto(base + '/read'); await d5.page.waitForTimeout(2500);
  ok(await d5.page.evaluate(async () => !!(await (await caches.open('awwal-data')).match('/read'))), 'device_removed keeps the stored book');
  ok(await d5.page.evaluate(() => !!document.documentElement.dataset.bookId), 'and the book still opens');

  // ---------- safety: server errors never wipe ----------
  console.log('safety: a broken server does not delete books');
  const keep = await newDevice(browser); await activate(keep.page, s.codes[2]);
  await openBook(keep.page);
  await srv.stop();
  const broken = new Server(8794, 'a-different-key-than-the-real-one', s.kvFile); // a wrong signing key => every token is "bad" (401)
  await broken.start();
  await keep.page.goto(base + '/read');
  await keep.page.waitForTimeout(2500);
  const stillThere = await keep.page.evaluate(async () => !!(await (await caches.open('awwal-data')).match('/read')));
  ok(stillThere, 'a changed/lost signing key (401 everywhere) does NOT delete the book');
  await broken.stop();
  await srv.start();

  // ---------- in-app browsers and iOS ----------
  console.log('WhatsApp / Instagram / iPhone');
  const wa = await newDevice(browser, { userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-A546B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 WhatsApp/2.23' });
  await wa.page.goto(base + '/'); await wa.page.waitForSelector('#p-external:not([hidden])', { timeout: 6000 }).catch(() => {});
  ok(await wa.page.isVisible('#p-external') && !(await wa.page.isVisible('#code')), 'WhatsApp browser: no code box, "open in Chrome/Safari" instead');
  const ig = await newDevice(browser, { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0.0.0' });
  await ig.page.goto(base + '/'); await ig.page.waitForSelector('#p-external:not([hidden])', { timeout: 6000 }).catch(() => {});
  ok(await ig.page.isVisible('#p-external'), 'Instagram browser: told to open in Safari');
  const ios = await newDevice(browser, { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1', viewport: { width: 390, height: 800 } });
  await ios.page.goto(base + '/'); await ios.page.waitForSelector('#p-ios:not([hidden])', { timeout: 6000 }).catch(() => {});
  ok(await ios.page.isVisible('#p-ios') && !(await ios.page.isVisible('#code')), 'iPhone Safari: install steps first, no code box');
  const fits = await ios.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  ok(fits, 'the page fits a phone screen without sideways scrolling');
  await ios.page.screenshot({ path: path.join(root, 'tools', 'shot_ios.png') });
} finally {
  await browser.close();
  await srv.stop();
}
console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
