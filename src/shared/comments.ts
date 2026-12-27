import * as Y from 'yjs';

/**
 * Comment threads, shared by the server, the browser and the mirror bridge.
 *
 * Threads live in the project's Y.Doc (`comments`: id -> Y.Map), so every
 * participant sees them live. Each is anchored to a range of one text file by
 * two Yjs relative positions, which stay attached to the same characters
 * while people type around them. Only the server writes this map (clients
 * go through /api/comments), which is also what lets view-only people and
 * agents comment.
 *
 * Nothing is ever written into the .tex files: the server saves threads to
 * `.texwerk/comments.json` (absolute offsets plus the quoted text, since
 * relative positions do not survive a server restart), and that file is
 * committed with every labelled version.
 */

export interface CommentMessage {
  id: string;
  author: string;
  login: string;
  ts: number;
  text: string;
  edited?: number;
}

/** A thread as stored in comments.json and returned by GET /api/comments. */
export interface CommentThread {
  id: string;
  path: string;
  /** Offsets into the file; null once the commented text is gone. */
  from: number | null;
  to: number | null;
  /** 1-based line of `from`, for people and agents. */
  line: number | null;
  quote: string;
  author: string;
  login: string;
  createdAt: number;
  resolved: boolean;
  resolvedBy?: string;
  resolvedAt?: number;
  messages: CommentMessage[];
}

/** Field names inside a thread's Y.Map. */
export type ThreadMap = Y.Map<unknown>;

/** A saved prompt template, shared in the project's Y.Doc (`commentPrompts`). */
export interface CommentPromptPreset {
  id: string;
  name: string;
  /** Instruction text; supports {{comments}}, {{project}}, {{count}}, {{ids}}, {{files}}. */
  template: string;
  author: string;
  login: string;
  createdAt: number;
  updatedAt: number;
}

export const DEFAULT_PROMPT_TEMPLATE = 'Please address the following comments:\n\n{{comments}}';

export function threadFromY(id: string, t: ThreadMap, doc: Y.Doc): CommentThread {
  const path = String(t.get('path') ?? '');
  const ytext = doc.getMap<Y.Text>('text').get(path);
  let from: number | null = null;
  let to: number | null = null;
  const resolve = (json: unknown) => {
    if (!json || !ytext) return null;
    try {
      const abs = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(json), doc);
      return abs && abs.type === ytext ? abs.index : null;
    } catch {
      return null;
    }
  };
  from = resolve(t.get('start'));
  to = resolve(t.get('end'));
  // The whole range deleted: both ends collapse onto one point.
  if (from === null || to === null || to <= from) { from = null; to = null; }
  let line: number | null = null;
  if (from !== null && ytext) {
    const text = ytext.toString();
    line = 1;
    for (let i = 0; i < from; i++) if (text.charCodeAt(i) === 10) line++;
  }
  const messages = t.get('messages') as Y.Array<CommentMessage> | undefined;
  return {
    id,
    path,
    from,
    to,
    line,
    quote: String(t.get('quote') ?? ''),
    author: String(t.get('author') ?? ''),
    login: String(t.get('login') ?? ''),
    createdAt: Number(t.get('createdAt') ?? 0),
    resolved: Boolean(t.get('resolved')),
    resolvedBy: (t.get('resolvedBy') as string | undefined) ?? undefined,
    resolvedAt: (t.get('resolvedAt') as number | undefined) ?? undefined,
    messages: messages ? messages.toArray() : [],
  };
}

export function allThreads(doc: Y.Doc): CommentThread[] {
  const out: CommentThread[] = [];
  for (const [id, t] of doc.getMap<ThreadMap>('comments')) out.push(threadFromY(id, t, doc));
  return out;
}

/** Open threads first (in document order), resolved ones after, newest first. */
export function sortThreads(threads: CommentThread[]): CommentThread[] {
  return [...threads].sort((a, b) => {
    if (a.resolved !== b.resolved) return a.resolved ? 1 : -1;
    if (a.resolved) return (b.resolvedAt ?? 0) - (a.resolvedAt ?? 0);
    if (a.path !== b.path) return a.path.localeCompare(b.path);
    return (a.from ?? Infinity) - (b.from ?? Infinity);
  });
}

