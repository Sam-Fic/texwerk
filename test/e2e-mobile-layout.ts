/**
 * Mobile layout end-to-end checks in a real browser:
 * - project picker and editor shell fit width and fill the visible height
 *   (100dvh / visualViewport), with no document-level horizontal overflow or
 *   body scroll;
 * - narrow viewports navigate every pane (Files, Editor, PDF, Log, Comments,
 *   AI, Chat) through the toolbar pane picker without clipping tabs/tools;
 * - Files pane is reachable on phones and opening a file returns to the editor;
 * - dialogs, menus and the ✨ AI popover stay inside the visible viewport;
 * - shrinking the viewport height (as an on-screen keyboard does) keeps the
 *   shell fitted to the visible height.
 *
 *   node test/e2e-mobile-layout.ts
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

const root = await mkdtemp(join(tmpdir(), 'tw-mobile-e2e-'));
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
const project = `mobile-e2e-${Date.now().toString(36)}`;
const q = `?project=${encodeURIComponent(project)}`;
const api = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${origin}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${path}: ${j.error ?? JSON.stringify(j)}`);
  return j;
};

await api('POST', '/api/projects', { name: project, blank: true });
const tex = '\\documentclass{ctexart}\n\\begin{document}\n一段很长的中文测试文字用来检查小屏幕折行与横向溢出情况，以及 Alpha beta gamma delta epsilon。\n\\end{document}\n';
for (const [path, body] of [['main.tex', tex], ['chapters/ch2.tex', '\\section{Second}\nMore text here.\n']]) {
  const put = await fetch(`${origin}/api/file${q}&path=${encodeURIComponent(path)}`, { method: 'PUT', body });
  if (!put.ok) throw new Error(`PUT ${path} failed: ${await put.text()}`);
}
await api('POST', `/api/settings${q}`, { mainFile: 'main.tex', autoCompile: false });

const executablePath = process.env.CHROMIUM
  ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : '/usr/bin/google-chrome');
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
let failed = false;

const devices = [
  { name: 'iPhone SE (375x667 touch)', width: 375, height: 667, isMobile: true, hasTouch: true },
  { name: 'Small phone window (360x640)', width: 360, height: 640, isMobile: false, hasTouch: false },
  { name: 'iPad portrait (820x1180 touch)', width: 820, height: 1180, isMobile: true, hasTouch: true },
  // Medium widths where the toolbar and viewer tools used to clip off-screen.
  { name: 'Desktop breakpoint edge (901x800)', width: 901, height: 800, isMobile: false, hasTouch: false },
  { name: 'Compact laptop (1024x768)', width: 1024, height: 768, isMobile: false, hasTouch: false },
  { name: 'Desktop (1440x900)', width: 1440, height: 900, isMobile: false, hasTouch: false },
];

try {
  for (const dev of devices) {
    const ctx = await browser.newContext({
      viewport: { width: dev.width, height: dev.height },
      isMobile: dev.isMobile, hasTouch: dev.hasTouch, deviceScaleFactor: 2,
    });
    const page = await ctx.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    await page.addInitScript(() => localStorage.setItem('texwerk-name', 'Mobile E2E'));

    const assertNoDocOverflow = async (label: string) => {
      const m = await page.evaluate(() => ({
        vw: window.visualViewport?.width ?? window.innerWidth,
        vh: window.visualViewport?.height ?? window.innerHeight,
        docW: document.documentElement.scrollWidth,
        bodyW: document.body.scrollWidth,
        scrollX: window.scrollX,
      }));
      assert.ok(m.docW <= m.vw + 1 && m.bodyW <= m.vw + 1, `${dev.name} ${label}: horizontal overflow ${JSON.stringify(m)}`);
      assert.equal(m.scrollX, 0, `${dev.name} ${label}: page scrolled horizontally`);
    };

    // 1. Project picker fits screen and fills height.
    await page.goto(`${origin}/`);
    await page.waitForSelector('.picker-list button.picker-row, .picker-list .picker-name');
    const pm = await page.evaluate(() => {
      const r = document.querySelector('.picker')!.getBoundingClientRect();
      const vh = window.visualViewport?.height ?? window.innerHeight;
      return { left: r.left, right: r.right, bottom: r.bottom, height: r.height, vh };
    });
    assert.ok(pm.left >= -1 && pm.right <= dev.width + 1, `${dev.name} picker width overflow: ${JSON.stringify(pm)}`);
    assert.ok(pm.bottom <= pm.vh + 1, `${dev.name} picker taller than visible viewport: ${JSON.stringify(pm)}`);
    assert.ok(pm.height >= pm.vh * 0.92, `${dev.name} picker does not fill height: ${JSON.stringify(pm)}`);
    await assertNoDocOverflow('picker');

    // 2. Editor shell fills the visible viewport.
    await page.goto(`${origin}/${q}&file=main.tex`);
    await page.waitForSelector('.cm-content');
    const checkShell = async (label: string) => {
      const s = await page.evaluate(() => {
        const r = document.querySelector('.shell')!.getBoundingClientRect();
        const vh = window.visualViewport?.height ?? window.innerHeight;
        return { top: r.top, bottom: r.bottom, height: r.height, vh };
      });
      assert.ok(Math.abs(s.height - s.vh) <= 2 && Math.abs(s.bottom - s.vh) <= 2,
        `${dev.name} ${label}: shell must fill visible height ${s.vh}, got ${JSON.stringify(s)}`);
      await assertNoDocOverflow(label);
    };
    await checkShell('initial');

    // 3. Pane navigation on narrow viewports.
    if (dev.width <= 900) {
      const nav = page.locator('.mobile-nav');
      await nav.waitFor({ state: 'visible' });
      for (const pane of ['tree', 'editor', 'pdf', 'log', 'comments', 'ai', 'chat'] as const) {
        await nav.selectOption(pane);
        if (pane === 'tree') {
          await page.waitForSelector('.tree-pane', { state: 'visible' });
          const tr = (await page.locator('.tree-pane').boundingBox())!;
          assert.ok(tr.width > dev.width - 5, `${dev.name} tree pane should fill width, got ${tr.width}`);
        } else if (pane === 'editor') {
          await page.waitForSelector('.editor-pane', { state: 'visible' });
        } else {
          await page.waitForSelector('.viewer-pane', { state: 'visible' });
          // Every visible tab and toolbar tool must stay inside the viewport width.
          const out = await page.evaluate(() => {
            const vw = window.innerWidth;
            return [...document.querySelectorAll<HTMLElement>('.viewer-tabs .tab, .viewer-tabs .tools button')]
              .filter((el) => el.getClientRects().length > 0)
              .map((el) => ({ text: el.textContent, right: el.getBoundingClientRect().right, left: el.getBoundingClientRect().left }))
              .filter((r) => r.left < -1 || r.right > vw + 1);
          });
          assert.deepEqual(out, [], `${dev.name} viewer tabs/tools clipped off-screen on ${pane}: ${JSON.stringify(out)}`);
        }
        await assertNoDocOverflow(`pane ${pane}`);
      }

      // Files → open ch2.tex → back in editor with that file.
      await nav.selectOption('tree');
      await page.locator('.tree-row', { hasText: 'ch2.tex' }).click();
      await page.waitForSelector('.editor-pane .cm-content');
      const val = await nav.inputValue();
      assert.equal(val, 'editor', 'opening a file from Files on phone should return to editor');
      await page.waitForFunction(() => document.querySelector('.cm-content')?.textContent?.includes('Second'));

      // Dialog (New file) stays within the visible viewport.
      await nav.selectOption('tree');
      await page.click('.tree-pane button[title="New file"]');
      await page.waitForSelector('.dialog');
      const dr = (await page.locator('.dialog').boundingBox())!;
      assert.ok(dr.x >= 0 && dr.x + dr.width <= dev.width + 1 && dr.y >= 0 && dr.y + dr.height <= dev.height + 1,
        `${dev.name} dialog outside viewport: ${JSON.stringify(dr)}`);
      await page.keyboard.press('Escape');
      await page.waitForSelector('.dialog', { state: 'detached' });
    }

    // 4. AI selection popover stays inside the viewport.
    if (dev.width <= 900) await page.locator('.mobile-nav').selectOption('editor');
    await page.locator('.editor-pane .cm-line').first().click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+End');
    const aiBtn = page.locator('.cm-ai-tip-btn');
    await aiBtn.waitFor({ state: 'visible', timeout: 5000 });
    await aiBtn.click();
    await page.waitForSelector('.ai-popover', { state: 'visible', timeout: 4000 });
    const ar = (await page.locator('.ai-popover').boundingBox())!;
    const vhNow = await page.evaluate(() => window.visualViewport?.height ?? window.innerHeight);
    assert.ok(ar.x >= 0 && ar.x + ar.width <= dev.width + 1 && ar.y >= 0 && ar.y + ar.height <= vhNow + 1,
      `${dev.name} AI popover outside viewport: ${JSON.stringify(ar)} (vh=${vhNow})`);
    await page.keyboard.press('Escape');

    // 5. Keyboard / toolbar height shrink: shell follows visualViewport.
    if (dev.width <= 900) {
      const shrunkH = Math.round(dev.height * 0.62);
      await page.setViewportSize({ width: dev.width, height: shrunkH });
      await page.waitForTimeout(150);
      await checkShell('after keyboard shrink');
      await page.setViewportSize({ width: dev.width, height: dev.height });
      await page.waitForTimeout(100);
      await checkShell('after restore');
    }

    // 6. Editor header, viewer tools and toolbar never clip off-screen at this width.
    await page.goto(`${origin}/${q}&file=main.tex`);
    await page.waitForSelector('.cm-content');
    const clipped = await page.evaluate(() => {
      const vw = innerWidth;
      const bad: string[] = [];
      for (const barSel of ['.toolbar', '.editor-pane .pane-head', '.viewer-tabs']) {
        const bar = document.querySelector(barSel);
        if (!bar || !bar.getClientRects().length || getComputedStyle(bar).visibility === 'hidden') continue;
        for (const el of bar.querySelectorAll<HTMLElement>('button, select, .tab')) {
          if (!el.getClientRects().length) continue;
          const r = el.getBoundingClientRect();
          if (r.left < -1 || r.right > vw + 1) bad.push(`${barSel} -> ${el.textContent.trim() || el.getAttribute('aria-label')} (${Math.round(r.left)}..${Math.round(r.right)} > ${vw})`);
        }
      }
      return bad;
    });
    assert.deepEqual(clipped, [], `${dev.name}: controls clipped off-screen: ${JSON.stringify(clipped)}`);
    await assertNoDocOverflow('no clipping');

    // 7. Menu keyboard navigation and focus restoration.
    if (dev.width <= 1200) {
      await page.focus(dev.width <= 900 ? '.mobile-more' : '.mobile-more');
      await page.keyboard.press('Enter');
      await page.waitForSelector('.menu');
      await page.keyboard.press('ArrowDown');
      const focused = await page.evaluate(() => document.activeElement?.closest('.menu')?.querySelector('button:focus')?.textContent);
      assert.ok(focused, `${dev.name}: ArrowDown did not move focus into the menu`);
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.menu').count(), 0, `${dev.name}: Escape did not close the menu`);
      const restored = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
      assert.equal(restored, 'More actions', `${dev.name}: focus should return to the More actions trigger`);
    }

    assert.deepEqual(pageErrors, [], `${dev.name} uncaught page errors`);
    console.log(`PASS ${dev.name}`);
    await ctx.close();
  }

  // 8. Project picker: header and data columns align pixel-for-pixel on desktop/tablet.
  for (const width of [820, 1024, 1280]) {
    const ctx = await browser.newContext({ viewport: { width, height: 800 } });
    const page = await ctx.newPage();
    await page.addInitScript(() => localStorage.setItem('texwerk-name', 'Mobile E2E'));
    await page.goto(`${origin}/`);
    await page.waitForSelector('button.picker-row');
    const align = await page.evaluate(() => {
      const head = document.querySelector('.picker-columns .picker-row')!;
      const data = document.querySelector('button.picker-row')!;
      const xs = (row: Element) => [...row.children]
        .filter((el) => getComputedStyle(el).display !== 'none')
        .map((el) => Math.round(el.getBoundingClientRect().left));
      const ha = document.querySelector('.picker-columns .picker-actions')!.getBoundingClientRect();
      const da = data.parentElement!.querySelector('.picker-actions')!.getBoundingClientRect();
      return { headXs: xs(head), dataXs: xs(data), headSlotX: Math.round(ha.x), dataSlotX: Math.round(da.x) };
    });
    assert.deepEqual(align.headXs, align.dataXs, `picker ${width}px: header columns do not align with rows: ${JSON.stringify(align)}`);
    assert.equal(align.headSlotX, align.dataSlotX, `picker ${width}px: action slot is misaligned with header`);
    await ctx.close();
  }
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
