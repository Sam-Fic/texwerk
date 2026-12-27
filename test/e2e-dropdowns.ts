/**
 * End-to-end check of dropdown toggling and arrow state in a real browser:
 * every trigger opens on the first click, closes on the second (including
 * clicks landing on the arrow SVG itself), rotates its arrow while open,
 * closes on outside click / Escape, and switches cleanly between triggers.
 *
 *   node test/e2e-dropdowns.ts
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

const root = await mkdtemp(join(tmpdir(), 'tw-dropdown-e2e-'));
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
const project = `dropdown-e2e-${Date.now().toString(36)}`;
const q = `?project=${encodeURIComponent(project)}`;
const api = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${origin}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${path}: ${j.error ?? JSON.stringify(j)}`);
  return j;
};
await api('POST', '/api/projects', { name: project, blank: true });
await fetch(`${origin}/api/file${q}&path=main.tex`, {
  method: 'PUT', body: '\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}\n',
});
await api('POST', `/api/settings${q}`, { mainFile: 'main.tex', autoCompile: false });

const executablePath = process.env.CHROMIUM
  ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : '/usr/bin/google-chrome');
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
let failed = false;
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => localStorage.setItem('texwerk-name', 'Dropdown E2E'));
  await page.goto(`${origin}/${q}&file=main.tex`);
  await page.waitForSelector('.tree-row');

  const state = (p: typeof page, selector: string) => p.evaluate((sel) => {
    const btn = document.querySelector<HTMLElement>(sel)!;
    const svg = btn.querySelector<SVGElement>(':scope > svg');
    return {
      expanded: btn.getAttribute('aria-expanded'),
      transform: svg ? getComputedStyle(svg).transform : '',
      menus: document.querySelectorAll('.menu').length,
    };
  }, selector);

  // A trigger that has an arrow: open -> arrow flips -> second click closes -> arrow resets.
  async function checkArrowToggle(p: typeof page, selector: string, iconClick: boolean, expectedText: string) {
    const btn = p.locator(selector);
    const target = iconClick ? btn.locator(':scope > svg') : btn;
    assert.equal((await state(p, selector)).expanded, 'false', `${selector} should start closed`);
    await target.click();
    await p.waitForSelector('.menu');
    assert.equal((await state(p, selector)).menus, 1, `${selector} opened one menu`);
    assert.equal((await state(p, selector)).expanded, 'true', `${selector} expanded`);
    assert.match(await p.locator('.menu').innerText(), new RegExp(expectedText, 'i'));
    await p.waitForFunction((sel) => {
      const svg = document.querySelector<SVGElement>(`${sel} > svg`);
      return svg && getComputedStyle(svg).transform.includes('-1, 0, 0, -1');
    }, selector, { timeout: 2000 });

    await target.click();
    assert.equal((await state(p, selector)).menus, 0, `${selector} closed on second click`);
    assert.equal((await state(p, selector)).expanded, 'false', `${selector} collapsed`);
    await p.waitForFunction((sel) => {
      const svg = document.querySelector<SVGElement>(`${sel} > svg`);
      return svg && getComputedStyle(svg).transform === 'none';
    }, selector, { timeout: 2000 });
  }

  await checkArrowToggle(page, 'button[aria-label="Compile settings"]', true, 'Compile');
  await checkArrowToggle(page, 'button.download-btn', false, 'Project as .zip');
  // Clicking the arrow SVG inside Download must close, not reopen.
  await checkArrowToggle(page, 'button.download-btn', true, 'Project as .zip');

  // Switching triggers closes the previous menu and clears its arrow/state.
  const compileSel = 'button[aria-label="Compile settings"]';
  const downloadSel = 'button.download-btn';
  await page.locator(compileSel).click();
  await page.waitForSelector('.menu');
  await page.locator(downloadSel).click();
  assert.equal((await state(page, compileSel)).expanded, 'false');
  assert.equal((await state(page, downloadSel)).expanded, 'true');
  assert.equal((await state(page, downloadSel)).menus, 1);

  // Outside click and Escape both close and reset state.
  await page.locator('.tree-pane .pane-head .label').click();
  assert.equal((await state(page, downloadSel)).menus, 0, 'outside click closed menu');
  assert.equal((await state(page, downloadSel)).expanded, 'false');
  await page.locator(downloadSel).click();
  await page.waitForSelector('.menu');
  await page.keyboard.press('Escape');
  assert.equal((await state(page, downloadSel)).menus, 0, 'Escape closed menu');
  assert.equal((await state(page, downloadSel)).expanded, 'false');

  // Picker's Import… dropdown uses the same toggle behavior.
  await page.locator('.toolbar .brand').click();
  await page.locator('.picker-overlay').waitFor();
  const importSel = '.picker-overlay button.menu-trigger';
  await checkArrowToggle(page, importSel, true, 'Project from .zip');

  // On a phone width the ⋯ menu toggles, and its Download… item replaces it.
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mp = await mobile.newPage();
  await mp.addInitScript(() => localStorage.setItem('texwerk-name', 'Dropdown E2E'));
  await mp.goto(`${origin}/${q}&file=main.tex`);
  await mp.waitForSelector('button[aria-label="More actions"]');
  const more = 'button[aria-label="More actions"]';
  await mp.locator(more).click();
  await mp.waitForSelector('.menu');
  assert.equal((await state(mp, more)).expanded, 'true');
  await mp.locator(more).click();
  assert.equal((await state(mp, more)).menus, 0, 'More actions closed on second click');
  assert.equal((await state(mp, more)).expanded, 'false');
  await mp.locator(more).click();
  await mp.waitForSelector('.menu');
  await mp.locator('.menu button', { hasText: 'Download…' }).click();
  assert.equal((await state(mp, more)).menus, 1);
  assert.match(await mp.locator('.menu').innerText(), /Project as \.zip/);
  await mobile.close();

  console.log('dropdown e2e: all checks passed');
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  await browser.close();
  server.kill('SIGTERM');
  await new Promise<void>((resolve) => { server.once('exit', () => resolve()); setTimeout(resolve, 1000); });
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
}
if (failed) process.exitCode = 1;