/** One thread as markdown lines, shared by comments.md and prompt rendering. */
export function threadMarkdownLines(t: CommentThread): string[] {
  const where = t.line !== null ? `${t.path}:${t.line}` : `${t.path} (commented text was deleted)`;
  const lines = [`### [${t.id}] ${where}${t.resolved ? ` — resolved by ${t.resolvedBy ?? '?'}` : ''}`, ''];
  lines.push(...t.quote.split('\n').map((l) => `> ${l}`), '');
  for (const m of t.messages) lines.push(`- **${m.author}** (${new Date(m.ts).toISOString().slice(0, 16).replace('T', ' ')}): ${m.text.replace(/\n/g, '\n  ')}`);
  return lines;
}

/** A readable digest of all threads, for agents and the zip download. */
export function commentsMarkdown(project: string, threads: CommentThread[]): string {
  const lines = [`# Comments on ${project}`, ''];
  const open = sortThreads(threads).filter((t) => !t.resolved);
  const resolved = sortThreads(threads).filter((t) => t.resolved);
  lines.push(`${open.length} open, ${resolved.length} resolved. Ids work with \`node .texwerk/tw reply|resolve <id>\`.`, '');
  for (const [title, list] of [['Open', open], ['Resolved', resolved]] as const) {
    if (!list.length) continue;
    lines.push(`## ${title}`, '');
    for (const t of list) {
      lines.push(...threadMarkdownLines(t), '');
    }
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Pick threads for a prompt: explicit ids win (resolved ones included),
 * otherwise filter by file, open only unless `all` is set.
 */
export function selectCommentThreads(
  threads: CommentThread[],
  sel: { ids?: string[]; file?: string; all?: boolean } = {},
): CommentThread[] {
  const ids = (sel.ids ?? []).map((id) => String(id).trim()).filter(Boolean);
  if (ids.length) {
    const byId = new Map(threads.map((t) => [t.id, t]));
    const out: CommentThread[] = [];
    for (const id of ids) {
      const t = byId.get(id);
      if (!t) throw new Error(`no such comment: ${id}`);
      if (!out.includes(t)) out.push(t);
    }
    return sortThreads(out);
  }
  let list = threads.filter((t) => sel.all || !t.resolved);
  if (sel.file) list = list.filter((t) => t.path === sel.file);
  return sortThreads(list);
}

/** Render a prompt template with the selected threads. */
export function renderCommentPrompt(template: string, project: string, threads: CommentThread[]): string {
  const sorted = sortThreads(threads);
  const digest = sorted.map((t) => threadMarkdownLines(t).join('\n')).join('\n\n').trim();
  const vars: Record<string, string> = {
    comments: digest,
    project,
    count: String(sorted.length),
    ids: sorted.map((t) => t.id).join(', '),
    files: [...new Set(sorted.map((t) => t.path))].join(', '),
  };
  const base = template.trim() || DEFAULT_PROMPT_TEMPLATE;
  const withComments = base.includes('{{comments}}') ? base : `${base}\n\n{{comments}}`;
  return withComments.replace(/\{\{(comments|project|count|ids|files)\}\}/g, (_, key: string) => vars[key]);
}

export function allPromptPresets(doc: Y.Doc): CommentPromptPreset[] {
  const out: CommentPromptPreset[] = [];
  for (const [id, raw] of doc.getMap<unknown>('commentPrompts')) {
    if (!raw || typeof raw !== 'object') continue;
    const p = raw as Partial<CommentPromptPreset>;
    const name = String(p.name ?? '').trim();
    const template = String(p.template ?? '');
    if (!name || !template.trim()) continue;
    out.push({
      id,
      name,
      template,
      author: String(p.author ?? ''),
      login: String(p.login ?? ''),
      createdAt: Number(p.createdAt ?? 0),
      updatedAt: Number(p.updatedAt ?? 0),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
