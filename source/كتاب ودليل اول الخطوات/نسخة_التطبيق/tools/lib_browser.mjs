// Helpers for the browser tests: a dev server we can stop and start, and real Chrome through playwright-core.
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire('C:/Users/Shather/claude-motion/package.json'); // playwright-core lives in the motion toolkit
export const { chromium } = require('playwright-core');
export const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

export function setupSecrets() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awal-b-'));
  const env = { ...process.env, AWAL_SECRETS_DIR: dir };
  const run = (...a) => execFileSync('node', [path.join(root, 'make_codes.mjs'), ...a], { env, encoding: 'utf8' });
  run('init');
  const codes = run('make', '6').split('\n').filter((l) => l.startsWith('AWL-'));
  return { dir, key: fs.readFileSync(path.join(dir, 'signing.key'), 'utf8').trim(), codes, kvFile: path.join(dir, 'kv.json') };
}

export class Server {
  constructor(port, key, kvFile) { this.port = port; this.key = key; this.kvFile = kvFile; this.proc = null; }
  base() { return `http://localhost:${this.port}`; }
  async start() {
    this.proc = spawn('node', [path.join(root, 'tools', 'dev_server.mjs'), String(this.port)], {
      env: { ...process.env, TEST_KEY: this.key, KV_FILE: this.kvFile }, stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise((res) => this.proc.stdout.on('data', (d) => String(d).includes('dev server') && res()));
  }
  async stop() {
    if (!this.proc) return;
    const p = this.proc; this.proc = null;
    p.kill();
    await new Promise((res) => { p.on('exit', res); setTimeout(res, 1500); });
  }
}

export const launch = () => chromium.launch({ executablePath: CHROME, headless: true });
