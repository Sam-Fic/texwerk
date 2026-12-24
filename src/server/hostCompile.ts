import { randomUUID } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { CompileIssue, HostControlInfo, WebCompilePolicy } from '../shared/protocol.ts';
import { cleanPath } from '../shared/files.ts';
import { BUILD_DIR, pdfWeight } from './compile.ts';
import { snapshotPdf } from './pdfStore.ts';
import type { Project } from './project.ts';

/**
 * Host-managed compilation (NeoSetzer fork addition).
 *
 * When a project runs with `externalCompile`, TeXWerk never spawns latexmk:
 * compilation, engine choice, PhiTeX watch sessions and build scheduling all
 * happen natively inside NeoSetzer on the host machine. NeoSetzer pushes
 * `running` and `done` snapshots over `/api/host/compile`; here we adapt those
 * snapshots into TeXWerk's normal CompileSummary + lastPdf + pdfStore
 * snapshots so browser viewers, PDF delta streaming, the Log panel and
 * SyncTeX keep working unmodified.
 */

export function cleanWebCompilePolicy(value: unknown, fallback: WebCompilePolicy = 'auto'): WebCompilePolicy {
  return value === 'auto' || value === 'ask' || value === 'deny' ? value : fallback;
}

export function cleanHostControlPatch(body: Record<string, unknown>, project: Project): Partial<HostControlInfo> {
  const patch: Partial<HostControlInfo> = {};
  if (typeof body.compilerLabel === 'string' && body.compilerLabel.trim()) {
    patch.compilerLabel = body.compilerLabel.trim().slice(0, 80);
  }
  if (body.webCompile !== undefined) {
    patch.webCompile = cleanWebCompilePolicy(body.webCompile, project.webCompile);
  }
  return patch;
}

function cleanIssues(raw: unknown): CompileIssue[] {
  if (!Array.isArray(raw)) return [];
  const out: CompileIssue[] = [];
  for (const item of raw.slice(0, 2000)) {
    if (!item || typeof item !== 'object') continue;
    const it = item as Record<string, unknown>;
    const level = it.level === 'error' || it.level === 'warning' || it.level === 'badbox' ? it.level : null;
    if (!level) continue;
    const line = typeof it.line === 'number' && Number.isFinite(it.line) && it.line > 0 ? Math.floor(it.line) : null;
    out.push({
      level,
      file: typeof it.file === 'string' ? it.file.slice(0, 500) : '',
      line,
      message: typeof it.message === 'string' ? it.message.slice(0, 2000) : '',
    });
  }
  return out;
}

/** Copies src atomically onto dst so readers never see a half-written file. */
async function copyAtomic(src: string, dst: string): Promise<void> {
  await mkdir(dirname(dst), { recursive: true });
  const tmp = `${dst}.host-${process.pid}-${randomUUID().slice(0, 8)}.tmp`;
  await copyFile(src, tmp);
  await rename(tmp, dst);
}

export interface HostCompileBody {
  phase?: unknown;
  ok?: unknown;
  mainFile?: unknown;
  pdfPath?: unknown;
  /** Base64 PDF bytes (preferred when the host path is outside bwrap mounts). */
  pdfBase64?: unknown;
  /** Base64 of <stem>.synctex.gz. */
  synctexBase64?: unknown;
  log?: unknown;
  output?: unknown;
  issues?: unknown;
  startedAt?: unknown;
  by?: unknown;
}

