import * as Y from 'yjs';

/**
 * NeoSetzer AI annotations shared over the project's Y.Doc.
 *
 * Unlike comment threads (which TeXWerk's server owns and writes to
 * `.texwerk/comments.json`), AI annotations belong to NeoSetzer's per-document
 * `AiAnnotations` model on the host. They live in a separate top-level Y.Map
 * (`aiAnnotations`, persisted automatically with the rest of the Y.Doc) so the
 * host and browser clients can reconcile them live without touching regular
 * comments. WebUI clients read this map directly and mutate it through
 * `/api/ai-annotations`; the host's sidecar observes the same map over `/ws`.
 */

export interface AiPresetInfo {
  /** Stable reference (`id` or legacy `name`), matching AiAnnotations.preset. */
  id: string;
  /** Human-readable preset name shown in selectors and badges. */
  name: string;
  readOnly?: boolean;
}

export interface AiAnnotationItem {
  id: string;
  /** Workspace-wide visible badge number assigned by NeoSetzer (0 until assigned). */
  number: number;
  path: string;
  /** UTF-16 offsets into `path`'s current Y.Text, or null once text is gone. */
  from: number | null;
  to: number | null;
  /** 1-based line span of `from`..`to` (excludes trailing newline line). */
  line: number | null;
  endLine: number | null;
  quote: string;
  comment: string;
  /** Canonical preset reference, or null for Custom (No Preset). */
  preset: string | null;
  /** True once delivered to the agent (History in NeoSetzer). */
  sent: boolean;
  author: string;
  login: string;
  createdAt: number;
  updatedAt: number;
}

/** Raw JSON value stored per key in `doc.getMap('aiAnnotations')`. */
export interface AiAnnotationStored {
  path: string;
  start: unknown;
  end: unknown;
  number?: number;
  quote?: string;
  comment?: string;
  preset?: string | null;
  sent?: boolean;
  author?: string;
  login?: string;
  createdAt?: number;
  updatedAt?: number;
}

function resolveRel(doc: Y.Doc, ytext: Y.Text | undefined, json: unknown): number | null {
  if (!json || !ytext) return null;
  try {
    const abs = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(json), doc);
    return abs && abs.type === ytext && typeof abs.index === 'number' ? abs.index : null;
  } catch {
    return null;
  }
}

export function aiAnnotationFromStored(id: string, raw: unknown, doc: Y.Doc): AiAnnotationItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as AiAnnotationStored;
  const path = String(s.path ?? '');
  if (!path) return null;
  const ytext = doc.getMap<Y.Text>('text').get(path);
  const text = ytext ? ytext.toString() : '';
  let from = resolveRel(doc, ytext, s.start);
  let to = resolveRel(doc, ytext, s.end);
  if (from === null || to === null || to <= from) { from = null; to = null; }
  let line: number | null = null;
  let endLine: number | null = null;
  if (from !== null && to !== null) {
    line = 1;
    for (let i = 0; i < from; i++) if (text.charCodeAt(i) === 10) line++;
    endLine = line;
    for (let i = from; i < to - 1; i++) if (text.charCodeAt(i) === 10) endLine++;
  }
  const preset = typeof s.preset === 'string' && s.preset ? s.preset : null;
  return {
    id,
    number: Number.isFinite(Number(s.number)) ? Number(s.number) : 0,
    path,
    from,
    to,
    line,
    endLine,
    quote: from !== null && to !== null ? text.slice(from, to) : String(s.quote ?? ''),
    comment: String(s.comment ?? ''),
    preset,
    sent: Boolean(s.sent),
    author: String(s.author ?? ''),
    login: String(s.login ?? ''),
    createdAt: Number(s.createdAt ?? 0),
    updatedAt: Number(s.updatedAt ?? 0),
  };
}

export function allAiAnnotations(doc: Y.Doc): AiAnnotationItem[] {
  const out: AiAnnotationItem[] = [];
  for (const [id, raw] of doc.getMap('aiAnnotations')) {
    const item = aiAnnotationFromStored(String(id), raw, doc);
    if (item) out.push(item);
  }
  return sortAiAnnotations(out);
}

/** Pending first (by visible number, then document order), then History (most recent first). */
export function sortAiAnnotations(list: AiAnnotationItem[]): AiAnnotationItem[] {
  return [...list].sort((a, b) => {
    if (a.sent !== b.sent) return a.sent ? 1 : -1;
    if (!a.sent) {
      if (a.number !== b.number) {
        if (a.number <= 0) return 1;
        if (b.number <= 0) return -1;
        return a.number - b.number;
      }
      if (a.path !== b.path) return a.path.localeCompare(b.path);
      return (a.from ?? Infinity) - (b.from ?? Infinity);
    }
    return (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt);
  });
}

export function aiPresets(doc: Y.Doc): AiPresetInfo[] {
  const raw = doc.getMap('aiAnnotationMeta').get('presets');
  if (!Array.isArray(raw)) return [];
  const out: AiPresetInfo[] = [];
  for (const p of raw) {
    if (!p || typeof p !== 'object') continue;
    const id = String((p as { id?: unknown }).id ?? '');
    const name = String((p as { name?: unknown }).name ?? '');
    if (id) out.push({ id, name: name || id, readOnly: Boolean((p as { readOnly?: unknown }).readOnly) });
  }
  return out;
}

export function aiPresetName(presets: AiPresetInfo[], reference: string | null | undefined): string {
  if (!reference) return '';
  return presets.find((p) => p.id === reference)?.name ?? reference;
}

export function aiAgentEnabled(doc: Y.Doc): boolean {
  const meta = doc.getMap('aiAnnotationMeta');
  if (!meta.has('aiEnabled')) return true;
  return Boolean(meta.get('aiEnabled'));
}
