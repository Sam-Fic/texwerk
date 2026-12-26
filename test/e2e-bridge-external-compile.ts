/**
 * End-to-end check of the local mirror bridge (texwerk-connect.mjs and .texwerk/tw)
 * against a server running in NeoSetzer mode (--external-compile):
 * - Unicode project names produce a readable default folder (not "-").
 * - Files mirror both ways live.
 * - `tw compile` waits for a host-published compile (auto policy), waits for
 *   delayed approval + failed build (ask policy) with exit code 1, and refuses
 *   cleanly when policy is deny — and AGENT.md tracks policy changes.
 *
 *   node test/e2e-bridge-external-compile.ts
 */
import { strict as assert } from 'node:assert';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import WebSocket from 'ws';
import { PDFDocument } from 'pdf-lib';

const freePort = await new Promise<number>((resolve, reject) => {
  const srv = createServer();
  srv.once('error', reject);
  srv.listen(0, '127.0.0.1', () => {
    const addr = srv.address();
    if (!addr || typeof addr === 'string') { reject(new Error('no port')); return; }
    srv.close(() => resolve(addr.port));
  });
});

const root = await mkdtemp(join(tmpdir(), 'tw-bridge-ext-srv-'));
const workDir = await mkdtemp(join(tmpdir(), 'tw-bridge-ext-work-'));
const token = 'test-control-token-0123456789abcdef';
const bridgePath = join(import.meta.dirname, '../dist/texwerk-connect.mjs');
assert.ok(existsSync(bridgePath), 'dist/texwerk-connect.mjs is built (npm run build)');

const server = spawn(process.execPath, [
  join(import.meta.dirname, '../src/server/main.ts'), root,
  '--port', String(freePort), '--host', '127.0.0.1',
  '--external-compile', '--control-token', token, '--compiler-label', 'NeoSetzer',
], { stdio: ['ignore', 'pipe', 'pipe'] });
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
const project = '桥接测试';
const q = `?project=${encodeURIComponent(project)}`;
const api = async (method: string, path: string, body?: unknown, auth = false) => {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (auth) headers.authorization = `Bearer ${token}`;
  const r = await fetch(`${origin}${path}${path.includes('?') ? '&' : '?'}project=${encodeURIComponent(project)}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${path}: ${j.error ?? JSON.stringify(j)}`);
  return j;
};

await api('POST', '/api/projects', { name: project, blank: true });
const put = await fetch(`${origin}/api/file${q}&path=main.tex`, { method: 'PUT', body: 'hello bridge\n' });
assert.ok(put.ok, `PUT main.tex failed: ${await put.text()}`);

const pdfDoc = await PDFDocument.create();
pdfDoc.addPage([200, 200]);
const pdfBase64 = Buffer.from(await pdfDoc.save()).toString('base64');

let delayBeforeDoneMs = 350;
let buildOk = true;
let approving = true;

// Simulated NeoSetzer host: listens for compile_request and publishes host builds.
const simWs = new WebSocket(`${origin}/ws?project=${encodeURIComponent(project)}&bridge=1&name=HostSim`);
simWs.on('message', (data, isBinary) => {
  if (isBinary) return;
  try {
    const msg = JSON.parse(String(data));
    if (msg.t !== 'compile_request' || !approving) return;
    void (async () => {
      const startedAt = Date.now();
      await api('POST', '/api/host/compile', { phase: 'running', mainFile: 'main.tex', by: 'NeoSetzer', startedAt }, true);
      await new Promise((r) => setTimeout(r, delayBeforeDoneMs));
      await api('POST', '/api/host/compile', {
        phase: 'done', ok: buildOk, startedAt, mainFile: 'main.tex', by: 'NeoSetzer',
        pdfBase64, log: 'simulated host log', output: 'simulated host output',
        issues: buildOk ? [] : [{ level: 'error', message: 'Simulated compile failure', file: 'main.tex', line: 1 }],
      }, true);
    })().catch((err) => console.error('host sim publish error:', err));
  } catch (err) {
    console.error('host sim error', err);
  }
});

