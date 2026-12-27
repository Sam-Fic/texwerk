/**
 * End-to-end check of the collapsible Files sidebar in a real browser:
 * collapse button in the Files pane head, Files toggle button in the toolbar,
 * Ctrl+B shortcut, custom width preserved across collapse/expand, persistence
 * across reload, and full-width history view while collapsed.
 *
 *   node test/e2e-tree-collapse.ts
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

const root = await mkdtemp(join(tmpdir(), 'tw-tree-e2e-'));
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
const project = `tree-e2e-${Date.now().toString(36)}`;
const q = `?project=${encodeURIComponent(project)}`;
const api = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${origin}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${path}: ${j.error ?? JSON.stringify(j)}`);
  return j;
};

await api('POST', '/api/projects', { name: project, blank: true });
const put = await fetch(`${origin}/api/file${q}&path=main.tex`, { method: 'PUT', body: '\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}\n' });
if (!put.ok) throw new Error(`PUT main.tex failed: ${await put.text()}`);
await api('POST', `/api/settings${q}`, { mainFile: 'main.tex', autoCompile: false });

const executablePath = process.env.CHROMIUM
  ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : '/usr/bin/google-chrome');
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
let failed = false;
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => localStorage.setItem('texwerk-name', 'Tree E2E'));
  await page.goto(`${origin}/${q}&file=main.tex`);
  await page.waitForSelector('.tree-row');

  const boxes = () => page.evaluate(() => {
    const body = document.querySelector('.body')!.getBoundingClientRect();
    const tree = document.querySelector('.tree-pane')!.getBoundingClientRect();
    const editor = document.querySelector('.body > .pane:not(.tree-pane)')!.getBoundingClientRect();
    return { bodyLeft: body.left, treeW: tree.width, editorX: editor.left - body.left };
  });

  const initial = await boxes();
  assert.ok(initial.treeW >= 200, `expected visible tree initially, got ${initial.treeW}`);

  // Resize the tree to 300px via --tree-w so we verify the width survives collapse.
  await page.evaluate(() => document.querySelector('.body')!.setAttribute('style', '--tree-w: 300px'));

  // 1. Collapse via the pane-head « button.
  await page.click('.tree-collapse-btn');
  let b = await boxes();
  assert.equal(b.treeW, 0, `tree should have zero width when collapsed, got ${b.treeW}`);
  assert.ok(b.editorX <= 1, `editor should start at body's left edge, got ${b.editorX}`);

  // 2. Expand via the toolbar Files button; custom width is restored.
  await page.click('.toolbar .tree-toggle');
  b = await boxes();
  assert.equal(b.treeW, 300, `tree width should return to 300px, got ${b.treeW}`);

  // 3. Ctrl+B collapses and persists across reload.
  await page.keyboard.press('Control+b');
  assert.equal((await boxes()).treeW, 0, 'Ctrl+B should collapse the tree');
  await page.reload();
  await page.waitForSelector('.body.tree-collapsed');
  assert.equal((await boxes()).treeW, 0, 'collapsed state should persist after reload');
  assert.equal(await page.getAttribute('.toolbar .tree-toggle', 'aria-pressed'), 'false');

  // 4. History view while collapsed spans the full body width.
  await page.click('button:has-text("History")');
  await page.waitForSelector('.history');
  const histBox = (await page.locator('.history').boundingBox())!;
  const bodyBox = (await page.locator('.body').boundingBox())!;
  assert.ok(histBox.width > 1350, `history should span full width while tree collapsed, got ${histBox.width}`);
  assert.ok(Math.abs(histBox.height - bodyBox.height) < 2, `history should fill body height while tree collapsed, got ${histBox.height} vs ${bodyBox.height}`);
  await page.click('button:has-text("History")');

  // 5. Expand again via Ctrl+B.
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+b');
  assert.ok((await boxes()).treeW >= 200, 'Ctrl+B from the editor should re-expand the tree');

  console.log('e2e-tree-collapse: all assertions passed');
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
