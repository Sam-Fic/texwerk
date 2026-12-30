import * as Y from 'yjs';

/**
 * The project chat, shared by the server, the browser and the mirror bridge.
 *
 * Messages live in the project's Y.Doc (`chat`: a Y.Array, oldest first), so
 * everyone sees them live. Like comments, only the server writes it (clients
 * go through /api/chat), which lets view-only people and agents chat too.
 * The server saves it to `.texwerk/chat.jsonl`, one message per line, and
 * that file is committed with every labelled version.
 */

export type ChatRef = { file: string; line: number } | { commentId: string };

export interface ChatMessage {
  id: string;
  /** Display name; "… · agent" for agents. */
  author: string;
  /** Tailnet login (or typed name) of the person, when known. */
  login?: string;
  agent: boolean;
  ts: number;
  text: string;
  /** Lower-cased names mentioned with @: people, "agent", "all", "everyone". */
  mentions: string[];
  ref?: ChatRef;
  /** Id of the chat message this message replies to, if still present. */
  replyTo?: string;
}

/** Words that mention more than one person. */
export const BROADCAST_MENTIONS = ['all', 'everyone'];

export function chatArray(doc: Y.Doc): Y.Array<ChatMessage> {
  return doc.getArray<ChatMessage>('chat');
}

/**
 * Who `text` mentions: every name in `names` written as "@name" (longest
 * first, so "@Ann Lee" beats "@Ann"), plus @agent, @all and @everyone.
 */
export function findMentions(text: string, names: string[]): string[] {
  const lower = text.toLowerCase();
  const found = new Set<string>();
  const ends = (at: number) => at >= lower.length || !/[\p{L}\p{N}_]/u.test(lower[at]);
  /** Where a longer name already matched: "@Ann Lee" is not also "@Ann". */
  const taken = new Set<number>();
  for (const name of [...new Set(names.map((n) => n.trim().toLowerCase()).filter(Boolean))].sort((a, b) => b.length - a.length)) {
    for (let i = lower.indexOf(`@${name}`); i >= 0; i = lower.indexOf(`@${name}`, i + 1)) {
      if (!taken.has(i) && ends(i + name.length + 1)) { found.add(name); taken.add(i); }
    }
  }
  for (const m of lower.matchAll(/@(agent|all|everyone)(?![\p{L}\p{N}_])/gu)) found.add(m[1]);
  return [...found];
}

/**
 * Merge @-mentions found in text (`base`) with explicitly requested mentions
 * (from `--mention` or body `mentions`). Explicit names may be comma-separated,
 * may start with `@`, canonicalise to a connected peer's casing, and never add
 * broadcasts (`all`, `everyone`).
 */
export function mergeExplicitMentions(
  base: string[],
  explicit: string[] | undefined | null,
  peers: Array<{ name?: string } | string> = [],
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (name: string) => {
    const key = name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(name);
  };
  for (const b of Array.isArray(base) ? base : []) {
    if (typeof b !== 'string') continue;
    const s = b.trim();
    if (s && !/[\u0000-\u001f\u007f]/.test(s)) push(s);
  }
  if (!Array.isArray(explicit)) return out;
  const peerNames = peers.map((p) => (typeof p === 'string' ? p : p?.name ?? '')).filter(Boolean);
  for (const item of explicit) {
    if (typeof item !== 'string') continue;
    for (const part of item.split(',')) {
      const raw = part.trim().replace(/^@+/, '').trim();
      if (!raw || raw.length > 40 || /[\u0000-\u001f\u007f]/.test(raw)) continue;
      const low = raw.toLowerCase();
      if (low === 'all' || low === 'everyone') continue;
      if (low === 'agent') { push('agent'); continue; }
      push(peerNames.find((n) => n.toLowerCase() === low) ?? raw);
    }
  }
  return out;
}

/**
 * In-memory claim map (message id -> claimed-at ms): drops entries older than
 * `ttlMs`, then claims `ids` that exist in `existingIds` and are not currently
 * claimed. Returns only the ids claimed by this call, in input order.
 */
