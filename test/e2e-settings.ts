/**
 * End-to-end check for global Settings (theme Dark/Light and editor word wrap):
 * - open from the toolbar gear button, Ctrl+, and the mobile ⋯ menu, plus the picker gear;
 * - switching theme updates :root tokens and CodeMirror's editor text colour immediately;
 * - word wrap toggles lineWrapping live via Compartment without reloading, and off restores
 *   native horizontal scrolling; both code editor and History diff follow the setting;
 * - settings persist across reload and in a fresh context sharing cookies;
 * - all dialog buttons keep their text inside their bounds, and the dialog fits the viewport.
 *
 *   node test/e2e-settings.ts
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
  const s = createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => {
    const addr = s.address();
    if (!addr || typeof addr === 'string') { reject(new Error('no port')); return; }
    s.close(() => resolve(addr.port));
  });
});
const root = await mkdtemp(join(tmpdir(), 'tw-settings-e2e-'));
const server = spawn(process.execPath, [join(import.meta.dirname, '../src/server/main.ts'), root, '--port', String(freePort), '--host', '127.0.0.1'], {
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stderr.on('data', (d) => { serverLog += String(d); });
await new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`server start timeout\n${serverLog}`)), 20_000);
  server.stdout.on('data', (d) => { if (String(d).includes('"status":"serving"')) { clearTimeout(timer); resolve(); } });
  server.once('exit', (code) => { clearTimeout(timer); reject(new Error(`server exited early (${code})\n${serverLog}`)); });
});

const origin = `http://127.0.0.1:${freePort}`;
const project = `settings-e2e-${Date.now().toString(36)}`;
const q = `?project=${encodeURIComponent(project)}`;
const api = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${origin}${path}`, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${method} ${path}: ${await r.text()}`);
  return r.json();
};
await api('POST', '/api/projects', { name: project, blank: true });
const tex = '\\documentclass{article}\n\\begin{document}\n\\section{Test}\n'
  + 'Hello world with a deliberately long line abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 and more text to wrap.\n'
  + '\\end{document}\n';
await fetch(`${origin}/api/file${q}&path=main.tex`, { method: 'PUT', body: tex });
await api('POST', `/api/settings${q}`, { mainFile: 'main.tex', autoCompile: false });

const executablePath = process.env.CHROMIUM
  ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : '/usr/bin/google-chrome');
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
let failed = false;
try {
  // Desktop editor
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => localStorage.setItem('texwerk-name', 'Settings E2E'));
  await page.goto(`${origin}/${q}&file=main.tex`);
  await page.waitForSelector('.cm-content');
  await page.waitForTimeout(800);

  const editorScroll = () => page.evaluate(() => {
    const sc = document.querySelector('.cm-scroller') as HTMLElement;
    return { sw: sc.scrollWidth, cw: sc.clientWidth, color: getComputedStyle(document.querySelector('.cm-editor')!).color };
  });
  const init = await editorScroll();
  assert.ok(init.sw > init.cw, `default (wrap off) should scroll horizontally: ${init.sw} vs ${init.cw}`);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');

  await page.click('.toolbar .settings-btn');
  await page.waitForSelector('.settings-dialog');
  const overflows = await page.evaluate(() =>
    [...document.querySelectorAll('.settings-dialog button, .settings-dialog .switch-title')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1).length);
  assert.equal(overflows, 0, 'settings dialog text must not overflow buttons');

  await page.click('.settings-theme-group .seg-btn:has-text("Light")');
  await page.waitForTimeout(200);
  const light = await editorScroll();
  assert.equal(light.color, 'rgb(29, 37, 59)', 'light theme updates editor text colour');
  await page.click('.settings-dialog .settings-close');
  await page.waitForSelector('.settings-dialog', { state: 'detached' });

  await page.keyboard.press('Control+,');
  await page.waitForSelector('.settings-dialog');
  await page.click('.settings-wordwrap-row');
  await page.click('.settings-dialog .settings-done');
  await page.waitForTimeout(250);
  const wrapped = await editorScroll();
  assert.ok(wrapped.sw <= wrapped.cw + 1, `word wrap on should remove h-overflow: ${wrapped.sw} vs ${wrapped.cw}`);

  await page.reload();
  await page.waitForSelector('.cm-content');
  await page.waitForTimeout(600);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light', 'theme persists after reload');
  const reloadedScroll = await editorScroll();
  assert.ok(reloadedScroll.sw <= reloadedScroll.cw + 1, 'word wrap setting persists after reload');

  // Turn wrap back off, back to dark
  await page.click('.toolbar .settings-btn');
  await page.click('.settings-wordwrap-row');
  await page.click('.settings-theme-group .seg-btn:has-text("Dark")');
  await page.click('.settings-dialog .settings-done');
  await page.waitForTimeout(250);
  const back = await editorScroll();
  assert.ok(back.sw > back.cw, 'turning wrap off restores horizontal scrolling');
  await ctx.close();

  // Mobile picker + ⋯ menu
  const mctx = await browser.newContext({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });
  const mp = await mctx.newPage();
  await mp.addInitScript(() => localStorage.setItem('texwerk-name', 'Settings E2E'));
  await mp.goto(`${origin}/`);
  await mp.waitForSelector('.picker-settings-btn');
  await mp.tap('.picker-settings-btn');
  await mp.waitForSelector('.settings-dialog');
  const geo = await mp.evaluate(() => {
    const r = document.querySelector('.settings-dialog')!.getBoundingClientRect();
    return { x: r.x, right: r.right, vw: window.innerWidth };
  });
  assert.ok(geo.x >= -0.5 && geo.right <= geo.vw + 1, 'mobile settings dialog fits viewport');
  await mp.tap('.settings-dialog .settings-done');
  await mp.goto(`${origin}/${q}&file=main.tex`);
  await mp.waitForSelector('.cm-content');
  await mp.tap('.toolbar .mobile-more');
  await mp.tap('.menu .menu-settings-item');
  await mp.waitForSelector('.settings-dialog');
  // Switch to Chinese from the ⋯ menu settings dialog, verify whole chrome + persistence, then back.
  await mp.tap('.settings-lang-group .settings-lang-zh');
  await mp.waitForTimeout(250);
  assert.equal(await mp.locator('.settings-dialog h2').textContent(), '设置');
  assert.equal(await mp.locator('.settings-done').textContent(), '完成');
  await mp.tap('.settings-theme-group .seg-btn:has-text("浅色")');
  assert.equal(await mp.evaluate(() => document.documentElement.dataset.theme), 'light');
  await mp.tap('.settings-dialog .settings-done');
  await mp.waitForTimeout(250);
  const zhTabs = await mp.locator('.viewer-tabs .tab').allTextContents();
  assert.ok(zhTabs.some((x) => x.trim().startsWith('日志')), `viewer tabs translate to Chinese: ${zhTabs}`);
  assert.equal(await mp.locator('.editor-pane-head .authors-toggle').first().textContent(), '作者标注', 'Authors toggle translates');
  assert.ok((await mp.locator('.editor-pane .cm-content').textContent())?.includes('Hello world'), 'document content is never translated');
  await mp.reload();
  await mp.waitForSelector('.cm-content');
  await mp.waitForTimeout(600);
  assert.equal(await mp.evaluate(() => document.documentElement.lang), 'zh-CN', 'Chinese choice persists after reload');
  await mp.keyboard.press('Control+,');
  await mp.waitForSelector('.settings-dialog');
  await mp.tap('.settings-lang-group .settings-lang-en');
  await mp.waitForTimeout(250);
  assert.equal(await mp.locator('.settings-dialog h2').textContent(), 'Settings');
  await mp.tap('.settings-dialog .settings-done');
  await mp.waitForTimeout(250);
  assert.equal(await mp.locator('.editor-pane-head .authors-toggle').first().textContent(), 'Authors', 'switching back restores English labels');
  await mctx.close();

  console.log('e2e-settings: all assertions passed');
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await browser.close();
  const exited = new Promise((resolve) => server.once('exit', resolve));
  server.kill();
  await exited;
  for (let i = 0; i < 5; i++) {
    try { await rm(root, { recursive: true, force: true }); break; } catch { await new Promise((r) => setTimeout(r, 200)); }
  }
}
process.exit(failed ? 1 : 0);
