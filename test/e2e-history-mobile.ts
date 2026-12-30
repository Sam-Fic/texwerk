
/**
 * History panel on a phone:
 * - the timeline and the change are two screens: the timeline first, then the
 *   change you tapped, with a back button that returns to the timeline;
 * - the change screen shows the file chips, the diff and the restore actions
 *   without pushing anything off-screen or overflowing the viewport sideways;
 * - a wide window keeps the old two-column layout (list beside the diff).
 *
 *   node test/e2e-history-mobile.ts
 *
 * Set CHROMIUM=/path/to/chrome to override the browser binary.
 */
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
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

const root = await mkdtemp(join(tmpdir(), 'tw-history-e2e-'));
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
const project = `history-e2e-${Date.now().toString(36)}`;
const q = `?project=${encodeURIComponent(project)}`;
const api = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${origin}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${path}: ${j.error ?? JSON.stringify(j)}`);
  return j;
};
const put = async (path: string, text: string, who: string) => {
  const r = await fetch(`${origin}/api/file${q}&path=${encodeURIComponent(path)}&name=${encodeURIComponent(who)}`, { method: 'PUT', body: text });
  if (!r.ok) throw new Error(`PUT ${path} failed: ${await r.text()}`);
};

await api('POST', '/api/projects', { name: project, blank: true });
await put('main.tex', '\\documentclass{ctexart}\n\\begin{document}\nHello.\n\\end{document}\n', 'Ann');
await put('chapters/intro.tex', '\\section{Intro}\nSome text about the topic.\n', 'Ann');
await put('figures/diagram.tex', '\\begin{tikzpicture}\n\\node {A};\n\\end{tikzpicture}\n', 'Bob');
await put('附录_公式推导与参数表.tex', '\\chapter{附录}\n公式推导。\n', 'Bob');
await put('附录_公式推导与参数表_完整推导过程与参数对照说明及常见错误清单.tex', '\\chapter{附录}\n推导过程。\n', 'Bob');
await put('main.tex', '\\documentclass{ctexart}\n\\begin{document}\nHello, world.\n\\end{document}\n', 'Ann');
await api('POST', '/api/label' + q, { message: 'first draft' });
await put('notes.md', '# Notes\n- one\n- two\n', 'Bob');
await api('POST', '/api/settings' + q, { mainFile: 'main.tex', autoCompile: false });

const executablePath = process.env.CHROMIUM
  ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : '/usr/bin/google-chrome');
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
let failed = false;

const rects = (page: import('playwright-core').Page, selector: string) => page.evaluate((sel) => {
  const el = document.querySelector(sel);
  if (!el) return null;
  const b = el.getBoundingClientRect();
  return { x: b.x, y: b.y, w: b.width, h: b.height, bottom: b.bottom, right: b.right, display: getComputedStyle(el).display };
}, selector);

try {
  // ---------------------------------------------------------------- phone
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true, hasTouch: true, deviceScaleFactor: 2,
  });
  const page = await ctx.newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  await page.addInitScript(() => localStorage.setItem('texwerk-name', 'Ann'));
  await page.goto(`${origin}/${q}&file=main.tex`);
  await page.waitForSelector('.cm-content');

  const noOverflow = async (label: string) => {
    const m = await page.evaluate(() => ({
      vw: window.visualViewport?.width ?? window.innerWidth,
      docW: document.documentElement.scrollWidth,
      bodyW: document.body.scrollWidth,
    }));
    assert.ok(m.docW <= m.vw + 1 && m.bodyW <= m.vw + 1, `phone ${label}: horizontal overflow ${JSON.stringify(m)}`);
  };

  // History lives in the ⋯ menu on a phone.
  await page.click('.toolbar button.mobile-more');
  await page.waitForSelector('.menu button', { state: 'visible' });
  await page.locator('.menu button', { hasText: 'History' }).first().click();
  await page.waitForSelector('.history');

  // 1. The timeline fills the screen; the change screen is hidden.
  assert.equal((await rects(page, '.history-main'))!.display, 'none', 'phone: the change screen must start hidden');
  const list = (await rects(page, '.history-list'))!;
  const vh = await page.evaluate(() => window.visualViewport?.height ?? window.innerHeight);
  assert.ok(list.h >= vh * 0.9, `phone: the timeline should fill the screen, got ${JSON.stringify(list)}`);
  await noOverflow('timeline');

  // 2. A row shows when it happened, how many files, and the files themselves.
  const row = page.locator('.history-item').first();
  await row.waitFor({ state: 'visible' });
  const rowText = (await row.textContent()) ?? '';
  assert.match(rowText, /\d+ files?/, `phone: a row should say how many files changed, got ${rowText}`);
  const rowBox = (await row.boundingBox())!;
  assert.ok(rowBox.x >= -1 && rowBox.x + rowBox.width <= 390 + 1, `phone: the row must fit the width, got ${JSON.stringify(rowBox)}`);

  // 3. Tapping a change opens its own screen, with a back button.
  await row.click();
  await page.waitForSelector('.history.detail .history-main');
  assert.equal((await rects(page, '.history-list'))!.display, 'none', 'phone: the timeline must give way to the change');
  const back = page.locator('.history-back');
  await back.waitFor({ state: 'visible' });
  await noOverflow('change');

  // 4. The change screen shows chips, a diff with room, and the actions.
  const chips = (await rects(page, '.history-files'))!;
  assert.ok(chips.h >= 36, `phone: the file chips need a touch-sized row, got ${JSON.stringify(chips)}`);
  const diff = (await rects(page, '.history-diff'))!;
  assert.ok(diff.h >= 150, `phone: the diff should fill the screen, got ${JSON.stringify(diff)}`);
  const actions = (await rects(page, '.history-actions'))!;
  assert.ok(actions.bottom <= vh + 1, `phone: the actions must stay on screen, got ${JSON.stringify(actions)}`);
  for (const button of await page.locator('.history-actions button').all()) {
    const b = (await button.boundingBox())!;
    assert.ok(b.x >= -1 && b.x + b.width <= 390 + 1, `phone: an action button overflows the width: ${JSON.stringify(b)}`);
    assert.ok(b.height >= 36, `phone: an action button is too small to tap: ${JSON.stringify(b)}`);
  }
  // No chip may stick out of the viewport; the strip scrolls instead.
  const clipped = await page.evaluate(() => {
    const vw = window.innerWidth;
    return [...document.querySelectorAll<HTMLElement>('.history-files button')]
      .map((el) => el.getBoundingClientRect().right)
      .filter((right) => right > vw + 1);
  });
  assert.deepEqual(clipped, [], 'phone: a file chip sticks out of the viewport');

  // 5. Back returns to the timeline, and the change stays selected.
  await back.click();
  await page.waitForSelector('.history:not(.detail) .history-list');
  assert.equal((await rects(page, '.history-main'))!.display, 'none', 'phone: back must return to the timeline');

  // 6. The oldest burst changed the most files: open it to look at its chips.
  await page.locator('.history-item').last().click();
  await page.waitForSelector('.history.detail .history-files .fname');

  // A file name may take two lines; a longer one is cut in the middle, so the
  // head and the tail of the name both survive.
  const names = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.history-files .fname')].map((el) => {
    const lineH = parseFloat(getComputedStyle(el).lineHeight);
    return { text: el.textContent ?? '', full: el.dataset.midFull ?? '', lines: Math.round(el.getBoundingClientRect().height / lineH) };
  }));
  for (const n of names) {
    assert.ok(n.lines <= 2, `phone: a file name shows ${n.lines} lines, at most two are allowed: ${n.text}`);
  }
  const cut = names.find((n) => n.full.length > n.text.length);
  assert.ok(cut, 'phone: the long file name should have been shortened');
  assert.ok(cut!.text.includes('…'), `phone: a shortened name needs an ellipsis in the middle: ${cut!.text}`);
  assert.ok(cut!.text.startsWith(cut!.full.slice(0, 8)), `phone: a shortened name keeps its head: ${cut!.text}`);
  assert.ok(cut!.text.endsWith(cut!.full.slice(-4)), `phone: a shortened name keeps its tail: ${cut!.text}`);
  // A one-line name sits in the middle of its chip.
  const oneLine = await page.evaluate(() => {
    const el = [...document.querySelectorAll<HTMLElement>('.history-files .fname')].find((n) => n.dataset.midFull === 'main.tex');
    if (!el) return null;
    const name = el.getBoundingClientRect();
    const chip = el.closest('button')!.getBoundingClientRect();
    return { above: name.top - chip.top, below: chip.bottom - name.bottom };
  });
  assert.ok(oneLine, 'phone: the main.tex chip should be there');
  assert.ok(Math.abs(oneLine!.above - oneLine!.below) <= 2, `phone: a one-line name must sit in the middle of its chip, got ${JSON.stringify(oneLine)}`);

  // 7. A label opens the same way, with its revert action at the bottom.
  await page.locator('.history-back').click();
  await page.waitForSelector('.history:not(.detail) .history-list');
  await page.locator('.history-label').first().click();
  await page.waitForSelector('.history.detail .history-main');
  const revert = page.locator('.history-actions button.danger');
  await revert.waitFor({ state: 'visible' });
  const rb = (await revert.boundingBox())!;
  assert.ok(rb.y + rb.height <= vh + 1, `phone: the revert button must stay on screen, got ${JSON.stringify(rb)}`);
  await noOverflow('label');
  assert.deepEqual(pageErrors, [], `phone: page errors: ${pageErrors.join(' | ')}`);
  await ctx.close();

  // --------------------------------------------------------------- desktop
  const wide = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const dpage = await wide.newPage();
  await dpage.addInitScript(() => localStorage.setItem('texwerk-name', 'Ann'));
  await dpage.goto(`${origin}/${q}&file=main.tex`);
  await dpage.waitForSelector('.cm-content');
  await dpage.evaluate(() => {
    [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'History')!.click();
  });
  await dpage.waitForSelector('.history');
  await dpage.locator('.history-item').first().click();
  await dpage.waitForSelector('.history-main');
  assert.notEqual((await rects(dpage, '.history-list'))!.display, 'none', 'desktop: the timeline stays beside the change');
  assert.equal((await rects(dpage, '.history-detail-head'))!.display, 'none', 'desktop: the phone-only header must stay hidden');
  const dList = (await rects(dpage, '.history-list'))!;
  const dMain = (await rects(dpage, '.history-main'))!;
  assert.ok(dMain.x >= dList.x + dList.w - 1, `desktop: the change must sit beside the timeline, got ${JSON.stringify({ dList, dMain })}`);
  await wide.close();
} catch (err) {
  failed = true;
  console.error((err as Error).stack ?? String(err));
} finally {
  await browser.close();
  server.kill();
}

if (failed) process.exit(1);
console.log('history mobile e2e: ok');
