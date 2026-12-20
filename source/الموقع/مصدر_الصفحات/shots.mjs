// Real screenshots of the interactive book for the site's mockups. Run: node shots.mjs
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const require = createRequire('C:/Users/Shather/claude-motion/package.json');
const { chromium } = require('playwright-core');
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, '..', 'نموذج', 'img');
const book = pathToFileURL('D:/مشروع اول الخطوات لشهر كامل/كتاب ودليل اول الخطوات/التصميم/dist/book.html').href;

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });

async function shot(name, ctxOpts, hash, wait = 1200) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  await page.goto(book + (hash || ''), { waitUntil: 'load' });
  await page.waitForTimeout(wait);
  await page.screenshot({ path: path.join(out, name + '.png') });
  console.log('saved', name);
  await ctx.close();
}

const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const desk = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };

await shot('app-phone-home', phone, '');
await shot('app-phone-topic', phone, '#t-3-1');
await shot('app-desk-topic', desk, '#t-1-3');
await browser.close();
