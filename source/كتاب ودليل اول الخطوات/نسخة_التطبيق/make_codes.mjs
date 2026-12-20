// The seller's tool: makes the signing key and the buyers' codes. Runs only on your computer.
//
//   node make_codes.mjs init            make the signing key (once)   -> السري/signing.key
//   node make_codes.mjs make 20         make 20 new codes             -> printed + added to السري/codes.csv
//   node make_codes.mjs check AWL-...   is this code valid? (does not say whether it was used)
//
// The signing key must be pasted, unchanged, into Cloudflare as the secret SIGNING_KEY.
// Never upload the folder السري. Back the key up: if it is lost, every code stops working.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
// The secrets live OUTSIDE this folder (see config.json "secretsDir"), so dragging this folder to a website can never publish them.
// The env variable is for tests only.
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8'));
const dir = process.env.AWAL_SECRETS_DIR || cfg.secretsDir;
if (!dir) { console.error('config.json has no secretsDir'); process.exit(1); }
if (path.resolve(dir).toLowerCase().startsWith(root.toLowerCase())) { console.error('secretsDir must be outside ' + root); process.exit(1); }
const keyFile = path.join(dir, 'signing.key');
const csvFile = path.join(dir, 'codes.csv');
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const tagFor = (key, rand) => {
  const h = crypto.createHmac('sha256', key).update('code:' + rand).digest();
  let t = '';
  for (let i = 0; i < 10; i++) t += ALPHA[h[i] & 31];
  return t;
};
const pretty = (rand, tag) => 'AWL-' + (rand + tag).match(/.{5}/g).join('-');
const loadKey = () => {
  if (!fs.existsSync(keyFile)) { console.error('No key yet. Run:  node make_codes.mjs init'); process.exit(1); }
  return fs.readFileSync(keyFile, 'utf8').trim();
};

const [cmd, arg] = process.argv.slice(2);

if (cmd === 'init') {
  fs.mkdirSync(dir, { recursive: true });
  if (fs.existsSync(keyFile)) { console.log('The key already exists, not touched: ' + keyFile); process.exit(0); }
  fs.writeFileSync(keyFile, crypto.randomBytes(32).toString('hex') + '\n');
  fs.writeFileSync(path.join(dir, 'اقرأني.txt'),
    'هذا المجلد سري. لا ترفعه إلى أي موقع ولا ترسله لأحد.\n' +
    'signing.key هو مفتاح التوقيع: ضعه كما هو في Cloudflare باسم SIGNING_KEY، واحفظ نسخة منه في مكان آمن.\n' +
    'لا تغيّره بعد أن تبيع، لأن كل الرموز ستتوقف.\n' +
    'codes.csv قائمة الرموز التي صنعتها: اكتب فيه اسم المشتري وتاريخ البيع.\n');
  console.log('Key made: ' + keyFile + '\nBack it up now, and never change it.');
} else if (cmd === 'make') {
  const n = Math.max(1, Math.min(1000, parseInt(arg || '1', 10) || 1));
  const key = loadKey();
  const rows = [];
  if (!fs.existsSync(csvFile)) fs.writeFileSync(csvFile, '﻿code,made,buyer,sold_on,note\n');
  for (let i = 0; i < n; i++) {
    let rand = '';
    for (const b of crypto.randomBytes(10)) rand += ALPHA[b & 31];
    const code = pretty(rand, tagFor(key, rand));
    rows.push(code);
    fs.appendFileSync(csvFile, `${code},${new Date().toISOString().slice(0, 10)},,,\n`);
  }
  console.log(rows.join('\n'));
  console.log(`\n${n} code(s) added to ${csvFile}`);
} else if (cmd === 'check') {
  const up = String(arg || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const ok = up.length === 23 && up.startsWith('AWL') && tagFor(loadKey(), up.slice(3, 13)) === up.slice(13);
  console.log(ok ? 'valid code (stored KV key: ' + 'c:' + up.slice(3, 13) + ')' : 'NOT valid');
} else if (cmd === 'order') {
  // support tool: the code that belongs to one Wayl order (its reference id, shown in the Wayl dashboard)
  const m = /^(awl|awt)_([0-9a-f]{32})_([A-Z2-9]{8})$/.exec(String(arg || '').trim());
  if (!m) { console.error('That is not a reference id made by this site (it looks like awl_<32 letters and digits>_<8>).'); process.exit(1); }
  const key = loadKey();
  const refTag = (body) => { const h = crypto.createHmac('sha256', key).update('ref:' + body).digest(); let t = ''; for (let i = 0; i < 8; i++) t += ALPHA[h[i] & 31]; return t; };
  if (refTag(m[1] + '_' + m[2]) !== m[3]) { console.error('This reference was NOT made with your signing key. Do not send a code for it.'); process.exit(1); }
  const h = crypto.createHmac('sha256', key).update('order:' + arg.trim()).digest();
  let rand = '';
  for (let i = 0; i < 10; i++) rand += ALPHA[h[i] & 31];
  console.log(pretty(rand, tagFor(key, rand)));
  console.log(`\norder made in the ${m[1] === 'awl' ? 'LIVE' : 'TEST'} project.\nTo stop this code (refund), add this key to the CODES store in Cloudflare, any value:  r:${rand}`);
} else {
  console.log('Use:  node make_codes.mjs init | make <count> | check <code> | order <reference id>');
}
