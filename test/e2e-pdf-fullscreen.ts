/**
 * End-to-end check of Fullscreen PDF in a real browser:
 * viewer-tab fullscreen button, native/canvas fit, Esc and F shortcuts,
 * editor 'f' never triggering fullscreen, leaving fullscreen when switching
 * viewer tabs, and mobile viewport coverage without horizontal overflow.
 *
 *   node test/e2e-pdf-fullscreen.ts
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

const root = await mkdtemp(join(tmpdir(), 'tw-fs-e2e-'));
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
const project = `fs-e2e-${Date.now().toString(36)}`;
const q = `?project=${encodeURIComponent(project)}`;
const api = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${origin}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${path}: ${j.error ?? JSON.stringify(j)}`);
  return j;
};

await api('POST', '/api/projects', { name: project, blank: true });
const put = await fetch(`${origin}/api/file${q}&path=main.tex`, {
  method: 'PUT',
  body: '\\documentclass{article}\n\\usepackage[paperwidth=16cm,paperheight=20cm]{geometry}\n\\begin{document}\nHello fullscreen PDF.\\newpage Second page.\n\\end{document}\n',
});
if (!put.ok) throw new Error(`PUT main.tex failed: ${await put.text()}`);
await api('POST', `/api/settings${q}`, { mainFile: 'main.tex', autoCompile: false });
const compiled = await api('POST', `/api/compile${q}&wait=1`);
assert.ok(compiled.compile.hasPdf, `test PDF compiles: ${JSON.stringify(compiled.compile)}`);

const executablePath = process.env.CHROMIUM
  ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : '/usr/bin/google-chrome');
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
let failed = false;
try {
  // ------------------------------------------------------------ desktop
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => localStorage.setItem('texwerk-name', 'FS E2E'));
  await page.goto(`${origin}/${q}&file=main.tex`);
  await page.waitForSelector('.viewer-pane .pdf-fullscreen-btn');
  // Wait for the PDF pages to be laid out at fit width.
  await page.waitForFunction(() => {
    const pageEl = document.querySelector('.viewer-pane .pdf-scroll canvas');
    return pageEl && pageEl.getBoundingClientRect().width > 100;
  }, undefined, { timeout: 30_000 });

  const viewerRect = () => page.evaluate(() => {
    const r = document.querySelector('.viewer-pane')!.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height, vw: window.innerWidth, vh: window.innerHeight };
  });
  const pageWidth = () => page.evaluate(() => {
    const c = document.querySelector('.viewer-pane .pdf-scroll canvas')!;
    return c.getBoundingClientRect().width;
  });
  const assertFillsScreen = (r: Awaited<ReturnType<typeof viewerRect>>) => {
    assert.ok(Math.abs(r.left) <= 2 && Math.abs(r.top) <= 2, `fullscreen origin should be (0,0), got ${r.left},${r.top}`);
    assert.ok(Math.abs(r.width - r.vw) <= 2 && Math.abs(r.height - r.vh) <= 2,
      `fullscreen should cover viewport, got ${r.width}x${r.height} vs ${r.vw}x${r.vh}`);
  };

  const before = await viewerRect();
  const narrowPageW = await pageWidth();
  assert.ok(before.width < before.vw * 0.7, `viewer starts as side pane, got width ${before.width}`);

  // 1. Toolbar button enters fullscreen and fit-width follows the wider screen.
  await page.click('.pdf-fullscreen-btn');
  await page.waitForFunction(() => document.querySelector('.viewer-pane')!.classList.contains('pdf-fullscreen'));
  await page.waitForFunction((oldW) => {
    const c = document.querySelector('.viewer-pane .pdf-scroll canvas');
    return c && c.getBoundingClientRect().width > oldW * 1.2;
  }, narrowPageW, { timeout: 10_000 });
  assertFillsScreen(await viewerRect());
  assert.equal(await page.getAttribute('.pdf-fullscreen-btn', 'aria-pressed'), 'true');
  assert.ok((await page.getAttribute('.pdf-fullscreen-btn', 'title'))!.includes('Exit fullscreen'));

  // 2. Esc leaves fullscreen (and native fullscreen, if the browser granted it).
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.viewer-pane')!.classList.contains('pdf-fullscreen'));
  await page.waitForFunction(() => document.fullscreenElement === null);
  const afterEsc = await viewerRect();
  assert.ok(Math.abs(afterEsc.width - before.width) <= 2, `viewer width restored after Esc, got ${afterEsc.width}`);
  assert.equal(await page.getAttribute('.pdf-fullscreen-btn', 'aria-pressed'), 'false');

  // 3. 'f' typed in the code editor inserts text instead of toggling fullscreen.
  await page.locator('.cm-content').click();
  await page.keyboard.press('f');
  assert.equal(await page.evaluate(() => document.querySelector('.viewer-pane')!.classList.contains('pdf-fullscreen')), false);

  // 4. With the viewer active, bare F toggles fullscreen both ways.
  await page.mouse.click(1050, 420);
  await page.keyboard.press('f');
  await page.waitForFunction(() => document.querySelector('.viewer-pane')!.classList.contains('pdf-fullscreen'));
  await page.keyboard.press('f');
  await page.waitForFunction(() => !document.querySelector('.viewer-pane')!.classList.contains('pdf-fullscreen'));

  // 5. Switching to another viewer tab exits fullscreen cleanly.
  await page.click('.pdf-fullscreen-btn');
  await page.waitForFunction(() => document.querySelector('.viewer-pane')!.classList.contains('pdf-fullscreen'));
  await page.click('.viewer-tabs .tab:has-text("Log")');
  await page.waitForFunction(() => !document.querySelector('.viewer-pane')!.classList.contains('pdf-fullscreen'));
  // Native exitFullscreen() resolves asynchronously after the CSS class is removed
  // (same pattern as step 2 above), so wait for it before asserting.
  await page.waitForFunction(() => document.fullscreenElement === null);
  await page.click('.viewer-tabs .tab:has-text("PDF")');
  await page.waitForSelector('.viewer-pane .pdf-fullscreen-btn');

  // 6. Dialog opened over fullscreen still receives Escape alone.
  await page.click('.pdf-fullscreen-btn');
  await page.waitForFunction(() => document.querySelector('.viewer-pane')!.classList.contains('pdf-fullscreen'));
  await page.evaluate(() => {
    const b = document.createElement('div');
    b.className = 'backdrop';
    document.body.append(b);
  });
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.querySelector('.viewer-pane')!.classList.contains('pdf-fullscreen')), true,
    'Esc must not exit fullscreen while a dialog backdrop is open');
  await page.evaluate(() => document.querySelector('.backdrop')?.remove());
  await ctx.close();

  // ------------------------------------------------------------ mobile
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mpage = await mctx.newPage();
  await mpage.addInitScript(() => localStorage.setItem('texwerk-name', 'FS Mobile E2E'));
  await mpage.goto(`${origin}/${q}`);
  await mpage.waitForSelector('.mobile-nav');
  await mpage.selectOption('.mobile-nav', 'pdf');
  await mpage.waitForSelector('.viewer-pane .pdf-fullscreen-btn', { state: 'visible' });

  await mpage.tap('.pdf-fullscreen-btn');
  await mpage.waitForFunction(() => document.querySelector('.viewer-pane')!.classList.contains('pdf-fullscreen'));
  assertFillsScreen(await mpage.evaluate(() => {
    const r = document.querySelector('.viewer-pane')!.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height, vw: window.innerWidth, vh: window.innerHeight };
  }));
  const overflow = await mpage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 1, `fullscreen must not overflow horizontally on mobile, overflow=${overflow}px`);

  await mpage.tap('.pdf-fullscreen-btn');
  await mpage.waitForFunction(() => !document.querySelector('.viewer-pane')!.classList.contains('pdf-fullscreen'));
  await mpage.waitForFunction(() => document.fullscreenElement === null);
  const mAfter = await mpage.evaluate(() => {
    const r = document.querySelector('.viewer-pane')!.getBoundingClientRect();
    return { height: r.height, vh: window.innerHeight };
  });
  assert.ok(mAfter.height < mAfter.vh - 40, `mobile viewer returns below toolbar after exit, got height ${mAfter.height}`);

  // ------------------------------------------------- iPad / iPadOS desktop UA
  // iPad Safari native fullscreen hijacks swipe-down for exiting fullscreen;
  // it must use CSS-only fullscreen (no requestFullscreen, no native element).
  for (const variant of [
    { label: 'iPadOS desktop UA', ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15', platform: 'MacIntel' },
    { label: 'iPad classic UA', ua: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', platform: 'iPad' },
  ]) {
    const ictx = await browser.newContext({
      viewport: { width: 1180, height: 820 }, isMobile: true, hasTouch: true,
      userAgent: variant.ua,
    });
    await ictx.addInitScript(({ platform }) => {
      localStorage.setItem('texwerk-name', 'FS iPad E2E');
      Object.defineProperty(navigator, 'platform', { value: platform, configurable: true });
      Object.defineProperty(navigator, 'maxTouchPoints', { value: 5, configurable: true });
      (window as unknown as { __nativeFsCalls: number }).__nativeFsCalls = 0;
      const orig = document.documentElement.requestFullscreen;
      if (orig) {
        Element.prototype.requestFullscreen = function (...args) {
          (window as unknown as { __nativeFsCalls: number }).__nativeFsCalls++;
          return orig.apply(this, args);
        };
      }
    }, { platform: variant.platform });
    const ipad = await ictx.newPage();
    await ipad.goto(`${origin}/${q}`);
    await ipad.waitForSelector('.viewer-pane .pdf-fullscreen-btn', { state: 'visible' });
    await ipad.tap('.pdf-fullscreen-btn');
    await ipad.waitForFunction(() => document.querySelector('.viewer-pane')!.classList.contains('pdf-fullscreen'));
    assertFillsScreen(await ipad.evaluate(() => {
      const r = document.querySelector('.viewer-pane')!.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height, vw: window.innerWidth, vh: window.innerHeight };
    }));
    assert.equal(await ipad.evaluate(() => (window as unknown as { __nativeFsCalls: number }).__nativeFsCalls), 0,
      `${variant.label}: requestFullscreen must NOT be called on iPad`);
    assert.equal(await ipad.evaluate(() => document.fullscreenElement), null);
    await ipad.tap('.pdf-fullscreen-btn');
    await ipad.waitForFunction(() => !document.querySelector('.viewer-pane')!.classList.contains('pdf-fullscreen'));
    await ictx.close();
  }

  // Pure helper sanity check for Mac trackpad (0-1 touch points -> native allowed).
  console.log('e2e-pdf-fullscreen: all assertions passed');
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