export function claimMessageIds(
  claims: Map<string, number>,
  existingIds: Set<string>,
  ids: string[],
  nowMs: number,
  ttlMs: number,
): string[] {
  for (const [id, at] of claims) {
    if (nowMs - at >= ttlMs) claims.delete(id);
  }
  const claimed: string[] = [];
  for (const id of Array.isArray(ids) ? ids : []) {
    if (typeof id !== 'string' || !id || !existingIds.has(id) || claimed.includes(id)) continue;
    const prev = claims.get(id);
    if (prev !== undefined && nowMs - prev < ttlMs) continue;
    claims.set(id, nowMs);
    claimed.push(id);
  }
  return claimed;
}

/** Whether a message is addressed to `name` (directly or with @all/@everyone). */
export function mentionsName(m: ChatMessage, name: string): boolean {
  const n = name.trim().toLowerCase();
  return m.mentions.some((x) => x === n || BROADCAST_MENTIONS.includes(x));
}

/** "main.tex:12" or "comment:ab12cd34" → a ref; null if it is neither. */
export function parseRef(s: string): ChatRef | null {
  const c = /^(?:comment:|#)([\w-]+)$/.exec(s.trim());
  if (c) return { commentId: c[1] };
  const f = /^(.+):(\d+)$/.exec(s.trim());
  if (f && Number(f[2]) > 0) return { file: f[1], line: Number(f[2]) };
  return null;
}

export function refLabel(ref: ChatRef): string {
  return 'commentId' in ref ? `comment ${ref.commentId}` : `${ref.file}:${ref.line}`;
}

/** A stored message, checked and normalised; null if it is not one. */
export function cleanMessage(raw: unknown): ChatMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id || typeof r.text !== 'string') return null;
  const m: ChatMessage = {
    id: r.id,
    author: String(r.author ?? ''),
    agent: Boolean(r.agent),
    ts: Number(r.ts) || 0,
    text: r.text,
    mentions: Array.isArray(r.mentions) ? r.mentions.map(String) : [],
  };
  if (typeof r.login === 'string' && r.login) m.login = r.login;
  const ref = r.ref as Record<string, unknown> | undefined;
  if (ref && typeof ref.commentId === 'string') m.ref = { commentId: ref.commentId };
  else if (ref && typeof ref.file === 'string' && Number(ref.line) > 0) m.ref = { file: ref.file, line: Number(ref.line) };
  if (typeof r.replyTo === 'string' && r.replyTo.trim()) m.replyTo = r.replyTo.trim().slice(0, 80);
  return m;
}

export function toJsonl(messages: ChatMessage[]): string {
  return messages.map((m) => `${JSON.stringify(m)}\n`).join('');
}

/** Lines that do not parse (a torn write, a merge conflict marker) are skipped. */
export function fromJsonl(text: string): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const m = cleanMessage(JSON.parse(line));
      if (m) out.push(m);
    } catch { /* skip */ }
  }
  return out;
}

/** Messages after the one with id `since` (all of them if it is unknown or absent). */
export function messagesSince(messages: ChatMessage[], since?: string | null): ChatMessage[] {
  if (!since) return messages;
  const i = messages.findIndex((m) => m.id === since);
  return i < 0 ? messages : messages.slice(i + 1);
}

const stamp = (ts: number) => new Date(ts).toISOString().slice(0, 16).replace('T', ' ');

/** One message as a line (or a few) of text, for `tw chat` and chat.md. */
export function formatChatLine(m: ChatMessage): string {
  const ref = m.ref ? ` [→ ${refLabel(m.ref)}]` : '';
  const reply = m.replyTo ? ` [reply to ${m.replyTo}]` : '';
  return `[${m.id}] ${stamp(m.ts)} ${m.author}: ${m.text.replace(/\n/g, '\n    ')}${ref}${reply}`;
}

/** `.texwerk/chat.md`: the newest messages, for agents to read. */
export function chatMarkdown(project: string, messages: ChatMessage[], limit = 200): string {
  const shown = messages.slice(-limit);
  const lines = [`# Chat in ${project}`, ''];
  lines.push(`${messages.length} message(s)${messages.length > shown.length ? `, the newest ${shown.length} shown` : ''}, oldest first (times UTC).`
    + ' Answer with `node .texwerk/tw say "text"`; wait for the next message to you with `node .texwerk/tw chat --wait`.', '');
  for (const m of shown) lines.push(`- ${formatChatLine(m).replace(/\n {4}/g, '\n  ')}`);
  return `${lines.join('\n')}\n`;
}
