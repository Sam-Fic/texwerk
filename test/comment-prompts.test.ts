import { strict as assert } from 'node:assert';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { startServer } from '../src/server/server.ts';
import type { CommentPromptPreset, CommentThread } from '../src/shared/comments.ts';

/**
 * Comment prompt presets and the prompt-rendering API.
 */
test('comment prompts: presets CRUD, permissions, prompt selection and persistence', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'texwerk-prompts-'));
  const dir = join(root, 'Shared');
  await mkdir(join(dir, '.texwerk'), { recursive: true });
  await writeFile(join(dir, 'main.tex'), 'Hello world!\nSecond line here\n');
  await writeFile(join(dir, 'sec.tex'), 'Other file text\n');
  await writeFile(join(dir, '.texwerk', 'access.json'), JSON.stringify({
    owner: 'admin@example.com', visibility: 'private',
    sharedWith: [{ login: 'ann@example.com', role: 'view' }],
  }));
  const port = 41000 + Math.floor(Math.random() * 12000);
  const opts = { rootDir: root, clientDir: null, bridgeFile: null, host: '127.0.0.1', access: { admin: 'admin@example.com' } };
  let server = await startServer({ ...opts, port });
  let origin = `http://127.0.0.1:${port}`;
  t.after(async () => { await server.close().catch(() => {}); await rm(root, { recursive: true, force: true }); });

  const admin = { 'content-type': 'application/json', 'tailscale-user-login': 'admin@example.com' };
  const viewer = { 'content-type': 'application/json', 'tailscale-user-login': 'ann@example.com' };
  const post = (path: string, body: unknown, headers = admin) =>
    fetch(`${origin}${path}?project=Shared`, { method: 'POST', headers, body: JSON.stringify(body) });
  const json = async <T>(path: string, headers = admin): Promise<T> => {
    const r = await fetch(`${origin}${path}?project=Shared`, { headers });
    assert.equal(r.status, 200);
    return await r.json() as T;
  };

  // Three threads: two open, one resolved, across two files.
  const create = async (path: string, from: number, to: number, text: string): Promise<string> => {
    const r = await post('/api/comments', { op: 'create', path, from, to, text });
    assert.equal(r.status, 200);
    return (await r.json() as { id: string }).id;
  };
  const a = await create('main.tex', 0, 5, 'Capitalize this');
  const b = await create('main.tex', 13, 19, 'Fix the line');
  const c = await create('sec.tex', 0, 5, 'Rename this');
  assert.equal((await post('/api/comments', { op: 'resolve', id: b })).status, 200);

  // 1. Presets: create, duplicate rejection, view-only create, update/delete permissions.
  const created = await post('/api/prompt-presets', { op: 'create', name: 'Fix', template: 'Fix {{count}}:\n\n{{comments}}' });
  if (created.status !== 200) assert.fail(`preset create failed ${created.status}: ${await created.text()}`);
  const presetId = (await created.json() as { id: string }).id;
  assert.ok(presetId);
  assert.equal((await post('/api/prompt-presets', { op: 'create', name: 'fix', template: 'x' })).status, 400, 'duplicate name');
  assert.equal((await post('/api/prompt-presets', { op: 'create', name: 'Empty', template: '   ' })).status, 400);

  const vCreated = await post('/api/prompt-presets', { op: 'create', name: 'Mine', template: 'Review: {{comments}}' }, viewer);
  if (vCreated.status !== 200) assert.fail(`viewer preset create failed ${vCreated.status}: ${await vCreated.text()}`);
  const viewerPreset = (await vCreated.json() as { id: string }).id;
  assert.equal((await post('/api/prompt-presets', { op: 'update', id: presetId, template: 'hacked' }, viewer)).status, 403);
  assert.equal((await post('/api/prompt-presets', { op: 'delete', id: presetId }, viewer)).status, 403);
  assert.equal((await post('/api/prompt-presets', { op: 'update', id: viewerPreset, template: 'Review carefully: {{comments}}' }, viewer)).status, 200);
  assert.equal((await post('/api/prompt-presets', { op: 'delete', id: viewerPreset })).status, 200, 'owner moderates');

  let presets = (await json<{ presets: CommentPromptPreset[] }>('/api/prompt-presets')).presets;
  assert.deepEqual(presets.map((p) => [p.id, p.name, p.template]), [[presetId, 'Fix', 'Fix {{count}}:\n\n{{comments}}']]);

  // 2. Prompt rendering: default open threads, --all, file, explicit ids, preset and template.
  const prompt = async (body: unknown, headers = admin) => {
    const r = await post('/api/comment-prompt', body, headers);
    return { status: r.status, data: await r.json() as { prompt?: string; ids?: string[]; count?: number; error?: string } };
  };
  const allOpen = await prompt({});
  assert.equal(allOpen.status, 200);
  assert.deepEqual(allOpen.data.ids, [a, c]);
  assert.equal(allOpen.data.count, 2);
  assert.ok(allOpen.data.prompt!.includes(`### [${a}] main.tex:1`));
  assert.ok(allOpen.data.prompt!.includes(`### [${c}] sec.tex:1`));
  assert.ok(!allOpen.data.prompt!.includes(`### [${b}]`));

  const withResolved = await prompt({ all: true });
  assert.deepEqual(withResolved.data.ids, [a, c, b]);
  assert.ok(withResolved.data.prompt!.includes(`### [${b}] main.tex:2 — resolved`));

  const byFile = await prompt({ file: 'main.tex' });
  assert.deepEqual(byFile.data.ids, [a]);

  const byId = await prompt({ ids: [b] });
  assert.equal(byId.status, 200);
  assert.deepEqual(byId.data.ids, [b]);
  assert.equal((await prompt({ ids: ['missing'] })).status, 400);
  assert.equal((await prompt({ file: 'missing.tex' })).status, 400);

  const byPreset = await prompt({ ids: [a], preset: 'fix' });
  assert.equal(byPreset.status, 200);
  assert.ok(byPreset.data.prompt!.startsWith('Fix 1:\n\n### ['));
  const byTemplate = await prompt({ ids: [a], template: 'Project {{project}}: {{comments}}' });
  assert.ok(byTemplate.data.prompt!.startsWith('Project Shared:'));
  assert.equal((await prompt({ ids: [a], preset: 'no-such-preset' })).status, 400);
  assert.equal((await prompt({}, viewer)).status, 200, 'viewers may render prompts');

  // 3. Persistence: presets survive a server restart via .texwerk/prompt-presets.json.
  await new Promise((r) => setTimeout(r, 450));
  const saved = JSON.parse(await readFile(join(dir, '.texwerk', 'prompt-presets.json'), 'utf8')) as CommentPromptPreset[];
  assert.deepEqual(saved.map((p) => p.name), ['Fix']);

  await server.close();
  server = await startServer({ ...opts, port: port + 1 });
  origin = `http://127.0.0.1:${port + 1}`;
  presets = (await json<{ presets: CommentPromptPreset[] }>('/api/prompt-presets')).presets;
  assert.deepEqual(presets.map((p) => p.name), ['Fix']);
  const threads = (await json<{ threads: CommentThread[] }>('/api/comments')).threads;
  assert.equal(threads.length, 3);
});