export async function publishHostCompile(project: Project, body: HostCompileBody): Promise<{ compile: Project['compile'] }> {
  if (!project.externalCompile) throw new Error('externalCompile is not enabled on this project');
  const main = typeof body.mainFile === 'string' && cleanPath(body.mainFile) === body.mainFile
    ? body.mainFile
    : (project.settings.mainFile || 'main.tex');

  if (body.phase === 'running') {
    const startedAt = typeof body.startedAt === 'number' && Number.isFinite(body.startedAt) ? body.startedAt : Date.now();
    const by = typeof body.by === 'string' && body.by.trim() ? body.by.trim().slice(0, 80) : project.compilerLabel || 'NeoSetzer';
    project.compile = {
      ...project.compile,
      state: 'running',
      startedAt,
      by,
      mainFile: main,
      issues: [],
    };
    project.broadcastEvent({ t: 'compile', compile: project.compile });
    return { compile: project.compile };
  }

  if (body.phase !== 'done') throw new Error('phase must be "running" or "done"');

  // Adopt the host's built PDF into our own stable build folder (copy, never
  // move: NeoSetzer's local Poppler preview keeps using the original file).
  // Copying prevents local rebuilds from overwriting project.lastPdf while a
  // browser downloads it, and restoreLastCompile() restores it after restart.
  let adoptedPdf: string | null = null;
  if (typeof body.pdfBase64 === 'string' && body.pdfBase64.length > 0) {
    const bytes = Buffer.from(body.pdfBase64, 'base64');
    if (bytes.length > 0 && bytes.length <= 150 * 1024 * 1024 && bytes.subarray(0, 5).toString('latin1') === '%PDF-') {
      const stem = basename(main).replace(/\.[^.]+$/, '');
      const outDir = join(project.dir, BUILD_DIR);
      await mkdir(outDir, { recursive: true });
      const destPdf = join(outDir, `${stem}.pdf`);
      const tmpPdf = `${destPdf}.host-${randomUUID().slice(0, 8)}.tmp`;
      await writeFile(tmpPdf, bytes);
      await rename(tmpPdf, destPdf);
      if (typeof body.synctexBase64 === 'string' && body.synctexBase64) {
        const gz = Buffer.from(body.synctexBase64, 'base64');
        if (gz.length > 0 && gz.length <= 100 * 1024 * 1024) {
          await writeFile(`${destPdf}.synctex.tmp`, gz).then(() => rename(`${destPdf}.synctex.tmp`, join(outDir, `${stem}.synctex.gz`))).catch(() => {});
        }
      }
      const srcLog = typeof body.log === 'string' ? body.log : '';
      project.lastLog = srcLog.length > 4 * 1024 * 1024 ? srcLog.slice(-4 * 1024 * 1024) : srcLog;
      project.lastOutput = typeof body.output === 'string' ? body.output : '';
      adoptedPdf = destPdf;
    }
  } else if (typeof body.pdfPath === 'string' && body.pdfPath && existsSync(body.pdfPath) && statSync(body.pdfPath).isFile()) {
    const stem = basename(main).replace(/\.[^.]+$/, '');
    const outDir = join(project.dir, BUILD_DIR);
    await mkdir(outDir, { recursive: true });
    const destPdf = join(outDir, `${stem}.pdf`);
    await copyAtomic(body.pdfPath, destPdf);
    // Bring SyncTeX data next to the adopted PDF for /api/synctex/* lookups.
    for (const ext of ['.synctex.gz', '.synctex']) {
      const srcGz = (body.pdfPath as string).replace(/\.pdf$/i, ext);
      if (existsSync(srcGz)) await copyAtomic(srcGz, join(outDir, `${stem}${ext}`)).catch(() => {});
    }
    const srcLog = typeof body.log === 'string'
      ? body.log
      : await readFile(body.pdfPath.replace(/\.pdf$/i, '.log'), 'latin1').catch(() => '');
    project.lastLog = srcLog.length > 4 * 1024 * 1024 ? srcLog.slice(-4 * 1024 * 1024) : srcLog;
    project.lastOutput = typeof body.output === 'string' ? body.output : '';
    adoptedPdf = destPdf;
  }
  if (adoptedPdf) project.lastPdf = adoptedPdf;
  if (typeof body.log === 'string' && !adoptedPdf) {
    const s = body.log;
    project.lastLog = s.length > 4 * 1024 * 1024 ? s.slice(-4 * 1024 * 1024) : s;
  }
  if (typeof body.output === 'string') project.lastOutput = body.output;

  const by = typeof body.by === 'string' && body.by.trim() ? body.by.trim().slice(0, 80) : project.compilerLabel || 'NeoSetzer';
  const pdfHash = project.lastPdf ? await snapshotPdf(project.dir, project.lastPdf).catch(() => undefined) : undefined;
  project.compile = {
    rev: project.compile.rev + 1,
    state: 'done',
    ok: Boolean(body.ok),
    hasPdf: Boolean(project.lastPdf),
    startedAt: typeof body.startedAt === 'number' && Number.isFinite(body.startedAt) ? body.startedAt : project.compile.startedAt || Date.now(),
    finishedAt: Date.now(),
    by,
    mainFile: main,
    issues: cleanIssues(body.issues),
    ...(project.lastPdf ? await pdfWeight(project.dir, project.lastPdf).catch(() => ({})) : {}),
    ...(pdfHash ? { pdfHash } : {}),
  };
  const outDir = join(project.dir, BUILD_DIR);
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, 'texwerk-output.txt'), project.lastOutput);
  if (project.lastLog && main) {
    const stem = basename(main).replace(/\.[^.]+$/, '');
    await writeFile(join(outDir, `${stem}.log`), project.lastLog, 'latin1').catch(() => {});
  }
  await writeFile(join(outDir, 'texwerk-compile.json'), JSON.stringify({ ...project.compile, pdf: project.lastPdf }));
  project.broadcastEvent({ t: 'compile', compile: project.compile });
  return { compile: project.compile };
}
