/**
 * Undo / redo buttons end-to-end, in a real browser:
 * - the editor header carries Undo and Redo buttons, greyed out until there
 *   is something to undo;
 * - typing enables Undo; pressing it takes the typing back, and Redo puts it
 *   back again;
 * - the keyboard shortcut still works;
 * - on a phone the buttons are big enough to tap and a tap undoes without
 *   taking the focus (and the on-screen keyboard) away from the editor.
 *
 *   node test/e2e-undo-redo.ts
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
import { chromium, type Page } from 'playwright-core';

const freePort = await new Promise<number>((resolve, reject) => {
  const srv = createServer();
  srv.once('error', reject);
  srv.listen(0, '127.0.0.1', () => {
    const addr = srv.address();
    if (!addr || typeof addr === 'string') { reject(new Error('no port')); return; }
    srv.close(() => resolve(addr.port));
  });
});

const root = await mkdtemp(join(tmpdir(), 'tw-undo-e2e-'));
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
const project = `undo-e2e-${Date.now().toString(36)}`;
const q = `?project=${encodeURIComponent(project)}`;
const api = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${origin}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${path}: ${j.error ?? JSON.stringify(j)}`);
  return j;
};

await api('POST', '/api/projects', { name: project, blank: true });
const put = await fetch(`${origin}/api/file${q}&path=${encodeURIComponent('main.tex')}`, { method: 'PUT', body: 'Hello world\n' });
if (!put.ok) throw new Error(`PUT main.tex failed: ${await put.text()}`);
await api('POST', `/api/settings${q}`, { mainFile: 'main.tex', autoCompile: false });

const executablePath = process.env.CHROMIUM
  ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : '/usr/bin/google-chrome');
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
let failed = false;
async function check(name: string, fn: () => Promise<void>): Promise<void> {
  try { await fn(); console.log(`ok   ${name}`); } catch (e) { failed = true; console.log(`FAIL ${name}\n${(e as Error).message}`); }
}

/** The text the editor shows. */
const editorText = (page: Page) => page.locator('.cm-content').innerText();
const undoButton = (page: Page) => page.locator('.editor-pane .pane-head button[aria-label="Undo"]');
const redoButton = (page: Page) => page.locator('.editor-pane .pane-head button[aria-label="Redo"]');
const disabled = (page: Page, sel: ReturnType<typeof undoButton>) => sel.evaluate((el) => (el as HTMLButtonElement).disabled);

/** Open the project in the editor; retry once if the server is slow to answer. */
async function openEditor(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.goto(`${origin}/${q}&file=main.tex`);
    try {
      await page.waitForSelector('.cm-content', { timeout: 15_000 });
      return;
    } catch { /* not up yet: try again */ }
  }
  throw new Error('the editor did not open');
}

