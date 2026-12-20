// End-to-end test of the server side: real make_codes.mjs, real dist/_worker.js (through dev_server.mjs).
//   node tools/test_api.mjs
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'awal-test-'));
const env = { ...process.env, AWAL_SECRETS_DIR: tmp };
const run = (...a) => execFileSync('node', [path.join(root, 'make_codes.mjs'), ...a], { env, encoding: 'utf8' });

run('init');
const key = fs.readFileSync(path.join(tmp, 'signing.key'), 'utf8').trim();
const codes = run('make', '3').split('\n').filter((l) => l.startsWith('AWL-'));
const port = 8791, base = `http://localhost:${port}`;
const server = spawn('node', [path.join(root, 'tools', 'dev_server.mjs'), String(port)], { env: { ...process.env, TEST_KEY: key }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res) => server.stdout.on('data', (d) => String(d).includes('dev server') && res()));

let pass = 0, failed = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { failed++; console.log('  FAIL ' + name + ' ' + extra); } };
const post = (code, deviceId, label = 'test') => fetch(base + '/api/activate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, deviceId, label }) });
const get = (p, token) => fetch(base + p, { headers: token ? { Authorization: 'Bearer ' + token } : {}, redirect: 'manual' });
const dev = (n) => 'device-' + n + '-aaaaaaaaaaaaaaaa'; // 16+ chars
const kv = async () => (await fetch(base + '/__dev/kv')).json();

try {
  console.log('public side');
  let r = await get('/'); ok(r.status === 200 && (await r.text()).includes('أوّل الخطوات'), 'home page is served');
  r = await get('/read'); ok(r.status === 302 && r.headers.get('location') === base + '/', '/read never returns the book from the network', r.status);
  r = await get('/_worker.js'); ok(r.status === 404, '/_worker.js is not downloadable');
  r = await get('/api/book'); ok(r.status === 401, 'the book needs a token');
  r = await get('/api/activate'); ok(r.status === 404, 'GET /api/activate is not a thing');

  console.log('codes');
  const [c1, c2] = codes;
  ok(run('check', c1).includes('valid code'), 'make_codes check accepts its own code');
  ok(!run('check', c1.slice(0, -1) + (c1.endsWith('A') ? 'B' : 'A')).includes('valid code'), 'make_codes check rejects an edited code');
  r = await post('AWL-AAAAA-AAAAA-AAAAA-AAAAA', dev(1)); ok(r.status === 401 && (await r.json()).error === 'invalid', 'made-up code is refused');
  r = await post(c1.slice(0, -1) + (c1.endsWith('A') ? 'B' : 'A'), dev(1)); ok(r.status === 401, 'code with one wrong character is refused');
  r = await post('hello', dev(1)); ok(r.status === 401, 'nonsense is refused');
  r = await post(c1, 'short'); ok(r.status === 400, 'bad device id is refused');
  r = await post(c1.toLowerCase().replace(/-/g, ' '), dev(1)); ok(r.status === 200, 'lower case and spaces are accepted');
  const t1 = (await r.json()).token;

  console.log('three devices');
  r = await post(c1, dev(2)); ok(r.status === 200, 'device 2 ok');
  r = await post(c1, dev(3)); ok(r.status === 200, 'device 3 ok');
  r = await post(c1, dev(4)); const j4 = await r.json(); ok(r.status === 403 && j4.error === 'limit', 'device 4 is refused (limit)', JSON.stringify(j4));
  r = await post(c1, dev(1)); ok(r.status === 200, 'device 1 again is fine and uses no new slot');
  const rand1 = c1.replace(/-/g, '').slice(3, 13);
  const rec = (await kv())['c:' + rand1]; ok(rec && JSON.parse(rec).devices.length === 3, 'KV holds exactly 3 devices');
  r = await post(c2, dev(4)); ok(r.status === 200, 'another code is not affected by the first one');

  console.log('token');
  r = await get('/api/check', t1); const jc = await r.json(); ok(r.status === 200 && jc.ok && jc.version, 'check works with the token', JSON.stringify(jc));
  r = await get('/api/book', t1); const html = await r.text();
  ok(r.status === 200 && html.includes('data-book-id') && html.length > 100000, 'book is returned to a valid token (' + Math.round(html.length / 1024) + ' KB)');
  ok(r.headers.get('cache-control') === 'no-store', 'the book is not cached by the network');
  ok(!html.includes('googleapis') && html.includes('/fonts.css') && html.includes('manifest.webmanifest'), 'book copy uses local fonts and has the app tags');
  r = await get('/api/check', t1.slice(0, -2) + 'xx'); ok(r.status === 401, 'edited token is refused (401)');
  r = await get('/api/check', t1.split('.')[0] + '.' + 'A'.repeat(43)); ok(r.status === 401, 'forged signature is refused (401)');
  r = await get('/api/check'); ok(r.status === 401, 'no token is refused');

  console.log('stop a code (refund)');
  await fetch(base + '/__dev/kv?put=' + encodeURIComponent('r:' + rand1) + '&val=1');
  r = await get('/api/check', t1); let j = await r.json(); ok(r.status === 403 && j.error === 'revoked', 'stopped code: check says revoked');
  r = await get('/api/book', t1); ok(r.status === 403, 'stopped code: book is refused');
  r = await post(c1, dev(1)); j = await r.json(); ok(r.status === 403 && j.error === 'revoked', 'stopped code: new activation refused');
  await fetch(base + '/__dev/kv?del=' + encodeURIComponent('r:' + rand1));
  r = await get('/api/check', t1); ok(r.status === 200, 'code works again once the stop is removed');

  console.log('reset a buyer (new phone)');
  await fetch(base + '/__dev/kv?del=' + encodeURIComponent('c:' + rand1));
  r = await get('/api/check', t1); j = await r.json(); ok(r.status === 403 && j.error === 'device_removed', 'after reset the old device is told device_removed');
  r = await get('/api/book', t1); ok(r.status === 200, 'after reset the book itself is still served (a stale KV read can never lock a buyer out)');
  r = await post(c1, dev(9)); ok(r.status === 200, 'after reset a new device can activate');
} finally {
  server.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
