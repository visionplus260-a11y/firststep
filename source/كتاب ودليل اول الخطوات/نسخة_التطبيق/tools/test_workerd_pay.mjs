// Payment routes inside the REAL Cloudflare runtime (workerd, via wrangler pages dev) against a tiny local Wayl mock. Never talks to real Wayl.
//   node tools/test_workerd_pay.mjs <app folder> <folder that has node_modules/wrangler>
// One-off: run the new payment routes inside the real Cloudflare runtime (workerd via wrangler pages dev) against a tiny local Wayl mock.
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const app = process.argv[2], wrDir = process.argv[3];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'awal-wd-'));
const env0 = { ...process.env, AWAL_SECRETS_DIR: path.join(tmp, 'sec') };
fs.mkdirSync(env0.AWAL_SECRETS_DIR, { recursive: true });
execFileSync('node', [path.join(app, 'make_codes.mjs'), 'init'], { env: env0, encoding: 'utf8' });
const KEY = fs.readFileSync(path.join(env0.AWAL_SECRETS_DIR, 'signing.key'), 'utf8').trim();
let pass = 0, failed = 0;
const ok = (c, n, e = '') => { if (c) { pass++; console.log('  ok   ' + n); } else { failed++; console.log('  FAIL ' + n + ' ' + e); } };

const MOCK = 'http://localhost:8821', links = new Map();
const mock = http.createServer(async (req, res) => {
  const u = new URL(req.url, MOCK); const chunks = []; for await (const c of req) chunks.push(c);
  const send = (s, o) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  let m;
  if ((m = /^\/__set\/([^/]+)\/(\w+)$/.exec(u.pathname))) { links.get(m[1]).status = m[2]; return send(200, {}); }
  if (req.headers['x-wayl-authentication'] !== 'k-1') return send(401, {});
  if (u.pathname === '/api/v1/links' && req.method === 'POST') {
    const b = JSON.parse(Buffer.concat(chunks).toString());
    links.set(b.referenceId, { ...b, status: 'Created' });
    return send(201, { data: { referenceId: b.referenceId, total: String(b.total), currency: 'IQD', status: 'Created', url: MOCK + '/pay/' + b.referenceId } });
  }
  if ((m = /^\/api\/v1\/links\/([^/]+)$/.exec(u.pathname))) { const l = links.get(m[1]); return l ? send(200, { data: { referenceId: l.referenceId, total: String(l.total), currency: 'IQD', status: l.status, completedAt: null } }) : send(404, {}); }
  send(404, {});
});
await new Promise((r) => mock.listen(8821, r));

const wr = spawn('node', [path.join(wrDir, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), 'pages', 'dev', path.join(app, 'dist'), '--port', '8788', '--ip', '127.0.0.1', '--kv', 'CODES', '--persist-to', path.join(tmp, 'state'),
  '--binding', 'SIGNING_KEY=' + KEY, '--binding', 'WAYL_API_KEY=k-1', '--binding', 'WAYL_API=' + MOCK, '--binding', 'PRICE_IQD=35000', '--binding', 'SALES_OPEN=true', '--binding', 'SITE_ORIGIN=https://site.example'],
  { cwd: tmp, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } });
let log = ''; wr.stdout.on('data', (d) => log += d); wr.stderr.on('data', (d) => log += d);
const base = 'http://127.0.0.1:8788';
try {
  for (let i = 0; i < 60; i++) { try { const r = await fetch(base + '/api/config'); if (r.status) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 1000)); }
  let r = await fetch(base + '/api/config', { headers: { origin: 'https://site.example' } });
  const c = await r.json();
  ok(r.status === 200 && c.open === true && c.price === 35000 && c.test === true, 'workerd: /api/config', JSON.stringify(c));
  ok(r.headers.get('access-control-allow-origin') === 'https://site.example', 'workerd: CORS for the site origin');
  r = await fetch(base + '/api/checkout', { method: 'POST', body: new URLSearchParams({ agree: 'on' }), redirect: 'manual' });
  const loc = r.headers.get('location') || '';
  ok(r.status === 303 && loc.startsWith(MOCK + '/pay/awt_'), 'workerd: checkout makes a Wayl link and redirects', r.status + ' ' + loc);
  const ref = loc.split('/pay/')[1];
  r = await fetch(base + '/api/order?ref=' + ref); let o = await r.json();
  ok(o.state === 'pending', 'workerd: unpaid order is pending', JSON.stringify(o));
  await fetch(MOCK + '/__set/' + ref + '/Complete');
  r = await fetch(base + '/api/order?ref=' + ref); o = await r.json();
  ok(o.state === 'ok' && /^AWL-/.test(o.code || ''), 'workerd: paid order returns a code', JSON.stringify(o));
  const code = o.code;
  const o2 = await (await fetch(base + '/api/order?ref=' + ref)).json();
  ok(o2.code === code, 'workerd: same code the second time (derived, not stored)');
  r = await fetch(base + '/api/activate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, deviceId: 'device-1-cccccccccccccccc' }) });
  ok(r.status === 200, 'workerd: the code activates on a device (real KV)', String(r.status));
  // webhook with a bad signature must be refused and must not change anything
  r = await fetch(base + '/api/wayl-webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-wayl-signature-256': 'deadbeef' }, body: JSON.stringify({ referenceId: ref, status: 'Returned' }) });
  ok(r.status >= 400, 'workerd: webhook with a wrong signature is refused', String(r.status));
  r = await fetch(base + '/api/order?ref=' + ref); o = await r.json();
  ok(o.state === 'ok', 'workerd: a forged webhook did not revoke the order');
} finally {
  wr.kill(); mock.close();
  console.log(`\n${pass} passed, ${failed} failed`);
  if (failed) console.log('--- wrangler log tail ---\n' + log.split('\n').slice(-25).join('\n'));
  process.exit(failed ? 1 : 0);
}