try {
  // ---------------------------------------------------------- desktop
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  await page.addInitScript(() => localStorage.setItem('texwerk-name', 'Undo E2E'));
  await openEditor(page);

  await check('the editor header has Undo and Redo buttons, greyed out at first', async () => {
    await undoButton(page).waitFor({ state: 'visible' });
    await redoButton(page).waitFor({ state: 'visible' });
    assert.ok(await disabled(page, undoButton(page)), 'Undo should be disabled before anything is typed');
    assert.ok(await disabled(page, redoButton(page)), 'Redo should be disabled before anything is typed');
  });

  await check('typing enables Undo', async () => {
    await page.locator('.cm-line').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type('XYZ', { delay: 20 });
    await page.waitForFunction(() => {
      const b = document.querySelector<HTMLButtonElement>('.editor-pane .pane-head button[aria-label="Undo"]');
      return b !== null && !b.disabled;
    }, undefined, { timeout: 5000 });
    assert.match(await editorText(page), /Hello worldXYZ/);
  });

  await check('the Undo button takes the typing back, Redo brings it back', async () => {
    await undoButton(page).click();
    await page.waitForFunction(() => !document.querySelector('.cm-content')!.textContent!.includes('XYZ'), undefined, { timeout: 5000 });
    assert.doesNotMatch(await editorText(page), /XYZ/, 'Undo should remove the typed text');
    await page.waitForFunction(() => {
      const b = document.querySelector<HTMLButtonElement>('.editor-pane .pane-head button[aria-label="Redo"]');
      return b !== null && !b.disabled;
    }, undefined, { timeout: 5000 });
    await redoButton(page).click();
    await page.waitForFunction(() => document.querySelector('.cm-content')!.textContent!.includes('XYZ'), undefined, { timeout: 5000 });
    assert.match(await editorText(page), /Hello worldXYZ/, 'Redo should bring the text back');
  });

  await check('Ctrl+Z still undoes, and the buttons follow', async () => {
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !document.querySelector('.cm-content')!.textContent!.includes('XYZ'), undefined, { timeout: 5000 });
    assert.doesNotMatch(await editorText(page), /XYZ/);
    await page.waitForFunction(() => {
      const b = document.querySelector<HTMLButtonElement>('.editor-pane .pane-head button[aria-label="Redo"]');
      return b !== null && !b.disabled;
    }, undefined, { timeout: 5000 });
  });

  await check('Enter on the Undo button undoes too', async () => {
    await page.locator('.cm-line').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type('QQQ', { delay: 20 });
    await page.waitForFunction(() => {
      const b = document.querySelector<HTMLButtonElement>('.editor-pane .pane-head button[aria-label="Undo"]');
      return b !== null && !b.disabled;
    }, undefined, { timeout: 5000 });
    await undoButton(page).focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('.cm-content')!.textContent!.includes('QQQ'), undefined, { timeout: 5000 });
    assert.doesNotMatch(await editorText(page), /QQQ/, 'Enter on the button should undo');
  });

  await check('no page errors', async () => {
    assert.deepEqual(pageErrors, []);
  });
  await ctx.close();

  // ----------------------------------------------------------- phone
  const phone = await browser.newContext({
    viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
  });
  const mp = await phone.newPage();
  const phoneErrors: string[] = [];
  mp.on('pageerror', (e) => phoneErrors.push(String(e)));
  await mp.addInitScript(() => localStorage.setItem('texwerk-name', 'Undo E2E'));
  await openEditor(mp);

  await check('on a phone the buttons are big enough to tap', async () => {
    const box = (await undoButton(mp).boundingBox())!;
    assert.ok(box.width >= 36 && box.height >= 36, `Undo button should be at least 36x36, got ${JSON.stringify(box)}`);
    const vw = mp.viewportSize()!.width;
    assert.ok(box.x >= 0 && box.x + box.width <= vw, `Undo button off-screen: ${JSON.stringify(box)}`);
  });

  await check('a tap on Undo undoes one step, and the editor keeps the focus', async () => {
    await mp.locator('.cm-line').first().click();
    await mp.keyboard.press('End');
    await mp.keyboard.type('AAA', { delay: 20 });
    // Long enough for the two edits to be separate undo steps (Yjs merges
    // edits typed within half a second).
    await mp.waitForTimeout(900);
    await mp.keyboard.type('BBB', { delay: 20 });
    await mp.waitForFunction(() => {
      const b = document.querySelector<HTMLButtonElement>('.editor-pane .pane-head button[aria-label="Undo"]');
      return b !== null && !b.disabled;
    }, undefined, { timeout: 5000 });
    assert.match(await editorText(mp), /Hello worldAAABBB/);
    await undoButton(mp).tap();
    await mp.waitForFunction(() => !document.querySelector('.cm-content')!.textContent!.includes('BBB'), undefined, { timeout: 5000 });
    assert.match(await editorText(mp), /Hello worldAAA/, 'one tap should undo the last edit only');
    assert.doesNotMatch(await editorText(mp), /BBB/);
    const focused = await mp.evaluate(() => !!document.activeElement?.closest('.cm-content'));
    assert.ok(focused, 'the editor should keep the focus after a tap (the phone keyboard stays open)');
    await undoButton(mp).tap();
    await mp.waitForFunction(() => !document.querySelector('.cm-content')!.textContent!.includes('AAA'), undefined, { timeout: 5000 });
    assert.doesNotMatch(await editorText(mp), /AAA/, 'a second tap should undo the step before it');
  });

  await check('no page errors on the phone', async () => {
    assert.deepEqual(phoneErrors, []);
  });
  await phone.close();
} finally {
  await browser.close();
  const exited = new Promise((resolve) => server.once('exit', resolve));
  server.kill();
  await exited;
  for (let i = 0; i < 5; i++) {
    try { await rm(root, { recursive: true, force: true }); break; } catch { await new Promise((r) => setTimeout(r, 200)); }
  }
}

if (failed) process.exit(1);
