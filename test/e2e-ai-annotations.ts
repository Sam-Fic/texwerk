/**
 * End-to-end check of the NeoSetzer AI annotation UI in a real browser:
 * selecting source shows the ✨ AI button beside 💬 Comment, clicking it keeps
 * the composer popover open (regression: document mousedown outside-click
 * handler used to close it during the same click), submitting creates an AI
 * annotation, highlights it in CodeMirror, and clicking the highlight opens
 * its popover.
 *
 * Self-contained: starts a throwaway TeXWerk server on a free loopback port
 * with a temporary projects root (no TeX compile needed).
 *
 *   node test/e2e-ai-annotations.ts
 *
 * Set CHROMIUM=/path/to/chrome to override the browser binary.
 */
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { chromium } from 'playwright-core';

const freePort = await new Promise<number>((resolve, reject) => {
  const srv = createServer();
  srv.once('error', reject);
  srv.listen(0, '127.0.0.1', () => {
    const addr = srv.address();
    if (!addr || typeof addr === 'string') { reject(new Error('no port')); return; }
    srv.close(() => resolve(addr.port));
  });
});

const root = await mkdtemp(join(tmpdir(), 'tw-ai-e2e-'));
const server = spawn(process.execPath, [join(import.meta.dirname, '../src/server/main.ts'), root, '--port', String(freePort), '--host', '127.0.0.1'], {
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

const origin = `http://127.0.0.1:${freePort}`;
const project = `ai-e2e-${Date.now().toString(36)}`;
const q = `?project=${encodeURIComponent(project)}`;
const api = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${origin}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${path}: ${j.error ?? JSON.stringify(j)}`);
  return j;
};

await api('POST', '/api/projects', { name: project, blank: true });
const initial = '\\documentclass{article}\n\\begin{document}\nAlpha beta gamma delta\n\\end{document}\n';
const put = await fetch(`${origin}/api/file${q}&path=main.tex`, { method: 'PUT', body: initial });
if (!put.ok) throw new Error(`PUT main.tex failed: ${await put.text()}`);
await api('POST', `/api/settings${q}`, { mainFile: 'main.tex', autoCompile: false });

const executablePath = process.env.CHROMIUM
  ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : '/usr/bin/google-chrome');
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
let failed = false;
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  await page.addInitScript(() => localStorage.setItem('texwerk-name', 'AI E2E'));
  await page.goto(`${origin}/${q}&file=main.tex`);
  await page.waitForSelector('.cm-content');
  await page.locator('.cm-line', { hasText: 'Alpha beta' }).click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');

  const aiButton = page.locator('.cm-ai-tip-btn');
  await aiButton.waitFor({ state: 'visible', timeout: 5000 });
  await aiButton.click();
  await page.waitForSelector('.ai-popover', { state: 'visible', timeout: 4000 });
  const focused = await page.evaluate(() => document.activeElement?.classList.contains('ai-compose-box'));
  assert.ok(focused, 'composer textarea is focused after clicking ✨ AI');

  await page.locator('.ai-compose-box').fill('Clarify the beta sentence');
  await page.locator('.ai-popover button', { hasText: 'Add AI Annotation' }).click();
  await page.waitForSelector('.ai-popover', { state: 'detached', timeout: 5000 });
  await page.waitForSelector('.cm-ai-range', { timeout: 5000 });

  const listed = (await api('GET', `/api/ai-annotations${q}`)).annotations as Array<Record<string, unknown>>;
  const created = listed.find((a) => a.comment === 'Clarify the beta sentence');
  assert.ok(created, 'created AI annotation is persisted in Y.Doc');
  assert.equal(created.path, 'main.tex');

  // Clicking the highlight only places the caret so the commented text stays
  // editable; the gutter badge opens the existing annotation popover.
  await page.locator('.cm-content').click();
  await page.locator('.cm-ai-range').first().click();
  assert.equal(await page.locator('.ai-popover').count(), 0, 'clicking the highlight does not open the popover');
  assert.ok(await page.evaluate(() => Boolean(document.activeElement?.closest('.cm-editor'))), 'editor keeps focus');
  await page.locator('.cm-ai-marker').first().click();
  await page.waitForSelector('.ai-popover', { state: 'visible', timeout: 4000 });
  assert.match(await page.locator('.ai-popover').innerText(), /Clarify the beta sentence/);

  assert.deepEqual(pageErrors, [], 'no uncaught page errors');
  console.log('AI annotation E2E passed: ✨ AI composer opens, creates, highlights, and reopens.');
} catch (err) {
  failed = true;
  console.error('AI annotation E2E failed:', err);
} finally {
  await browser.close();
  if (server.exitCode === null) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => { server.kill('SIGKILL'); resolve(); }, 3000);
      server.once('exit', () => { clearTimeout(timer); resolve(); });
      server.kill('SIGTERM');
    });
  }
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
  if (failed) process.exit(1);
}
