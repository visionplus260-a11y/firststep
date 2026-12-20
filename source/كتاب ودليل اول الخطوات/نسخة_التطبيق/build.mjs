// Builds dist/ : the folder you drag into Cloudflare Pages.
//   node build.mjs
// Reads ../التصميم/dist/book.html (never changes it), and writes only inside dist/.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8'));
const src = (...p) => path.join(root, 'src', ...p);
const dist = path.join(root, 'dist');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const fail = (m) => { console.error('BUILD FAILED: ' + m); process.exit(1); };

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(path.join(dist, 'icons'), { recursive: true });
fs.mkdirSync(path.join(dist, 'fonts'), { recursive: true });

// ---------- 1. the book: a processed COPY ----------
const bookPath = path.resolve(root, cfg.bookHtml);
let book = fs.readFileSync(bookPath, 'utf8');
const before = book.length;

const gfonts = [
  /<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com"\s*\/>\s*/,
  /<link rel="preconnect" href="https:\/\/fonts\.gstatic\.com"[^>]*\/>\s*/,
  /<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/css2[^>]*\/>\s*/,
];
for (const re of gfonts) {
  if (!re.test(book)) fail('Google Fonts link not found in book.html: ' + re);
  book = book.replace(re, '');
}
if (/googleapis|gstatic/.test(book)) fail('book.html still points to Google Fonts');

if (!book.includes('</head>') || !book.includes('</body>')) fail('book.html has no </head> or </body>');
book = book.replace('</head>', () => fs.readFileSync(src('reader-head.html'), 'utf8') + '</head>');
book = book.replace('</body>', () => fs.readFileSync(src('reader-body.html'), 'utf8') + '</body>');
if (book.length < before) fail('processed book is shorter than the original?');
const version = sha(book).slice(0, 12);

// ---------- 2. static files ----------
const copy = (from, to) => fs.copyFileSync(from, path.join(dist, to));
const shell = ['/', '/fonts.css', '/manifest.webmanifest'];
const shellFiles = [];

let index = fs.readFileSync(src('index.html'), 'utf8');
const support = String(cfg.support || '').replace(/['\\\r\n<>&]/g, ' ').trim();
index = index.replace("var SUPPORT = '__SUPPORT__';", () => `var SUPPORT = '${support}';`);
if (index.includes('__SUPPORT__')) fail('support placeholder not replaced');
fs.writeFileSync(path.join(dist, 'index.html'), index);
shellFiles.push(index);

copy(src('fonts.css'), 'fonts.css'); shellFiles.push(fs.readFileSync(src('fonts.css'), 'utf8'));
copy(src('manifest.webmanifest'), 'manifest.webmanifest'); shellFiles.push(fs.readFileSync(src('manifest.webmanifest'), 'utf8'));

for (const f of fs.readdirSync(src('icons'))) {
  copy(src('icons', f), path.join('icons', f));
  shell.push('/icons/' + f);
  shellFiles.push(f + fs.statSync(src('icons', f)).size);
}
for (const f of fs.readdirSync(src('fonts'))) {
  copy(src('fonts', f), path.join('fonts', f));
  shell.push('/fonts/' + f);
  shellFiles.push(f + fs.statSync(src('fonts', f)).size);
}

// ---------- 3. service worker ----------
const swVer = sha(shellFiles.join('|') + fs.readFileSync(src('sw.js'), 'utf8')).slice(0, 10);
let sw = fs.readFileSync(src('sw.js'), 'utf8');
sw = sw.replace("'__VER__'", JSON.stringify(swVer)).replace('__SHELL__', JSON.stringify(shell));
if (sw.includes('__VER__') || sw.includes('__SHELL__')) fail('sw placeholders not replaced');
fs.writeFileSync(path.join(dist, 'sw.js'), sw);

// ---------- 4. the worker, with the book inside (raw UTF-8, not \u-escaped) ----------
const core = fs.readFileSync(src('worker.core.js'), 'utf8');
const worker = `const BOOK_VERSION = ${JSON.stringify(version)};\nconst BOOK_HTML = ${JSON.stringify(book)};\n\n${core}`;
fs.writeFileSync(path.join(dist, '_worker.js'), worker);

// ---------- 5. headers ----------
fs.writeFileSync(path.join(dist, '_headers'), `/*
  X-Robots-Tag: noindex
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer

/sw.js
  Cache-Control: no-cache
  Service-Worker-Allowed: /

/manifest.webmanifest
  Content-Type: application/manifest+json
`);

// ---------- 6. checks ----------
const secretsDir = process.env.AWAL_SECRETS_DIR || cfg.secretsDir;
if (!secretsDir) fail('config.json has no secretsDir');
if (path.resolve(secretsDir).toLowerCase().startsWith(root.toLowerCase())) fail('secretsDir must be outside the app folder: ' + secretsDir);
for (const f of fs.readdirSync(dist, { recursive: true })) {
  if (/signing\.key|codes\.csv|secret/i.test(f)) fail('a secret-looking file is in dist: ' + f);
}
if (fs.existsSync(path.join(secretsDir, 'signing.key'))) {
  const key = fs.readFileSync(path.join(secretsDir, 'signing.key'), 'utf8').trim();
  for (const f of fs.readdirSync(dist, { recursive: true })) {
    const p = path.join(dist, f);
    if (fs.statSync(p).isFile() && fs.readFileSync(p).includes(key)) fail('the signing key is inside dist: ' + f);
  }
}
const kb = (p) => (fs.statSync(path.join(dist, p)).size / 1024).toFixed(0);
// no public file may hold any stretch of the book: test with 3 samples of 300 characters from inside it
const samples = [0.3, 0.5, 0.7].map((k) => book.slice(Math.floor(book.length * k), Math.floor(book.length * k) + 300));
const publicBook = fs.readdirSync(dist, { recursive: true })
  .filter((f) => fs.statSync(path.join(dist, f)).isFile() && f !== '_worker.js' && !/\.(woff2|png|jpg)$/.test(f))
  .filter((f) => { const t = fs.readFileSync(path.join(dist, f), 'utf8'); return samples.some((s) => t.includes(s)); });
if (publicBook.length) fail('book text found in a public file: ' + publicBook.join(', '));

console.log(`book version ${version}   service worker ${swVer}`);
console.log(`_worker.js ${kb('_worker.js')} KB (the book is inside it, not public)   files: ${fs.readdirSync(dist, { recursive: true }).length}`);
console.log('OK -> ' + dist);
