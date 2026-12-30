// One-click agent launch endpoints on the TeXWerk server:
// /texwerk-tw static helper, /api/agent/status and /api/agent/launch proxying
// to the host's loopback launcher without ever leaking its bearer token.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function startTw(root: string, port: number, envExtra: Record<string, string>): Promise<ChildProcess> {
  const proc = spawn(process.execPath, [
    'src/server/main.ts', root, '--port', String(port), '--host', '127.0.0.1',
  ], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, ...envExtra } });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Tw server start timeout')), 20_000);
    proc.stdout!.on('data', function onData(d: Buffer) {
      if (String(d).includes('serving')) { clearTimeout(timer); resolve(); }
    });
  });
  return proc;
}

async function stopProc(proc: ChildProcess | null): Promise<void> {
  if (!proc || proc.exitCode !== null) return;
  proc.kill('SIGTERM');
  await new Promise((r) => { const t = setTimeout(r, 3000); proc.once('exit', () => { clearTimeout(t); r(null); }); });
}

const root = await mkdtemp(join(tmpdir(), 'tw-agent-e2e-'));
const token = 'super-secret-agent-token-0123456789abcdef';
let mockRequests: { url: string; auth: string; body: unknown }[] = [];

const mockHost = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    const auth = req.headers.authorization ?? '';
    if (auth !== `Bearer ${token}`) {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'bad token' }));
      return;
    }
    mockRequests.push({ url: req.url ?? '', auth, body: raw ? JSON.parse(raw) : null });
    res.writeHead(200, { 'content-type': 'application/json' });
    if (req.url?.startsWith('/status')) {
      res.end(JSON.stringify({ ok: true, tool: 'claude', tool_available: true, policy: 'auto', chat_relay: true, label: 'NeoSetzer' }));
    } else {
      const parsed = raw ? JSON.parse(raw) : {};
      res.end(JSON.stringify({ ok: true, tool: 'claude', folder: '/host/original-project', chat_relay: true, echoBy: parsed.requestedBy }));
    }
  });
});
await new Promise<void>((r) => mockHost.listen(0, '127.0.0.1', () => r()));
const mockPort = (mockHost.address() as { port: number }).port;

