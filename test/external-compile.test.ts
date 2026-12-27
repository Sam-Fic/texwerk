import { strict as assert } from 'node:assert';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import WebSocket from 'ws';
import { startServer } from '../src/server/server.ts';

/**
 * NeoSetzer fork: host-managed (external) compilation tests.
 * Uses a decoy `latexmk` at the front of PATH that writes a marker file and
 * exits non-zero — proving TeXWerk never spawns its own compiler.
 */
test('externalCompile: host publishes PDF, browsers cannot trigger latexmk, policy respected', async () => {
  const root = await mkdtemp(join(tmpdir(), 'texwerk-ext-'));
  const projDir = join(root, 'Paper');
  await mkdir(projDir, { recursive: true });
  await writeFile(join(projDir, 'main.tex'), 'hello host\n');
  const binDir = join(root, 'bin');
  await mkdir(binDir, { recursive: true });
  const marker = join(root, 'latexmk-was-called');
  const fakeLatexmk = join(binDir, 'latexmk');
  await writeFile(fakeLatexmk, `#!/bin/sh\ntouch "${marker}"\necho "fake latexmk ran"\nexit 99\n`);
  await chmod(fakeLatexmk, 0o755);
  const oldPath = process.env.PATH;
  process.env.PATH = `${binDir}:${oldPath}`;

  const port = 24000 + Math.floor(Math.random() * 20000);
  const token = 'test-secret-token-1234567890';
  const server = await startServer({
    rootDir: root, clientDir: null, bridgeFile: null, port, host: '127.0.0.1', access: null,
    externalCompile: true, controlToken: token, compilerLabel: 'NeoSetzer (PhiTeX)',
  });
  const base = `http://127.0.0.1:${port}`;
  const until = async (what: string, check: () => boolean, ms = 5000) => {
    const start = Date.now();
    while (!check()) {
      if (Date.now() - start > ms) throw new Error(`timed out: ${what}`);
      await new Promise((r) => setTimeout(r, 20));
    }
  };

  let ws: WebSocket | null = null;
  try {
    // 1. Browser hello carries hostControl and autoCompile=false; /api/settings cannot enable engine/autoCompile.
    const settingsRes = await fetch(`${base}/api/settings?project=Paper&name=WebUser`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ autoCompile: true, engine: 'xelatex' }),
    });
    assert.equal(settingsRes.status, 200);
    const sj = (await settingsRes.json()) as { settings: { autoCompile: boolean; engine: string } };
    assert.equal(sj.settings.autoCompile, false);
    assert.equal(sj.settings.engine, 'pdflatex');

    // 2. /api/host/* rejects missing/wrong token.
    assert.equal((await fetch(`${base}/api/host/compile?project=Paper`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
    })).status, 403);
    assert.equal((await fetch(`${base}/api/host/policy?project=Paper`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer wrong' },
      body: JSON.stringify({ webCompile: 'auto' }),
    })).status, 403);

    // 3. Browser WS sees compile_request on policy=auto; TeXWerk never calls latexmk.
    const wsEvents: Record<string, unknown>[] = [];
    ws = new WebSocket(`ws://127.0.0.1:${port}/ws?project=Paper&name=WebUser`);
    ws.on('message', (data, isBinary) => {
      if (!isBinary) wsEvents.push(JSON.parse(String(data)) as Record<string, unknown>);
    });
    await until('ws hello', () => wsEvents.some((e) => e.t === 'hello'));
    const hello = wsEvents.find((e) => e.t === 'hello') as { settings: { autoCompile: boolean }; hostControl?: { externalCompile: boolean } };
    assert.equal(hello.settings.autoCompile, false);
    assert.equal(hello.hostControl?.externalCompile, true);

    const webCompileRes = await fetch(`${base}/api/compile?project=Paper&name=WebUser`, { method: 'POST' });
    assert.equal(webCompileRes.status, 200);
    const wc = (await webCompileRes.json()) as { accepted: boolean; external: boolean };
    assert.equal(wc.accepted, true);
    assert.equal(wc.external, true);
    await until('compile_request broadcast', () => wsEvents.some((e) => e.t === 'compile_request'));
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(existsSync(marker), false, 'fake latexmk must never be executed');

    // Policy deny: /api/compile reports accepted=false and emits no compile_request.
    const prevReqCount = wsEvents.filter((e) => e.t === 'compile_request').length;
    await fetch(`${base}/api/host/policy?project=Paper`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ webCompile: 'deny' }),
    });
    await until('host_control broadcast', () => wsEvents.some((e) => e.t === 'host_control'));
    const denyRes = await fetch(`${base}/api/compile?project=Paper&name=WebUser`, { method: 'POST' });
    assert.equal(((await denyRes.json()) as { accepted: boolean }).accepted, false);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(wsEvents.filter((e) => e.t === 'compile_request').length, prevReqCount);

    // 4. Host publishes running + done (with PDF and log); browser can download the exact PDF.
    const pdfSrc = join(root, 'host-built.pdf');
    const pdfBytes = Buffer.from('%PDF-1.4\n%NeoSetzer host PDF bytes\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n');
    await writeFile(pdfSrc, pdfBytes);
    await fetch(`${base}/api/host/compile?project=Paper`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ phase: 'running', mainFile: 'main.tex', startedAt: Date.now() }),
    });
    await until('running compile broadcast', () => wsEvents.some((e) => e.t === 'compile' && (e.compile as { state: string }).state === 'running'));
    const doneRes = await fetch(`${base}/api/host/compile?project=Paper`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({
        phase: 'done', ok: true, mainFile: 'main.tex', pdfPath: pdfSrc,
        issues: [{ level: 'warning', file: 'main.tex', line: 3, message: 'sample warning' }],
        log: 'tex log from host', output: 'NeoSetzer build output',
      }),
    });
    assert.equal(doneRes.status, 200);
    const dj = (await doneRes.json()) as { compile: { state: string; ok: boolean; hasPdf: boolean; rev: number; issues: unknown[] } };
    assert.equal(dj.compile.state, 'done');
    assert.equal(dj.compile.ok, true);
    assert.equal(dj.compile.hasPdf, true);
    assert.equal(dj.compile.issues.length, 1);

    const pdfGet = await fetch(`${base}/pdf/Paper/output.pdf?name=WebUser`);
    assert.equal(pdfGet.status, 200);
    assert.deepEqual(Buffer.from(await pdfGet.arrayBuffer()), pdfBytes);

    // Clean rebuild via /api/compile?clean=1 must NOT wipe the published PDF.
    await fetch(`${base}/api/compile?project=Paper&clean=1&name=WebUser`, { method: 'POST' });
    const pdfAfterClean = await fetch(`${base}/pdf/Paper/output.pdf?name=WebUser`);
    assert.equal(pdfAfterClean.status, 200);
    assert.deepEqual(Buffer.from(await pdfAfterClean.arrayBuffer()), pdfBytes);
    assert.equal(existsSync(marker), false);

    // Saved compile snapshot exists for restart restore.
    assert.equal(existsSync(join(projDir, '.texwerk', 'build', 'texwerk-compile.json')), true);
    const saved = JSON.parse(await readFile(join(projDir, '.texwerk', 'build', 'texwerk-compile.json'), 'utf8')) as { ok: boolean; pdf: string };
    assert.equal(saved.ok, true);
    assert.equal(existsSync(saved.pdf), true);
  } finally {
    process.env.PATH = oldPath;
    ws?.close();
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('externalCompile: /api/compile also forwards compile requests to host bridge /compile-request (incl. non-primary projects)', async () => {
  const { createServer } = await import('node:http');
  const root = await mkdtemp(join(tmpdir(), 'texwerk-ext-hook-'));
  for (const id of ['MainProj', 'SecondProj']) {
    const dir = join(root, id);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'main.tex'), `hello ${id}\n`);
  }
  const hooks: { project?: string; id?: string; by?: string; clean?: boolean; auth?: string }[] = [];
  const hookServer = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url === '/compile-request') {
        hooks.push({ ...JSON.parse(raw || '{}'), auth: req.headers.authorization });
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  await new Promise<void>((resolve) => hookServer.listen(0, '127.0.0.1', resolve));
  const hookAddr = hookServer.address();
  const hookPort = typeof hookAddr === 'object' && hookAddr ? hookAddr.port : 0;
  const token = 'hook-test-token-abcdef0123456789';
  const port = 24000 + Math.floor(Math.random() * 20000);
  const server = await startServer({
    rootDir: root, clientDir: null, bridgeFile: null, port, host: '127.0.0.1', access: null,
    externalCompile: true, controlToken: token, compilerLabel: 'NeoSetzer',
    agentBridgeUrl: `http://127.0.0.1:${hookPort}`, agentBridgeToken: token,
  });
  const base = `http://127.0.0.1:${port}`;
  try {
    const r1 = await fetch(`${base}/api/compile?project=SecondProj&name=WebUser`, { method: 'POST' });
    assert.equal(r1.status, 200);
    const j1 = (await r1.json()) as { accepted: boolean; id: string };
    assert.equal(j1.accepted, true);
    assert.equal(hooks.length, 1);
    assert.equal(hooks[0].project, 'SecondProj');
    assert.equal(hooks[0].id, j1.id);
    assert.equal(hooks[0].by, 'WebUser');
    assert.equal(hooks[0].auth, `Bearer ${token}`);

    await fetch(`${base}/api/host/policy?project=SecondProj`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ webCompile: 'deny' }),
    });
    const r2 = await fetch(`${base}/api/compile?project=SecondProj&name=WebUser`, { method: 'POST' });
    assert.equal(((await r2.json()) as { accepted: boolean }).accepted, false);
    assert.equal(hooks.length, 1, 'denied policy must not call host bridge');
  } finally {
    await server.close();
    await new Promise<void>((resolve) => hookServer.close(() => resolve()));
    await rm(root, { recursive: true, force: true });
  }
});
