import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { startServer } from '../src/server/server.ts';

/**
 * NeoSetzer fork: explicit external project directories (--project / --project-map).
 * Any existing folder on disk can be registered as a project without moving it
 * under the server's rootDir; clients still address it by logical id only.
 */
test('projectDirs: arbitrary directories work as projects, path traversal and relocation blocked', async () => {
  const base = await mkdtemp(join(tmpdir(), 'texwerk-projdirs-'));
  const rootDir = join(base, 'server-root');
  const rootProj = join(rootDir, 'RootProj');
  await mkdir(rootProj, { recursive: true });
  await writeFile(join(rootProj, 'main.tex'), 'root project\n');

  // Deliberately outside rootDir, with spaces and non-ASCII characters in its real path.
  const extDir = join(base, '外部 papers', 'my paper');
  await mkdir(extDir, { recursive: true });
  await writeFile(join(extDir, 'main.tex'), 'external original\n');
  await writeFile(join(base, 'secret-outside.txt'), 'must not be readable\n');

  const port = 44000 + Math.floor(Math.random() * 15000);
  const server = await startServer({
    rootDir, clientDir: null, bridgeFile: null, port, host: '127.0.0.1', access: null,
    projectDirs: { ExternalPaper: extDir },
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    // 1. Both the normal root project and the external directory appear in the catalog.
    const cat = (await (await fetch(`${baseUrl}/api/projects?name=Alice`)).json()) as {
      projects: { id: string; name: string }[];
    };
    const ids = cat.projects.map((p) => p.id);
    assert.ok(ids.includes('RootProj'), `RootProj missing in ${JSON.stringify(ids)}`);
    assert.ok(ids.includes('ExternalPaper'), `ExternalPaper missing in ${JSON.stringify(ids)}`);
    assert.equal(ids.filter((id) => id === 'ExternalPaper').length, 1);

    // 2. Reading and writing /raw and /api/file land in the original external folder.
    const raw = await fetch(`${baseUrl}/raw/ExternalPaper/main.tex?name=Alice`);
    assert.equal(raw.status, 200);
    assert.equal(await raw.text(), 'external original\n');

    const put = await fetch(`${baseUrl}/api/file?project=ExternalPaper&path=chapters%2Fintro.tex&name=Alice`, {
      method: 'PUT', body: 'written into external dir\n',
    });
    assert.equal(put.status, 200);
    assert.equal(await readFile(join(extDir, 'chapters', 'intro.tex'), 'utf8'), 'written into external dir\n');

    // 3. Clients can never use filesystem paths or unregistered names as project ids.
    for (const bad of ['..', '../..', extDir, `${base}/secret-outside.txt`]) {
      const r = await fetch(`${baseUrl}/raw/${encodeURIComponent(bad)}/main.tex?name=Alice`);
      assert.ok(r.status === 400 || r.status === 404, `unexpected status ${r.status} for ${bad}`);
    }
    assert.equal((await fetch(`${baseUrl}/api/projects?project=secret-outside.txt&name=Alice`)).status, 200); // catalog ignores project param
    assert.equal((await fetch(`${baseUrl}/raw/UnregisteredDir/main.tex?name=Alice`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/file?project=ExternalPaper&path=..%2Fsecret-outside.txt&name=Alice`, {
      method: 'PUT', body: 'escape',
    })).status, 400);
    assert.equal(await readFile(join(base, 'secret-outside.txt'), 'utf8'), 'must not be readable\n');

    // 4. External project folders cannot be renamed, moved or deleted via the API.
    const renameRes = await fetch(`${baseUrl}/api/projects/rename?project=ExternalPaper&newName=Renamed&name=Alice`, {
      method: 'POST',
    });
    assert.equal(renameRes.status, 409);
    assert.equal((await fetch(`${baseUrl}/api/folders?path=MoveTarget&name=Alice`, { method: 'POST' })).status, 200);
    const moveRes = await fetch(`${baseUrl}/api/projects/move?project=ExternalPaper&folder=MoveTarget&name=Alice`, {
      method: 'POST',
    });
    assert.equal(moveRes.status, 409);
    assert.equal(existsSync(join(rootDir, 'MoveTarget', 'ExternalPaper')), false);
    const delRes = await fetch(`${baseUrl}/api/projects/delete?project=ExternalPaper&name=Alice`, { method: 'POST' });
    assert.equal(delRes.status, 409);
    assert.equal(await readFile(join(extDir, 'main.tex'), 'utf8'), 'external original\n');

    // 5. Non-existent or invalid external project ids are rejected at startup.
    await assert.rejects(startServer({
      rootDir, clientDir: null, bridgeFile: null, port: port + 1, host: '127.0.0.1', access: null,
      projectDirs: { Missing: join(base, 'does-not-exist') },
    }));
    await assert.rejects(startServer({
      rootDir, clientDir: null, bridgeFile: null, port: port + 2, host: '127.0.0.1', access: null,
      projectDirs: { '../escape': extDir },
    }));
  } finally {
    await server.close();
    await rm(base, { recursive: true, force: true });
  }
});

test('CLI --project exposes any directory directly without a positional projects root', async () => {
  const base = await mkdtemp(join(tmpdir(), 'texwerk-cli-proj-'));
  const fakeHome = join(base, 'home');
  const papers = join(base, 'papers');
  await mkdir(fakeHome, { recursive: true });
  await mkdir(papers, { recursive: true });
  const paperDir = join(papers, 'StandalonePaper');
  await mkdir(paperDir, { recursive: true });
  await writeFile(join(paperDir, 'main.tex'), 'standalone cli project\n');

  const port = 44000 + Math.floor(Math.random() * 15000);
  const mainTs = join(process.cwd(), 'src', 'server', 'main.ts');
  const child = spawn(process.execPath, [mainTs, '--project', paperDir, '--port', String(port), '--host', '127.0.0.1'], {
    cwd: process.cwd(),
    env: { ...process.env, HOME: fakeHome },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    const info = await new Promise<{ status: string; rootDir: string }>((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error(`CLI server did not start in time: ${buf}`)), 20000);
      child.stdout!.on('data', (chunk: Buffer) => {
        buf += chunk.toString('utf8');
        for (const line of buf.split('\n')) {
          if (!line.trim().startsWith('{')) continue;
          try {
            const parsed = JSON.parse(line) as { status: string; rootDir: string };
            if (parsed.status === 'serving') {
              clearTimeout(timer);
              resolve(parsed);
              return;
            }
          } catch { /* partial JSON line */ }
        }
      });
      child.stderr!.on('data', () => { /* startup sandbox warnings go to stderr */ });
      child.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`CLI server exited early with code ${code}`));
      });
    });

    // Default state root is under the provided HOME, never polluting the project's parent folder.
    assert.equal(info.rootDir, join(fakeHome, '.texwerk-projects'));
    assert.equal(existsSync(join(papers, '.trash')), false);
    assert.equal(existsSync(join(papers, '.texwerk-users.json')), false);

    const baseUrl = `http://127.0.0.1:${port}`;
    const id = basename(paperDir);
    const cat = (await (await fetch(`${baseUrl}/api/projects?name=Bob`)).json()) as { projects: { id: string }[] };
    assert.deepEqual(cat.projects.map((p) => p.id), [id]);
    const raw = await fetch(`${baseUrl}/raw/${encodeURIComponent(id)}/main.tex?name=Bob`);
    assert.equal(raw.status, 200);
    assert.equal(await raw.text(), 'standalone cli project\n');
  } finally {
    child.kill('SIGTERM');
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 5000);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
    });
    await rm(base, { recursive: true, force: true });
  }
});
