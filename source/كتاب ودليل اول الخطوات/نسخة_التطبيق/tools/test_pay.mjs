// End-to-end test of the payment side against a LOCAL MOCK of Wayl. Never talks to the real Wayl.
//   node build.mjs && node tools/test_pay.mjs
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'awal-pay-'));
const secretsEnv = { ...process.env, AWAL_SECRETS_DIR: tmp };
const runCodes = (...a) => execFileSync('node', [path.join(root, 'make_codes.mjs'), ...a], { env: secretsEnv, encoding: 'utf8' });
runCodes('init');
const KEY = fs.readFileSync(path.join(tmp, 'signing.key'), 'utf8').trim();

const SITE = 'https://site.example';
const API_KEY = 'test-key-123';
const MOCK_PORT = 8801;
const MOCK = `http://localhost:${MOCK_PORT}`;

let pass = 0, failed = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { failed++; console.log('  FAIL ' + name + ' ' + extra); } };

// ---------------- the mock of Wayl ----------------
const links = new Map();
let getMode = 'ok'; // ok | 500 | 401
let posts = 0, gets = 0, lastPost = null;
const mock = http.createServer(async (req, res) => {
  const u = new URL(req.url, MOCK);
  const send = (s, o) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const chunks = []; for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');

  if (u.pathname === '/turnstile') return send(200, { success: new URLSearchParams(raw).get('response') === 'good-token' });
  if (u.pathname === '/__mock/link') return send(200, links.get(u.searchParams.get('ref')) || null);
  if (u.pathname === '/__mock/count') return send(200, { posts, gets });
  if (u.pathname === '/__mock/last') return send(200, lastPost);
  if (u.pathname === '/__mock/mode') { getMode = u.searchParams.get('get') || 'ok'; return send(200, { getMode }); }
  if (u.pathname === '/__mock/drop') { links.delete(u.searchParams.get('ref')); return send(200, {}); }
  if (u.pathname === '/__mock/set') {
    const l = links.get(u.searchParams.get('ref')); if (!l) return send(404, {});
    for (const k of ['status', 'total', 'createdAt', 'referenceId']) if (u.searchParams.has(k)) l[k] = u.searchParams.get(k);
    return send(200, l);
  }
  if (u.pathname === '/__mock/fire') { // send a webhook to the URL the site gave when it made the link
    const l = links.get(u.searchParams.get('ref'));
    let body = u.searchParams.get('body') || JSON.stringify({ referenceId: l.referenceId, status: l.status });
    const secret = u.searchParams.get('secret') || l.webhookSecret;
    let sig = crypto.createHmac('sha256', secret).update(body).digest('hex');
    if (u.searchParams.get('prefix')) sig = 'sha256=' + sig;
    if (u.searchParams.get('badsig')) sig = sig.replace(/^./, sig[0] === 'a' ? 'b' : 'a');
    if (u.searchParams.get('tamper')) body = body.replace('Complete', 'Completf');
    const headers = { 'content-type': 'application/json' };
    if (!u.searchParams.get('nosig')) headers['x-wayl-signature-256'] = sig;
    const r = await fetch(l.webhookUrl, { method: 'POST', headers, body });
    return send(200, { status: r.status });
  }

  if (req.headers['x-wayl-authentication'] !== API_KEY) return send(401, { message: 'unauthorized' });
  if (u.pathname === '/api/v1/links' && req.method === 'POST') {
    posts++;
    let b; try { b = JSON.parse(raw); } catch { return send(400, { message: 'bad json' }); }
    const sum = (b.lineItem || []).reduce((s, i) => s + (i.type === 'decrease' ? -i.amount : i.amount), 0);
    const problems = [];
    if (!['test', 'live'].includes(b.env)) problems.push('env');
    if (typeof b.referenceId !== 'string' || !b.referenceId || b.referenceId.length > 255) problems.push('referenceId');
    if (links.has(b.referenceId)) problems.push('duplicate referenceId');
    if (typeof b.total !== 'number' || b.total < 1000) problems.push('total');
    if (b.currency !== 'IQD') problems.push('currency');
    if (b.lineItem && sum !== b.total) problems.push('lineItem sum');
    if (b.lineItem && b.lineItem.some((i) => typeof i.label !== 'string' || i.label.length < 3 || i.label.length > 255)) problems.push('label');
    if (typeof b.webhookSecret !== 'string' || b.webhookSecret.length < 10 || b.webhookSecret.length > 255) problems.push('webhookSecret');
    try { new URL(b.webhookUrl); } catch { problems.push('webhookUrl'); }
    if (!/^\d+[mhd]$/.test(String(b.linkExpiresIn || ''))) problems.push('linkExpiresIn');
    if (problems.length) return send(400, { message: 'invalid: ' + problems.join(',') });
    const l = { ...b, id: 'lnk_' + (links.size + 1), body: b, status: 'Created', total: String(b.total), createdAt: new Date().toISOString(), completedAt: null,
      url: `${MOCK}/pay/${b.referenceId}` };
    links.set(b.referenceId, l);
    lastPost = b;
    return send(201, { data: { referenceId: l.referenceId, id: l.id, code: 'abc', total: l.total, currency: 'IQD', status: 'Created', url: l.url, createdAt: l.createdAt }, message: 'ok' });
  }
  const m = /^\/api\/v1\/links\/([^/]+)$/.exec(u.pathname);
  if (m && req.method === 'GET') {
    gets++;
    if (getMode === '500') return send(500, { message: 'boom' });
    if (getMode === '401') return send(401, { message: 'unauthorized' });
    const l = links.get(decodeURIComponent(m[1]));
    if (!l) return send(404, { message: 'not found' });
    return send(200, { data: { referenceId: l.referenceId, id: l.id, total: l.total, currency: 'IQD', status: l.status, completedAt: l.completedAt, createdAt: l.createdAt, url: l.url }, message: 'ok' });
  }
  return send(404, { message: 'no such route' });
});
await new Promise((r) => mock.listen(MOCK_PORT, r));