let bridge: ChildProcess | null = null;
let failed = false;
let bridgeLog = '';
try {
  // Wait for 'hello', which the server sends only after project.addConn().
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('sim ws hello timeout')), 10_000);
    simWs.on('message', function onHello(data, isBinary) {
      if (isBinary) return;
      try {
        if (JSON.parse(String(data)).t === 'hello') {
          clearTimeout(timer);
          simWs.off('message', onHello);
          resolve();
        }
      } catch { /* ignore */ }
    });
    simWs.once('error', reject);
  });

  bridge = spawn(process.execPath, [bridgePath, `${origin}/?project=${encodeURIComponent(project)}&name=BridgeBot`], {
    cwd: workDir, stdio: ['ignore', 'pipe', 'pipe'],
  });
  bridge.stdout?.on('data', (d) => { bridgeLog += String(d); });
  bridge.stderr?.on('data', (d) => { bridgeLog += String(d); });

  const mirrorDir = join(workDir, '桥接测试');
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    if (existsSync(join(mirrorDir, '.texwerk', 'tw')) && bridgeLog.includes('in sync:')) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.ok(bridgeLog.includes('in sync:'), `mirror reached sync (folder not "-")\n${bridgeLog}`);
  assert.ok(!existsSync(join(workDir, '-')), 'default folder must never collapse to "-"');
  assert.equal(await readFile(join(mirrorDir, 'main.tex'), 'utf8'), 'hello bridge\n');

  // Live two-way file sync.
  await writeFile(join(mirrorDir, 'agent-note.tex'), 'from agent');
  let uploaded = false;
  for (let i = 0; i < 40 && !uploaded; i++) {
    const r = await fetch(`${origin}/raw/${encodeURIComponent(project)}/agent-note.tex`);
    uploaded = r.ok && (await r.text()) === 'from agent';
    if (!uploaded) await new Promise((r) => setTimeout(r, 200));
  }
  assert.ok(uploaded, 'agent file created in mirror uploaded to server');

  // Must be async spawn (never spawnSync): the simulated host lives on this
  // same Node event loop and must stay free to serve WS events and fetch.
  const tw = (args: string[]) => new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(process.execPath, [join(mirrorDir, '.texwerk', 'tw'), ...args], { cwd: mirrorDir });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += String(d); });
    child.stderr.on('data', (d) => { stderr += String(d); });
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`tw timed out: ${stdout}\n${stderr}`)); }, 30_000);
    child.once('exit', (code) => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
    child.once('error', (err) => { clearTimeout(timer); reject(err); });
  });

  // 1. auto policy: waits for real host build and prints result.
  await api('POST', '/api/host/policy', { webCompile: 'auto' }, true);
  delayBeforeDoneMs = 1200;
  buildOk = true;
  const autoRes = await tw(['compile', '--timeout', '20']);
  assert.equal(autoRes.code, 0, `auto compile exit 0\n${autoRes.stdout}\n${autoRes.stderr}`);
  assert.ok(autoRes.stdout.includes('OK — main.tex'), `auto compile shows fresh result:\n${autoRes.stdout}`);

  // 2. ask policy: blocks through approval delay and reports host compile failure (exit 1).
  await api('POST', '/api/host/policy', { webCompile: 'ask' }, true);
  delayBeforeDoneMs = 2500;
  buildOk = false;
  const t0 = Date.now();
  const askRes = await tw(['compile', '--timeout', '20']);
  const elapsed = Date.now() - t0;
  assert.ok(elapsed >= 2000, `ask compile must wait for the delayed host build, waited ${elapsed}ms`);
  assert.equal(askRes.code, 1, `failed host compile exits 1\n${askRes.stdout}`);
  assert.ok(askRes.stdout.includes('Simulated compile failure'), `ask compile prints new host errors:\n${askRes.stdout}`);

  // 3. deny policy: refuses immediately and AGENT.md reflects the new policy.
  buildOk = true;
  await api('POST', '/api/host/policy', { webCompile: 'deny' }, true);
  const denyRes = await tw(['compile', '--timeout', '20']);
  assert.equal(denyRes.code, 1, `deny compile exits 1: ${denyRes.stdout}`);
  assert.ok(denyRes.stderr.includes('Compile refused'), `deny stderr explains refusal: ${denyRes.stderr}`);

  const docDeadline = Date.now() + 8000;
  let guide = '';
  while (Date.now() < docDeadline) {
    guide = await readFile(join(mirrorDir, '.texwerk', 'AGENT.md'), 'utf8');
    if (guide.includes('disabled')) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.ok(guide.includes('disabled') && guide.includes('NeoSetzer'), 'AGENT.md updated with external deny policy');

  console.log('e2e-bridge-external-compile: all assertions passed');
} catch (err) {
  failed = true;
  console.error(err);
  console.error('--- bridge log ---\n' + bridgeLog);
  try {
    const c = await fetch(`${origin}/api/compile${q}`).then((r) => r.json());
    console.error('server compile summary:', JSON.stringify(c.compile));
  } catch { /* ignore */ }
} finally {
  simWs.close();
  if (bridge && bridge.exitCode === null) {
    bridge.kill('SIGTERM');
    await new Promise((resolve) => {
      const t = setTimeout(resolve, 5000);
      bridge!.once('exit', () => { clearTimeout(t); resolve(null); });
    });
  }
  await browserCleanup(server);
  for (const dir of [root, workDir]) {
    for (let i = 0; i < 5; i++) {
      try { await rm(dir, { recursive: true, force: true }); break; } catch { await new Promise((r) => setTimeout(r, 200)); }
    }
  }
}
process.exit(failed ? 1 : 0);

async function browserCleanup(proc: ChildProcess): Promise<void> {
  if (proc.exitCode !== null) return;
  const exited = new Promise((resolve) => proc.once('exit', resolve));
  proc.kill();
  await exited;
}