let plainProc: ChildProcess | null = null;
let hostedProc: ChildProcess | null = null;
try {
  // 1. Standalone TeXWerk without host bridge env: status unavailable, launch 409.
  const plainPort = 59931;
  plainProc = await startTw(root, plainPort, { TEXWERK_AGENT_URL: '', TEXWERK_AGENT_TOKEN: '' });
  const plainBase = `http://127.0.0.1:${plainPort}`;
  await fetch(plainBase + '/api/projects', { method: 'POST', body: JSON.stringify({ name: 'paper', blank: true }) });
  const twScriptRes = await fetch(plainBase + '/texwerk-tw');
  assert.equal(twScriptRes.status, 200);
  const twScript = await twScriptRes.text();
  assert.ok(twScript.startsWith('#!/usr/bin/env node'));
  assert.ok(twScript.includes('mirror.json'));
  assert.ok(twScript.includes('output.pdf'));

  const st1 = await (await fetch(`${plainBase}/api/agent/status?project=paper`)).json();
  assert.deepEqual(st1, { available: false });
  const l1 = await fetch(`${plainBase}/api/agent/launch?project=paper`, { method: 'POST', body: '{}' });
  assert.equal(l1.status, 409);
  await stopProc(plainProc);
  plainProc = null;

  // 2. NeoSetzer-hosted mode: proxies to loopback bridge with bearer token kept server-side.
  const hostedPort = 59932;
  hostedProc = await startTw(root, hostedPort, {
    TEXWERK_AGENT_URL: `http://127.0.0.1:${mockPort}`,
    TEXWERK_AGENT_TOKEN: token,
  });
  const hostedBase = `http://127.0.0.1:${hostedPort}`;
  await fetch(hostedBase + '/api/projects', { method: 'POST', body: JSON.stringify({ name: '论文初稿', blank: true }) });
  const q = `project=${encodeURIComponent('论文初稿')}&name=${encodeURIComponent('Ann Example')}`;

  const stRes = await fetch(`${hostedBase}/api/agent/status?${q}`);
  const stText = await stRes.text();
  assert.equal(stRes.status, 200);
  assert.ok(!stText.includes(token), 'status response must not leak host token');
  const st2 = JSON.parse(stText);
  assert.equal(st2.available, true);
  assert.equal(st2.tool, 'claude');
  assert.equal(st2.tool_available, true);

  const lRes = await fetch(`${hostedBase}/api/agent/launch?${q}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tool: 'claude' }),
  });
  const lText = await lRes.text();
  assert.equal(lRes.status, 200);
  assert.ok(!lText.includes(token), 'launch response must not leak host token');
  const l2 = JSON.parse(lText);
  assert.equal(l2.ok, true);
  assert.equal(l2.folder, '/host/original-project');
  assert.equal(l2.echoBy, 'Ann Example', 'host receives browser identity as requestedBy');

  const last = mockRequests[mockRequests.length - 1];
  assert.ok(last.url === '/launch', 'mock host received /launch');
  assert.equal((last.body as Record<string, unknown>).project, '论文初稿');

  // 3. Real browser: click Agent…, see one-click card, click Launch Agent, see result.
  const executablePath = process.env.CHROMIUM
    ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : '/usr/bin/google-chrome');
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    await page.addInitScript(() => localStorage.setItem('texwerk-name', 'E2E Browser'));
    await page.goto(`${hostedBase}/?project=${encodeURIComponent('论文初稿')}`);
    await page.waitForSelector('button:has-text("Agent…")', { timeout: 15_000 });
    await page.click('button:has-text("Agent…")');
    await page.waitForSelector('.agent-oneclick', { state: 'visible', timeout: 10_000 });
    const label = (await page.textContent('.agent-oneclick button.primary'))?.trim();
    assert.equal(label, 'Launch Agent (claude)');
    const manualOpen = await page.evaluate(() => (document.querySelector('details.agent-manual') as HTMLDetailsElement)?.open);
    assert.equal(manualOpen, false, 'manual mirror details collapse by default when one-click is available');
    const tipBefore = await page.textContent('.agent-oneclick');
    assert.ok(tipBefore?.includes('@agent') && tipBefore.includes('no preset prompt'), 'dialog reminds about Chat @agent and bare launch');
    await page.click('.agent-oneclick button.primary');
    await page.waitForFunction(() => document.querySelector('.agent-oneclick')?.textContent?.includes('Started claude on the host without a preset prompt'), null, { timeout: 10_000 });
    const bodyText = await page.evaluate(() => document.body.innerText);
    assert.ok(bodyText.includes('/host/original-project'), 'shows host working folder in dialog');
    assert.ok(!bodyText.includes('introduces itself'), 'no greeting promise without a startup prompt');
    assert.ok(!bodyText.includes('super-secret-agent-token'), 'token never reaches browser');
    await page.click('.agent-oneclick button.agent-open-chat');
    await page.waitForFunction(() => document.querySelector('.viewer-tabs .tab.active')?.textContent?.startsWith('Chat'), null, { timeout: 5_000 });
    assert.ok(await page.isVisible('.chat-input'), 'Chat composer visible after Open Chat click');
    assert.ok(await page.evaluate(() => document.activeElement?.classList.contains('chat-input')), 'Chat composer focused');
    await browser.close();
  } finally {
    await browser.close().catch(() => {});
  }

  console.log('All TeXWerk agent launch endpoint E2E assertions passed.');
} finally {
  await stopProc(plainProc);
  await stopProc(hostedProc);
  mockHost.close();
  await sleep(100);
  await rm(root, { recursive: true, force: true });
}
