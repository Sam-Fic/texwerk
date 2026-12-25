/**
 * End-to-end check that CJK PDFs (XeLaTeX / ctex Fandol CID Type 0C subsets)
 * render Chinese glyphs in the browser PDF viewer.
 *
 * Regression: viewer.ts used to call pdfjs.getDocument without cMapUrl and the
 * Vite build never copied pdfjs-dist/cmaps into dist/client. PDF.js then failed
 * font translation with `Ensure that the cMapUrl API parameter is provided`
 * and dropped all Chinese text while English/digits rendered fine.
 *
 * Self-contained: compiles a tiny fandol PDF with local xelatex, serves a
 * throwaway project via --external-compile, pushes the PDF through
 * /api/host/compile, and opens the real client in headless Chromium.
 *
 *   node test/e2e-pdf-cjk.ts
 *
 * Set CHROMIUM=/path/to/chrome to override the browser binary.
 */
import { strict as assert } from 'node:assert';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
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

const tmp = await mkdtemp(join(tmpdir(), 'tw-cjk-e2e-'));
const projectDir = join(tmp, 'cjkproj');
await mkdir(projectDir, { recursive: true });
const tex = '\\documentclass[12pt,fontset=fandol]{ctexart}\n\\pagestyle{empty}\n\\begin{document}\n{\\Huge 中文渲染验证}\\par\\vspace{12pt}{\\Huge 第二行中文测试}\\par\\vspace{12pt}{\\Large 基于视觉语言交互的无人机与机器狗协同导航方法研究}\n\\end{document}\n';
await writeFile(join(projectDir, 'main.tex'), tex);

const texRun = spawnSync('xelatex', ['-interaction=nonstopmode', '-halt-on-error', 'main.tex'], {
  cwd: projectDir,
  encoding: 'utf8',
  timeout: 60_000,
});
if (texRun.status !== 0) {
  console.error(texRun.stdout?.slice(-1500), texRun.stderr?.slice(-1500));
  throw new Error('xelatex failed to build CJK fixture');
}
const pdfB64 = readFileSync(join(projectDir, 'main.pdf')).toString('base64');

const token = 'cjk-e2e-token';
const server = spawn(process.execPath, [
  join(import.meta.dirname, '../src/server/main.ts'),
  tmp, '--port', String(freePort), '--host', '127.0.0.1',
  '--external-compile', '--control-token', token,
], { stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stderr.on('data', (d) => { serverLog += String(d); });

const origin = `http://127.0.0.1:${freePort}`;
const q = '?project=cjkproj';
const executablePath = process.env.CHROMIUM ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : '/usr/bin/google-chrome');
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
let failed = false;
try {
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`${origin}/api/me`); if (r.ok) break; } catch { /* boot */ }
    await new Promise((r) => setTimeout(r, 100));
    if (i === 99) throw new Error(`server did not start: ${serverLog}`);
  }

  // 1. CMap binary must be served as a file, not the SPA index.html fallback.
  const bcmap = await fetch(`${origin}/cmaps/UniGB-UCS2-H.bcmap`);
  assert.equal(bcmap.status, 200, '/cmaps/UniGB-UCS2-H.bcmap must be 200');
  assert.ok(!(bcmap.headers.get('content-type') ?? '').includes('text/html'), 'bcmap fell back to index.html');
  const bcmapBuf = new Uint8Array(await bcmap.arrayBuffer());
  assert.ok(bcmapBuf.length > 1000, 'bcmap file looks truncated');

  // 2. Push host-compiled PDF and load it in the real web client.
  const push = await fetch(`${origin}/api/host/compile${q}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ phase: 'done', ok: true, mainFile: 'main.tex', pdfBase64: pdfB64 }),
  });
  assert.equal(push.status, 200, await push.text());

  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const fontWarnings: string[] = [];
  page.on('console', (m) => {
    const t = m.text();
    if (/cMapUrl|translateFont failed|Error during font loading/.test(t)) fontWarnings.push(t);
  });
  await page.goto(`${origin}/${q}&name=CjkTester`);
  const canvasSel = '.pdf-page canvas';
  await page.waitForSelector(canvasSel, { timeout: 20_000 });
  await page.waitForTimeout(1500);

  const stats = await page.evaluate((sel) => {
    const c = document.querySelector(sel) as HTMLCanvasElement;
    const ctx = c.getContext('2d')!;
    const data = ctx.getImageData(0, 0, c.width, c.height).data;
    let ink = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] < 200 || data[i + 1] < 200 || data[i + 2] < 200) ink++;
    }
    const text = document.body.textContent ?? '';
    return { width: c.width, height: c.height, ink, hasHan: /中文渲染验证/.test(text) };
  }, canvasSel);

  assert.deepEqual(fontWarnings, [], `unexpected font warnings: ${fontWarnings.join(' | ')}`);
  assert.ok(stats.ink > 2000, `page canvas suspiciously blank: ${JSON.stringify(stats)}`);
  console.log(`CJK PDF E2E OK: canvas ${stats.width}x${stats.height}, ink pixels=${stats.ink}, hanInTextLayer=${stats.hasHan}`);
} catch (err) {
  failed = true;
  console.error(err);
  if (serverLog) console.error('SERVER LOG:', serverLog.slice(-2000));
} finally {
  await browser.close();
  server.kill('SIGKILL');
  await new Promise<void>((resolve) => server.once('exit', () => resolve()));
  await rm(tmp, { recursive: true, force: true });
  if (failed) process.exit(1);
}
