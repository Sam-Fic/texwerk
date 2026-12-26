/**
 * Cross-port device name memory E2E (phone scanning QR code):
 * - First visit on port A asks "Who are you?"; typing a name opens the editor.
 * - Re-opening the share link on port B (same host, different port -> a different
 *   localStorage origin, as happens when NeoSetzer restarts sharing) must NOT ask
 *   again: the host-only cookie restores and hydrates localStorage.
 * - Reload on port B stays silent; a fresh device/browser profile is still asked.
 *
 *   node test/e2e-device-name-memory.ts
 */
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import net from 'node:net';
import { chromium } from 'playwright-core';

async function freePort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') { reject(new Error('no port')); return; }
      srv.close(() => resolve(addr.port));
    });
  });
}

const portA = await freePort();
const root = await mkdtemp(join(tmpdir(), 'tw-name-mem-e2e-'));
const server = spawn(process.execPath, [join(import.meta.dirname, '../src/server/main.ts'), root, '--port', String(portA), '--host', '127.0.0.1'], {
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stderr.on('data', (d) => { serverLog += String(d); });
await new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`server start timeout\n${serverLog}`)), 20_000);
  server.stdout.on('data', (d) => {
    if (String(d).includes('"status":"serving"')) { clearTimeout(timer); resolve(); }
  });
  server.once('exit', (code) => { clearTimeout(timer); reject(new Error(`server exited early (${code})\n${serverLog}`)); });
});

// Port B is a transparent TCP forwarder to port A on the same host: browsers treat
// http://127.0.0.1:B as a separate origin with an isolated localStorage.
const portB = await freePort();
const proxy = net.createServer((client) => {
  const upstream = net.connect(portA, '127.0.0.1');
  client.pipe(upstream).pipe(client);
  client.on('error', () => upstream.destroy());
  upstream.on('error', () => client.destroy());
});
await new Promise<void>((resolve, reject) => {
  proxy.once('error', reject);
  proxy.listen(portB, '127.0.0.1', () => resolve());
});

const originA = `http://127.0.0.1:${portA}`;
const originB = `http://127.0.0.1:${portB}`;
const project = `name-mem-${Date.now().toString(36)}`;
const q = `?project=${encodeURIComponent(project)}`;

try {
  const create = await fetch(`${originA}/api/projects`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: project, blank: true }),
  });
  if (!create.ok) throw new Error(`create project failed: ${await create.text()}`);
  await fetch(`${originA}/api/settings${q}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ autoCompile: false }),
  });
} catch (e) {
  proxy.close();
  server.kill('SIGTERM');
  await rm(root, { recursive: true, force: true });
  throw e;
}

const executablePath = process.env.CHROMIUM
  ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : '/usr/bin/google-chrome');
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });

try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const pageErrors: string[] = [];
  const wsUrls: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('websocket', (ws) => wsUrls.push(ws.url()));

  // 1. Fresh device on port A is asked once.
  await page.goto(`${originA}${q}`);
  await page.waitForSelector('.name-dialog');
  assert.equal(await page.locator('h2').textContent(), 'Who are you?');
  await page.fill('.name-dialog input', 'Phone Sam');
  await page.click('.name-dialog button.primary');
  await page.waitForSelector('input[value="Phone Sam"]');
  assert.equal(await page.locator('.name-page').count(), 0);
  const lsA = await page.evaluate(() => localStorage.getItem('texwerk-name'));
  assert.equal(lsA, 'Phone Sam');
  const cookieA = await page.evaluate(() => document.cookie);
  assert.ok(cookieA.includes('texwerk-name=Phone%20Sam'), `cookie written on A: ${cookieA}`);

  // 2. Same phone on a different origin port (empty localStorage there) is NOT asked again.
  wsUrls.length = 0;
  await page.goto(`${originB}${q}`);
  await page.waitForSelector('input[value="Phone Sam"]', { timeout: 15_000 });
  assert.equal(await page.locator('.name-dialog').count(), 0, 'must not prompt Who are you on port B');
  assert.equal(await page.locator('.name-page').count(), 0);
  const lsB = await page.evaluate(() => localStorage.getItem('texwerk-name'));
  assert.equal(lsB, 'Phone Sam', 'cookie restored into port B localStorage');
  assert.ok(wsUrls.some((u) => new URL(u).searchParams.get('name') === 'Phone Sam'), `ws carried remembered name: ${JSON.stringify(wsUrls)}`);

  // 3. Reload on port B still goes straight into the editor.
  await page.reload();
  await page.waitForSelector('input[value="Phone Sam"]', { timeout: 15_000 });
  assert.equal(await page.locator('.name-dialog').count(), 0);
  assert.deepEqual(pageErrors, []);

  // 4. A genuinely new device/profile is still asked.
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page2 = await ctx2.newPage();
  await page2.goto(`${originB}${q}`);
  await page2.waitForSelector('.name-dialog');
  assert.equal(await page2.locator('h2').textContent(), 'Who are you?');
  await ctx2.close();
  await ctx.close();

  process.stdout.write('device name memory e2e: OK (cross-port remember, reload, fresh profile still asked)\n');
} finally {
  await browser.close();
  proxy.close();
  server.kill('SIGTERM');
  await new Promise<void>((resolve) => server.once('exit', () => resolve()));
  await rm(root, { recursive: true, force: true });
}
