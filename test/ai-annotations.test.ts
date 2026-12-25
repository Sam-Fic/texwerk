import { strict as assert } from 'node:assert';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { startServer } from '../src/server/server.ts';
import type { AiAnnotationItem } from '../src/shared/aiAnnotations.ts';

/**
 * NeoSetzer fork: AI annotations REST API + Y.Doc anchoring + permissions.
 */
test('ai-annotations API: CRUD, relative anchors, validation and view-only send guard', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'texwerk-ai-ann-'));
  const dir = join(root, 'Shared');
  await mkdir(join(dir, '.texwerk'), { recursive: true });
  await writeFile(join(dir, 'main.tex'), '\\section{Intro}\nHello world!\nSecond line\n');
  await writeFile(join(dir, '.texwerk', 'access.json'), JSON.stringify({
    owner: 'admin@example.com', visibility: 'private',
    sharedWith: [{ login: 'ann@example.com', role: 'view' }],
  }));
  const port = 41000 + Math.floor(Math.random() * 12000);
  const s = await startServer({
    rootDir: root, clientDir: null, bridgeFile: null, port, host: '127.0.0.1',
    access: { admin: 'admin@example.com' },
  });
  t.after(async () => { await s.close(); await rm(root, { recursive: true, force: true }); });

  const origin = `http://127.0.0.1:${port}`;
  const admin = { 'content-type': 'application/json', 'tailscale-user-login': 'admin@example.com' };
  const viewer = { 'content-type': 'application/json', 'tailscale-user-login': 'ann@example.com' };
  const post = async (body: unknown, headers = admin) =>
    fetch(`${origin}/api/ai-annotations?project=Shared`, { method: 'POST', headers, body: JSON.stringify(body) });
  const list = async (headers = admin) => {
    const r = await fetch(`${origin}/api/ai-annotations?project=Shared`, { headers });
    assert.equal(r.status, 200);
    return (await r.json()) as { annotations: AiAnnotationItem[] };
  };

  const full = '\\section{Intro}\nHello world!\nSecond line\n';
  const from = full.indexOf('world');
  const to = from + 'world'.length;

  // 1. Create by edit-role user.
  const created = await post({ op: 'create', path: 'main.tex', from, to, comment: 'Capitalize', preset: 'improve-writing' });
  if (created.status !== 200) assert.fail(`create failed ${created.status}: ${await created.text()}`);
  const { id } = (await created.json()) as { id: string };
  assert.ok(id);

  let items = (await list()).annotations;
  assert.equal(items.length, 1);
  assert.equal(items[0].id, id);
  assert.equal(items[0].from, from);
  assert.equal(items[0].to, to);
  assert.equal(items[0].quote, 'world');
  assert.equal(items[0].line, 2);
  assert.equal(items[0].endLine, 2);
  assert.equal(items[0].comment, 'Capitalize');
  assert.equal(items[0].preset, 'improve-writing');
  assert.equal(items[0].sent, false);

  // 2. Relative anchor follows edits inserted above it (persisted file write).
  await fetch(`${origin}/api/file?project=Shared&path=main.tex`, {
    method: 'PUT', headers: admin, body: '% new top line\n' + full,
  });
  // Allow the server's file watcher / write transaction to apply.
  await new Promise((r) => setTimeout(r, 200));
  items = (await list()).annotations;
  assert.equal(items[0].from, from + '% new top line\n'.length, 'offset shifted by prefix length');
  assert.equal(items[0].quote, 'world');
  assert.equal(items[0].line, 3);

  // 3. Viewer may draft and update AI annotations, but cannot send to the host agent.
  const vCreate = await post({ op: 'create', path: 'main.tex', from: 0, to: 7, comment: 'Check section title' }, viewer);
  if (vCreate.status !== 200) assert.fail(`viewer create failed ${vCreate.status}: ${await vCreate.text()}`);
  const vId = (await vCreate.json() as { id: string }).id;
  const vUpd = await post({ op: 'update', id: vId, preset: 'fix-latex', sent: true }, viewer);
  assert.equal(vUpd.status, 200);
  assert.equal((await post({ op: 'send', id }, viewer)).status, 403);
  assert.equal((await post({ op: 'send_all' }, viewer)).status, 403);

  // 4. Owner send / send_all write command meta without error.
  assert.equal((await post({ op: 'send', ids: [id, vId] })).status, 200);
  assert.equal((await post({ op: 'send_all' })).status, 200);

  // 5. Validation errors: empty instruction without preset, bad path, bad range, unknown id.
  assert.equal((await post({ op: 'create', path: 'main.tex', from: 0, to: 5, comment: '   ', preset: null })).status, 400);
  assert.equal((await post({ op: 'create', path: '../outside.tex', from: 0, to: 5, comment: 'x' })).status, 400);
  assert.equal((await post({ op: 'create', path: 'missing.tex', from: 0, to: 5, comment: 'x' })).status, 400);
  assert.equal((await post({ op: 'create', path: 'main.tex', from: 4, to: 4, comment: 'x' })).status, 400);
  assert.equal((await post({ op: 'update', id: 'does-not-exist', comment: 'x' })).status, 400);

  // 6. Restore (sent -> false) and delete round-trip.
  assert.equal((await post({ op: 'update', id: vId, sent: false }, viewer)).status, 200);
  assert.equal((await list()).annotations.find((a) => a.id === vId)?.sent, false);
  assert.equal((await post({ op: 'delete', id: vId }, viewer)).status, 200);
  assert.equal((await list()).annotations.some((a) => a.id === vId), false);
});