// ---------------- the site's worker, several configurations ----------------
const servers = [];
async function start(port, extra = {}) {
  const env = { ...process.env, TEST_KEY: KEY, WAYL_API: MOCK, WAYL_API_KEY: API_KEY, PRICE_IQD: '35000', SITE_ORIGIN: SITE, SALES_OPEN: 'true', TURNSTILE_URL: MOCK + '/turnstile', ...extra };
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  const p = spawn('node', [path.join(root, 'tools', 'dev_server.mjs'), String(port)], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((res) => p.stdout.on('data', (d) => String(d).includes('dev server') && res()));
  servers.push(p);
  return `http://localhost:${port}`;
}
const j = async (r) => r.json();
const checkout = (base, form = { agree: 'on' }) => fetch(base + '/api/checkout', { method: 'POST', body: new URLSearchParams(form), redirect: 'manual' });
const order = (base, ref, origin) => fetch(base + '/api/order?ref=' + encodeURIComponent(ref), { headers: origin ? { origin } : {} });
const mk = async (p) => (await fetch(MOCK + p)).json();
const kv = async (base) => (await fetch(base + '/__dev/kv')).json();
async function newOrder(base) { // a real checkout, returns the reference
  const r = await checkout(base);
  const loc = r.headers.get('location') || '';
  const ref = loc.split('/pay/')[1];
  return { r, loc, ref };
}
const activate = (base, code, n) => fetch(base + '/api/activate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, deviceId: 'device-' + n + '-aaaaaaaaaaaaaaaa' }) });

try {
  const closed = await start(8802, { SALES_OPEN: undefined });
  const open = await start(8803);
  const oldp = await start(8804, { OLD_PRICES: '30000, 25000' });
  const live = await start(8805, { WAYL_ENV: 'live' });
  const nokey = await start(8806, { WAYL_API_KEY: undefined });
  const badkey = await start(8807, { WAYL_API_KEY: 'wrong-key' });
  const turn = await start(8808, { TURNSTILE_SECRET: 'sec' });
  const noSite = await start(8809, { SITE_ORIGIN: undefined });

  console.log('closed shop and missing settings');
  let r = await fetch(closed + '/api/config'); let c = await j(r);
  ok(r.status === 200 && c.open === false && c.price === 35000, 'config says closed while SALES_OPEN is not true', JSON.stringify(c));
  r = await checkout(closed); ok(r.status === 303 && r.headers.get('location') === SITE + '/buy.html?err=closed', 'checkout is refused while closed', r.headers.get('location'));
  ok((await mk('/__mock/count')).posts === 0, 'closed: Wayl was never called');
  c = await j(await fetch(nokey + '/api/config')); ok(c.open === false, 'no Wayl key: shop reports closed even if SALES_OPEN is true');
  r = await checkout(nokey); ok(r.status === 303 && r.headers.get('location').endsWith('err=unavailable'), 'no Wayl key: checkout says unavailable');
  r = await order(nokey, 'awt_' + '0'.repeat(32) + '_AAAAAAAA'); ok(r.status === 503, 'no Wayl key: order answers 503');
  r = await checkout(noSite); ok(r.status === 503, 'no SITE_ORIGIN: checkout refuses (nowhere safe to send the visitor)');

  console.log('config and cross-origin');
  c = await j(await fetch(open + '/api/config')); ok(c.open === true && c.price === 35000 && c.test === true, 'config: open, price from the server, test flag on', JSON.stringify(c));
  r = await fetch(open + '/api/config', { headers: { origin: SITE } }); ok(r.headers.get('access-control-allow-origin') === SITE, 'site origin may read config');
  r = await fetch(open + '/api/config', { headers: { origin: 'https://evil.example' } }); ok(!r.headers.get('access-control-allow-origin'), 'another origin may not read config');
  c = await j(await fetch(live + '/api/config')); ok(c.test === false, 'live project reports test:false');

  console.log('checkout');
  r = await checkout(open, {}); ok(r.status === 303 && r.headers.get('location').endsWith('err=consent'), 'no consent box: refused');
  ok((await mk('/__mock/count')).posts === 0, 'no consent: Wayl was never called');
  const a = await newOrder(open);
  ok(a.r.status === 303 && a.loc.startsWith(MOCK + '/pay/awt_'), 'with consent: sent to the Wayl payment page', a.loc);
  ok(/^awt_[0-9a-f]{32}_[A-Z2-9]{8}$/.test(a.ref), 'reference id has 128 random bits and a signature');
  const link = await mk('/__mock/link?ref=' + a.ref);
  ok(link.env === 'test' && link.total === '35000' && link.currency === 'IQD', 'link made in env test, 35000 IQD, from the server price', JSON.stringify(link.body));
  ok(link.body.lineItem.length === 1 && link.body.lineItem[0].amount === 35000, 'one line item equal to the total');
  ok(link.body.redirectionUrl === SITE + '/thanks.html', 'redirects back to the thanks page of the site');
  ok(link.body.webhookUrl === open + '/api/wayl-webhook', 'webhook url points at this worker');
  ok(link.body.linkExpiresIn === '60m', 'link expires in 60 minutes (matches the thanks page text)');
  const b2 = await newOrder(open);
  ok(b2.ref !== a.ref && (await mk('/__mock/link?ref=' + b2.ref)).webhookSecret !== link.webhookSecret, 'two orders: different reference and different webhook secret');
  ok(Object.keys(await kv(open)).length === 0, 'checkout wrote nothing to KV');
  r = await checkout(open, { agree: 'yes' }); ok(r.status === 303 && r.headers.get('location').startsWith(MOCK + '/pay/'), 'agree=yes is also accepted');

  console.log('captcha (only when TURNSTILE_SECRET is set)');
  r = await checkout(turn); ok(r.headers.get('location').endsWith('err=captcha'), 'captcha missing: refused');
  r = await checkout(turn, { agree: 'on', 'cf-turnstile-response': 'bad' }); ok(r.headers.get('location').endsWith('err=captcha'), 'captcha wrong: refused');
  r = await checkout(turn, { agree: 'on', 'cf-turnstile-response': 'good-token' }); ok(r.headers.get('location').startsWith(MOCK + '/pay/'), 'captcha right: goes on');

  console.log('Wayl refuses or fails');
  const before = (await mk('/__mock/count')).posts;
  r = await fetch(open + '/api/checkout', { method: 'POST', body: new URLSearchParams({ agree: 'on' }), redirect: 'manual', headers: {} });
  ok(r.status === 303, 'sanity: still works');
  r = await checkout(badkey); ok(r.status === 303 && r.headers.get('location').endsWith('err=unavailable'), 'Wayl says 401: the visitor sees "unavailable", not Wayl\'s message');
  ok(!(r.headers.get('location') || '').includes('unauthorized'), 'no Wayl text is passed to the visitor');
  ok((await mk('/__mock/count')).posts >= before, 'counter sane');

  console.log('what the thanks page asks (order)');
  const noCall = async (ref, expectState, name) => {
    const g0 = (await mk('/__mock/count')).gets;
    const res = await j(await order(open, ref));
    ok(res.state === expectState && !res.code && (await mk('/__mock/count')).gets === g0, name, JSON.stringify(res));
  };
  await noCall('hello', 'unknown', 'nonsense reference: unknown, Wayl not asked');
  await noCall('', 'unknown', 'empty reference: unknown, Wayl not asked');
  await noCall('awl_' + a.ref.slice(4), 'unknown', 'reference with the live prefix on a test project: unknown, Wayl not asked');
  await noCall(a.ref.slice(0, -1) + (a.ref.endsWith('A') ? 'B' : 'A'), 'unknown', 'reference with a forged signature: unknown, Wayl not asked');
  await noCall('awt_' + 'a'.repeat(32) + '_AAAAAAAA', 'unknown', 'well-formed but never issued reference: unknown, Wayl not asked');
  r = await order(open, a.ref, SITE); ok((await j(r)).state === 'pending' && r.headers.get('access-control-allow-origin') === SITE, 'fresh order: pending, readable from the site');

  const states = [['Created', 'pending'], ['Pending', 'pending'], ['Processing', 'pending'], ['Rejected', 'failed'], ['Cancelled', 'expired'], ['SomethingNew', 'pending']];
  for (const [st, want] of states) {
    await mk(`/__mock/set?ref=${a.ref}&status=${st}`);
    const res = await j(await order(open, a.ref));
    ok(res.state === want && !res.code, `status ${st} -> ${want}, no code`, JSON.stringify(res));
  }
  await mk(`/__mock/set?ref=${a.ref}&status=SomethingNew`);
  ok((await j(await order(open, a.ref))).waylStatus === 'SomethingNew', 'an unknown status is reported so we can learn it, and still gives no code');
  await mk(`/__mock/set?ref=${a.ref}&status=Pending&createdAt=${encodeURIComponent(new Date(Date.now() - 3 * 3600e3).toISOString())}`);
  ok((await j(await order(open, a.ref))).state === 'expired', 'waiting for more than the link life + grace: expired');
  await mk(`/__mock/set?ref=${a.ref}&createdAt=${encodeURIComponent(new Date().toISOString())}`);

  console.log('Wayl unreachable');
  await mk('/__mock/mode?get=500'); let res = await j(await order(open, a.ref)); ok(res.state === 'pending' && res.retry && !res.code, 'Wayl 500: pending (never failed), no code');
  await mk('/__mock/mode?get=401'); res = await j(await order(open, a.ref)); ok(res.state === 'pending' && res.retry && !res.code, 'Wayl 401: pending, no code');
  await mk('/__mock/mode?get=ok');
  const gone = await newOrder(open); await mk('/__mock/drop?ref=' + gone.ref);
  res = await j(await order(open, gone.ref)); ok(res.state === 'unknown', 'Wayl 404: unknown');
  res = await j(await order(badkey, a.ref)); ok(res.state === 'pending' && res.retry, 'wrong API key on our side: pending (our fault is never shown as a failed payment)');

  console.log('paid');
  await mk(`/__mock/set?ref=${a.ref}&status=Complete`);
  res = await j(await order(open, a.ref));
  ok(res.state === 'ok' && /^AWL-[A-Z2-9]{5}-[A-Z2-9]{5}-[A-Z2-9]{5}-[A-Z2-9]{5}$/.test(res.code) && res.test === true, 'Complete: the code appears (marked as a test order)', JSON.stringify(res));
  const code = res.code;
  ok((await j(await order(open, a.ref))).code === code, 'asking again gives the same code (idempotent)');
  ok(Object.keys(await kv(open)).length === 0, 'issuing a code wrote nothing to KV');
  await mk(`/__mock/set?ref=${a.ref}&status=DELIVERED`);
  ok((await j(await order(open, a.ref))).code === code, 'Delivered (any case) gives the same code');
  ok(runCodes('order', a.ref).includes(code), 'make_codes.mjs order <ref> prints the same code (support can recover it)');
  ok(runCodes('order', a.ref).includes('r:'), 'and prints the key that stops it');
  let threw = false; try { runCodes('order', a.ref.slice(0, -1) + (a.ref.endsWith('A') ? 'B' : 'A')); } catch { threw = true; }
  ok(threw, 'make_codes.mjs order refuses a reference that was not made with this key');
  const other = await newOrder(open); await mk(`/__mock/set?ref=${other.ref}&status=Complete`);
  const code2 = (await j(await order(open, other.ref))).code; ok(code2 && code2 !== code, 'another order gets another code');

  console.log('the code really opens the book');
  r = await activate(open, code, 1); const tok = (await j(r)).token; ok(r.status === 200 && tok, 'the code from the payment activates device 1');
  ok((await activate(open, code, 2)).status === 200 && (await activate(open, code, 3)).status === 200, 'devices 2 and 3 activate');
  ok((await activate(open, code, 4)).status === 403, 'device 4 is refused (limit 3)');
  r = await fetch(open + '/api/book', { headers: { Authorization: 'Bearer ' + tok } }); ok(r.status === 200 && (await r.text()).includes('data-book-id'), 'the book is served');

  console.log('amount checks');
  await mk(`/__mock/set?ref=${other.ref}&total=1000`); ok((await j(await order(open, other.ref))).state === 'unknown', 'paid but the total is not our price: no code');
  await mk(`/__mock/set?ref=${other.ref}&total=35000&referenceId=awt_other`); ok((await j(await order(open, other.ref))).state === 'unknown', 'Wayl answers for a different reference: no code');
  await mk(`/__mock/set?ref=${other.ref}&referenceId=${other.ref}&total=30000`);
  ok((await j(await order(open, other.ref))).state === 'unknown', 'an old price is not accepted unless listed in OLD_PRICES');
  const oldOrder = await newOrder(oldp); await mk(`/__mock/set?ref=${oldOrder.ref}&status=Complete&total=30000`);
  ok((await j(await order(oldp, oldOrder.ref))).state === 'ok', 'OLD_PRICES: an earlier price is still honoured');
  await mk(`/__mock/set?ref=${oldOrder.ref}&total=20000`); ok((await j(await order(oldp, oldOrder.ref))).state === 'unknown', 'OLD_PRICES: a price that was never ours is not');

  console.log('test and live are kept apart');
  res = await j(await order(live, a.ref)); ok(res.state === 'unknown', 'a test reference is unknown to the live project');
  r = await checkout(live);
  const liveLink = await mk('/__mock/last');
  ok(/^awl_/.test(liveLink.referenceId) && liveLink.env === 'live', 'the live project makes awl_ references and env live', JSON.stringify(liveLink));
  ok(r.status === 303 && r.headers.get('location').endsWith('err=unavailable'), 'live refuses a payment page that is not https (the mock gives http)', r.headers.get('location'));
  ok((await j(await order(open, liveLink.referenceId))).state === 'unknown', 'a live reference is unknown to the test project');

  console.log('webhook');
  const w = await newOrder(open); const wl = await mk('/__mock/link?ref=' + w.ref);
  const fire = async (q) => (await mk(`/__mock/fire?ref=${w.ref}${q}`)).status;
  ok(await fire('&badsig=1') === 401, 'forged signature: 401');
  ok(await fire('&nosig=1') === 401, 'no signature: 401');
  ok(await fire('&secret=' + 'x'.repeat(20)) === 401, 'signed with another secret: 401');
  ok(await fire('&secret=' + (await mk('/__mock/link?ref=' + a.ref)).webhookSecret) === 401, 'signed with ANOTHER order\'s secret: 401');
  ok(await fire('&tamper=1&body=' + encodeURIComponent(JSON.stringify({ referenceId: w.ref, status: 'Complete' }))) === 401, 'body changed after signing: 401');
  ok(await fire('&body=' + encodeURIComponent('not json')) === 400, 'not json: 400');
  ok(await fire('&body=' + encodeURIComponent(JSON.stringify({ referenceId: 'awl_x' }))) === 400, 'foreign reference in the body: 400');
  ok(await fire('') === 200, 'good signature: 200');
  ok(await fire('&prefix=1') === 200, 'good signature with a sha256= prefix: 200');
  ok(await fire('&body=' + encodeURIComponent(JSON.stringify({ data: { referenceId: w.ref } }))) === 200, 'reference nested in data: 200');
  await mk(`/__mock/set?ref=${w.ref}&status=Created`);
  ok(await fire('&body=' + encodeURIComponent(JSON.stringify({ referenceId: w.ref, status: 'Complete' }))) === 200 && (await j(await order(open, w.ref))).state === 'pending',
    'a webhook that claims "Complete" changes nothing: the status comes from Wayl, not from the body');
  ok(Object.keys(await kv(open)).filter((k) => k.startsWith('r:')).length === 0, 'no refund recorded so far');

  console.log('refund');
  await mk(`/__mock/set?ref=${a.ref}&status=Returned`);
  ok(await (async () => { const rr = await j(await order(open, a.ref)); return rr.state === 'refunded' && !rr.code; })(), 'Returned: refunded, no code');
  const randA = Object.keys(await kv(open)).find((k) => k.startsWith('r:'));
  ok(!!randA && code.replace(/-/g, '').slice(3, 13) === randA.slice(2), 'the code was stopped in KV (r: key of exactly this code)', randA);
  r = await activate(open, code, 9); ok(r.status === 403 && (await j(r)).error === 'revoked', 'a stopped code can no longer be activated');
  r = await fetch(open + '/api/check', { headers: { Authorization: 'Bearer ' + tok } }); ok(r.status === 403 && (await j(r)).error === 'revoked', 'devices that already have it are told "revoked"');
  await mk(`/__mock/set?ref=${a.ref}&status=Complete`);
  ok((await j(await order(open, a.ref))).state === 'refunded', 'once refunded it stays refunded even if Wayl later says Complete');
  const w2 = await newOrder(open); await mk(`/__mock/set?ref=${w2.ref}&status=Returned`);
  ok(await (async () => (await mk(`/__mock/fire?ref=${w2.ref}`)).status)() === 200 && Object.keys(await kv(open)).filter((k) => k.startsWith('r:')).length === 2, 'a signed webhook for a returned order stops its code too');
  const w3 = await newOrder(open); await mk(`/__mock/set?ref=${w3.ref}&status=Returned`);
  await mk(`/__mock/fire?ref=${w3.ref}&badsig=1`);
  ok(Object.keys(await kv(open)).filter((k) => k.startsWith('r:')).length === 2, 'a forged webhook cannot stop anyone\'s code');
} finally {
  for (const s of servers) s.kill();
  mock.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
