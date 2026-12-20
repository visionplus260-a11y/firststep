// One-off: activate in real Chrome, open the book, and list its controls so the real test can use them.
import { Server, setupSecrets, launch } from './lib_browser.mjs';

const s = setupSecrets();
const srv = new Server(8793, s.key, s.kvFile);
await srv.start();
const browser = await launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && console.log('console error:', m.text()));
  await page.goto(srv.base() + '/');
  await page.waitForSelector('#p-code:not([hidden])', { timeout: 8000 });
  console.log('code panel visible');
  await page.fill('#code', s.codes[0]);
  await page.click('#go');
  await page.waitForSelector('#p-ready:not([hidden])', { timeout: 15000 });
  console.log('ready panel visible');
  await page.click('#open-book');
  await page.waitForURL('**/read', { timeout: 8000 });
  await page.waitForLoadState('load');
  console.log('at', page.url(), 'title:', await page.title());
  const info = await page.evaluate(() => {
    const pick = (sel) => [...document.querySelectorAll(sel)].slice(0, 12).map((e) => (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).join('.') : '') + ' [' + (e.getAttribute('aria-label') || e.title || e.textContent.trim().slice(0, 30)) + ']');
    return {
      buttons: pick('button'),
      inputs: pick('input'),
      dialogs: pick('dialog'),
      links: pick('nav a'),
      bodyClass: document.body.className, htmlAttrs: [...document.documentElement.attributes].map((a) => a.name + '=' + a.value.slice(0, 30)),
      lsKeys: Object.keys(localStorage),
      fonts: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family + f.weight).slice(0, 8),
    };
  });
  console.log(JSON.stringify(info, null, 1));
} finally {
  await browser.close();
  await srv.stop();
}
process.exit(0);
