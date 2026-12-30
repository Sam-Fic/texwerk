import { Compartment, EditorSelection, EditorState, type Extension } from '@codemirror/state';
import {
  EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection,
  dropCursor, rectangularSelection, crosshairCursor, highlightSpecialChars, Decoration, type DecorationSet,
  gutter, GutterMarker, showTooltip, type Tooltip,
} from '@codemirror/view';
import { RangeSet, StateEffect, StateField, type EditorState as State } from '@codemirror/state';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { searchKeymap, highlightSelectionMatches, openSearchPanel } from '@codemirror/search';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import {
  StreamLanguage, HighlightStyle, syntaxHighlighting, bracketMatching, indentOnInput, foldGutter, foldKeymap,
} from '@codemirror/language';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { tags as t } from '@lezer/highlight';
import * as Y from 'yjs';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import { vim, Vim, CodeMirror as VimCM } from '@replit/codemirror-vim';
import type { Awareness } from 'y-protocols/awareness';
import { extensionOf } from '@shared/files.ts';
import { icon } from './icons.ts';
import { h } from './ui.ts';
import { latexSupport, type LatexProject } from './latex.ts';
import { spellcheck } from './spellcheck.ts';
import { isProseFile } from '@shared/prose.ts';
import { getPrefs, onPrefsChange, type UserPrefs } from './prefs.ts';

/**
 * A CodeMirror view bound to one Y.Text. Remote carets and selections come
 * from y-codemirror's awareness integration; undo is per person (Y.UndoManager
 * only tracks this client's own edits), so undo never reverts a collaborator.
 */

const tokyo = HighlightStyle.define([
  { tag: [t.keyword, t.tagName], color: '#7aa2f7' },
  { tag: [t.atom, t.bool, t.special(t.variableName)], color: '#ff9e64' },
  { tag: [t.number], color: '#ff9e64' },
  { tag: [t.string, t.special(t.string)], color: '#9ece6a' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#565f89', fontStyle: 'italic' },
  { tag: [t.bracket, t.brace, t.squareBracket, t.paren], color: '#bb9af7' },
  { tag: [t.variableName, t.typeName], color: '#7dcfff' },
  { tag: [t.definition(t.variableName), t.function(t.variableName)], color: '#7dcfff' },
  { tag: [t.heading], color: '#e0af68', fontWeight: 'bold' },
  { tag: [t.meta, t.processingInstruction], color: '#e0af68' },
  { tag: [t.operator], color: '#89ddff' },
  { tag: [t.invalid], color: '#f7768e' },
]);

// Light theme syntax palette (Tokyo Night Day hues, high contrast on #f5f7fb).
export const tokyoLight = HighlightStyle.define([
  { tag: [t.keyword, t.tagName], color: '#2b5fd9' },
  { tag: [t.atom, t.bool, t.special(t.variableName), t.number], color: '#b4450a' },
  { tag: [t.string, t.special(t.string)], color: '#2e7d32' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#7b85a3', fontStyle: 'italic' },
  { tag: [t.bracket, t.brace, t.squareBracket, t.paren], color: '#7a3ea8' },
  { tag: [t.variableName, t.typeName], color: '#00708a' },
  { tag: [t.definition(t.variableName), t.function(t.variableName)], color: '#00708a' },
  { tag: [t.heading], color: '#94650d', fontWeight: 'bold' },
  { tag: [t.meta, t.processingInstruction], color: '#94650d' },
  { tag: [t.operator], color: '#1f6feb' },
  { tag: [t.invalid], color: '#cf2f4f' },
]);

function codeThemeExtensions(theme: 'dark' | 'light'): Extension[] {
  return [
    syntaxHighlighting(theme === 'light' ? tokyoLight : tokyo),
    EditorView.theme({}, { dark: theme !== 'light' }),
  ];
}

// Flash a line after a jump (from the log, SyncTeX, or following someone).
const flashEffect = StateEffect.define<number>();
const flashField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(flashEffect)) {
        const line = tr.state.doc.line(Math.max(1, Math.min(e.value, tr.state.doc.lines)));
        deco = Decoration.set([Decoration.line({ class: 'cm-flash-line' }).range(line.from)]);
      }
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// ------------------------------------------------------------ comments

/** A comment thread as the editor draws it. */
export interface CommentMark {
  id: string;
  from: number;
  to: number;
  color: string;
  replies: number;
}

const setCommentsEffect = StateEffect.define<CommentMark[]>();

class CommentMarker extends GutterMarker {
  readonly ids: string[];
  readonly color: string;
  readonly count: number;
  constructor(ids: string[], color: string, count: number) {
    super();
    this.ids = ids;
    this.color = color;
    this.count = count;
  }
  eq(other: CommentMarker): boolean {
    return other.ids.join() === this.ids.join() && other.color === this.color && other.count === this.count;
  }
  toDOM(): Node {
    const el = document.createElement('span');
    el.className = 'cm-comment-marker';
    el.dataset.threads = this.ids.join(' ');
    el.style.setProperty('--c', this.color);
    el.title = this.ids.length > 1 ? `${this.ids.length} comment threads` : `Comment${this.count > 1 ? ` · ${this.count} messages` : ''}`;
    el.append(icon('chat-1-fill', 12));
    if (this.ids.length > 1) el.append(h('span', { class: 'marker-count' }, String(this.ids.length)));
    return el;
  }
}

const commentsField = StateField.define<{ marks: CommentMark[]; deco: DecorationSet; gutter: RangeSet<GutterMarker> }>({
  create: () => ({ marks: [], deco: Decoration.none, gutter: RangeSet.empty }),
  update(value, tr) {
    let marks = value.marks;
    for (const e of tr.effects) if (e.is(setCommentsEffect)) marks = e.value;
    if (marks === value.marks && !tr.docChanged) return value;
    if (marks === value.marks) {
      // Follow typing until the next authoritative update from the Y.Doc.
      return { marks, deco: value.deco.map(tr.changes), gutter: value.gutter.map(tr.changes) };
    }
    return build(marks, tr.state);
  },
  provide: (f) => [
    EditorView.decorations.from(f, (v) => v.deco),
    gutter({ class: 'cm-comment-gutter', markers: (view) => view.state.field(f).gutter }),
  ],
});

function build(marks: CommentMark[], state: State) {
  const len = state.doc.length;
  const ranges = [];
  const byLine = new Map<number, { ids: string[]; color: string; count: number }>();
  for (const m of marks) {
    const from = Math.max(0, Math.min(m.from, len));
    const to = Math.max(from, Math.min(m.to, len));
    if (to > from) {
      ranges.push(Decoration.mark({
        class: 'cm-comment-range',
        attributes: { 'data-thread': m.id, style: `--c:${m.color}` },
      }).range(from, to));
    }
    const line = state.doc.lineAt(from).from;
    const entry = byLine.get(line) ?? { ids: [], color: m.color, count: 0 };
    entry.ids.push(m.id);
    entry.count += m.replies;
    byLine.set(line, entry);
  }
  const gutterMarks = [...byLine.entries()].sort((a, b) => a[0] - b[0])
    .map(([pos, e]) => new CommentMarker(e.ids, e.color, e.count).range(pos));
  return { marks, deco: Decoration.set(ranges, true), gutter: RangeSet.of(gutterMarks, true) };
}

/** The little Comment / AI Annotation buttons beside a non-empty selection. */
const tipRefreshEffect = StateEffect.define<null>();

interface SelectionTipGate {
  /** While true (finger down on text/handles, or selection still settling) the tip stays hidden. */
  isSuppressed(): boolean;
  /** Called from a tooltip update so the gate can notice a selection change while settling. */
  onShownUpdate(): void;
}

function commentTooltip(onComment: () => void, onAiAnnotate?: () => void, gate?: SelectionTipGate) {
  return StateField.define<readonly Tooltip[]>({
    create: () => [],
    update(value, tr) {
      const sel = tr.state.selection.main;
      const selectionChanged = !tr.startState.selection.eq(tr.state.selection);
      if (sel.empty || gate?.isSuppressed()) return [];
      // While the selection is actively changing (e.g. native handle drag), do
      // not rebuild or reposition the tooltip on every intermediate range.
      if (!selectionChanged && !tr.effects.some((e) => e.is(tipRefreshEffect)) && value.length) return value;
      gate?.onShownUpdate();
      return [{
        // Anchor to a fixed end (start of the range) rather than `head`, which
        // is the moving handle on touch devices. getCoords below clamps this
        // anchor into the visible scrollport when lines scroll horizontally
        // (soft wrap is off, so sel.from may sit far left of the viewport).
        pos: sel.from,
        above: true,
        strictSide: false,
        arrow: false,
        clip: false,
        create: (view) => {
          const dom = document.createElement('div');
          dom.className = 'cm-comment-tip cm-tip-group';
          const b = document.createElement('button');
          b.type = 'button';
          b.append(icon('chat-1-line', 12), 'Comment');
          b.title = 'Comment on the selected text (Ctrl+Alt+M)';
          b.addEventListener('mousedown', (e) => { e.preventDefault(); onComment(); });
          dom.append(b);
          if (onAiAnnotate) {
            const ai = document.createElement('button');
            ai.type = 'button';
            ai.className = 'cm-ai-tip-btn';
            ai.append(icon('sparkling-line', 12), 'AI');
            ai.title = 'Add a NeoSetzer AI annotation on the selected text (Ctrl+Alt+A)';
            ai.addEventListener('mousedown', (e) => { e.preventDefault(); onAiAnnotate(); });
            dom.append(ai);
          }
          const getCoords = () => {
            const s = view.state.selection.main;
            const sc = view.scrollDOM.getBoundingClientRect();
            const visL = sc.left + 8, visR = Math.max(sc.left + 8, sc.right - 8);
            const candidates = [s.from, s.head, (s.from + s.to) >> 1];
            let anchor: { left: number; right: number; top: number; bottom: number } | null = null;
            for (const p of candidates) {
              const c = view.coordsAtPos(p);
              if (c && c.bottom > sc.top && c.top < sc.bottom) {
                if (c.right >= visL && c.left <= visR) { anchor = c; break; }
                if (!anchor) anchor = c;
              }
            }
            if (!anchor) anchor = view.coordsAtPos(s.head) ?? view.coordsAtPos(s.from);
            if (!anchor) {
              const base = view.contentDOM.getBoundingClientRect();
              anchor = { left: base.left, right: base.left, top: base.top + 40, bottom: base.top + 60 };
            }
            const x = Math.max(visL, Math.min(anchor.left, visR));
            return { left: x, right: x, top: anchor.top, bottom: anchor.bottom };
          };
          return { dom, getCoords };
        },
      }];
    },
    provide: (f) => showTooltip.computeN([f], (state) => state.field(f)),
  });
}

// --------------------------------------------------------- AI annotations

/** A NeoSetzer AI annotation range as the editor draws it (unsent only). */
export interface AiMark {
  id: string;
  from: number;
  to: number;
  number: number;
  tooltip: string;
}

const AI_COLOR = '#e5a50a';
const setAiEffect = StateEffect.define<AiMark[]>();

class AiMarker extends GutterMarker {
  readonly ids: string[];
  readonly label: string;
  readonly tooltip: string;
  constructor(ids: string[], label: string, tooltip: string) {
    super();
    this.ids = ids;
    this.label = label;
    this.tooltip = tooltip;
  }
  eq(other: AiMarker): boolean {
    return other.ids.join() === this.ids.join() && other.label === this.label && other.tooltip === this.tooltip;
  }
  toDOM(): Node {
    const el = document.createElement('span');
    el.className = 'cm-ai-marker';
    el.dataset.aiIds = this.ids.join(' ');
    el.title = this.tooltip;
    el.textContent = this.label;
    return el;
  }
}

const aiField = StateField.define<{ marks: AiMark[]; deco: DecorationSet; gutter: RangeSet<GutterMarker> }>({
  create: () => ({ marks: [], deco: Decoration.none, gutter: RangeSet.empty }),
  update(value, tr) {
    let marks = value.marks;
    for (const e of tr.effects) if (e.is(setAiEffect)) marks = e.value;
    if (marks === value.marks && !tr.docChanged) return value;
    if (marks === value.marks) {
      return { marks, deco: value.deco.map(tr.changes), gutter: value.gutter.map(tr.changes) };
    }
    const len = tr.state.doc.length;
    const ranges = [];
    const byLine = new Map<number, AiMark[]>();
    for (const m of marks) {
      const from = Math.max(0, Math.min(m.from, len));
      const to = Math.max(from, Math.min(m.to, len));
      if (to > from) {
        ranges.push(Decoration.mark({
          class: 'cm-ai-range',
          attributes: { 'data-ai-id': m.id, 'data-ai-tip': m.tooltip, title: m.tooltip, style: `--c:${AI_COLOR}` },
        }).range(from, to));
      }
      const linePos = tr.state.doc.lineAt(from).from;
      byLine.set(linePos, [...(byLine.get(linePos) ?? []), m]);
    }
    const gutterMarks = [...byLine.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([pos, items]) => {
        const label = items.length > 1 ? String(items.length) : String(items[0].number || 'AI');
        const tip = items.map((m) => m.tooltip).join('\n\n');
        return new AiMarker(items.map((m) => m.id), label, tip).range(pos);
      });
    return { marks, deco: Decoration.set(ranges, true), gutter: RangeSet.of(gutterMarks, true) };
  },
  provide: (f) => [
    EditorView.decorations.from(f, (v) => v.deco),
    gutter({ class: 'cm-ai-gutter', markers: (view) => view.state.field(f).gutter }),
  ],
});

// ------------------------------------------------------------ provenance

/** A run of text and who last wrote it, as the Authors view draws it. */
export interface AuthorMark {
  from: number;
  to: number;
  color: string;
  label: string;
}

const setAuthorsEffect = StateEffect.define<AuthorMark[] | null>();

const authorsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    for (const e of tr.effects) {
      if (e.is(setAuthorsEffect)) {
        if (!e.value) return Decoration.none;
        const len = tr.state.doc.length;
        return Decoration.set(e.value
          .filter((m) => m.to > m.from && m.from < len)
          .map((m) => Decoration.mark({
            class: 'cm-author',
            attributes: { title: m.label, style: `--c:${m.color}` },
          }).range(m.from, Math.min(m.to, len))), true);
      }
    }
    return tr.docChanged ? deco.map(tr.changes) : deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// ------------------------------------------------------------ vim

// Vim's u / Ctrl-R go through CodeMirror's own history, which the editor
// doesn't have: undo is the Y.UndoManager's (per person).
const [yUndo, yRedo] = [yUndoManagerKeymap[0].run!, yUndoManagerKeymap[1].run!];
VimCM.commands.undo = (cm: { cm6: EditorView }) => { yUndo(cm.cm6); };
VimCM.commands.redo = (cm: { cm6: EditorView }) => { yRedo(cm.cm6); };
// :w compiles, like Ctrl+S.
const vimSave = new WeakMap<EditorView, () => void>();
Vim.defineEx('write', 'w', (cm: { cm6: EditorView }) => vimSave.get(cm.cm6)?.());

export interface CodeEditorOptions {
  path: string;
  ytext: Y.Text;
  awareness: Awareness;
  onCursor: (line: number, col: number) => void;
  onCompile: () => void;
  /** Show the cursor's line (or `line`, double-clicked) in the PDF. */
  onSyncToPdf: (line?: number) => void;
  readOnly?: boolean;
  /** The rest of the project, for completing labels, citations and files. */
  project?: Omit<LatexProject, 'path'>;
  /** Vim keybindings. */
  vim?: boolean;
  /** Spelling and grammar checking (prose files only). */
  spellcheck?: boolean;
  /** Start a comment on the selection. */
  onComment?: (from: number, to: number, rect: DOMRect) => void;
  /** Open the given thread(s), shown next to `rect`. */
  onOpenThread?: (ids: string[], rect: DOMRect) => void;
  /** Start a NeoSetzer AI annotation on the selection. */
  onAiAnnotate?: (from: number, to: number, rect: DOMRect) => void;
  /** Open a NeoSetzer AI annotation by id. */
  onOpenAiAnnotation?: (id: string, rect: DOMRect) => void;
  /** Restore the caret and scroll position from a previous visit (refresh). */
  restore?: { anchor: number; scrollTop: number };
  /** Remember the caret and scroll position for the next visit. */
  onViewState?: (anchor: number, scrollTop: number) => void;
  /** Called whenever the undo/redo stacks change, so buttons can follow. */
  onHistory?: (state: { canUndo: boolean; canRedo: boolean }) => void;
}

/** Wrap each selection in `cmd{…}`, or insert `cmd{}` with the caret inside. */
function wrapWith(cmd: string) {
  return (view: EditorView): boolean => {
    if (view.state.readOnly) return false;
    view.dispatch(view.state.changeByRange((r) => ({
      changes: [{ from: r.from, insert: `${cmd}{` }, { from: r.to, insert: '}' }],
      range: r.empty
        ? EditorSelection.cursor(r.from + cmd.length + 1)
        : EditorSelection.range(r.from + cmd.length + 1, r.to + cmd.length + 1),
    })));
    return true;
  };
}

export class CodeEditor {
  readonly view: EditorView;
  readonly path: string;
  private readonly undoManager: Y.UndoManager;
  private readonly vimMode = new Compartment();
  private readonly spellMode = new Compartment();
  private readonly wrapMode = new Compartment();
  private readonly themeMode = new Compartment();
  private prefsCleanup: () => void = () => {};
  private readonly prose: boolean;
  private readonly flushState: () => void;
  private readonly onHistory?: (state: { canUndo: boolean; canRedo: boolean }) => void;
  private readonly historyListener: () => void;
  private tipSuppressed = false;
  private tipSettleTimer = 0;
  private readonly tipGateCleanup: () => void = () => {};

  constructor(parent: HTMLElement, opts: CodeEditorOptions) {
    this.path = opts.path;
    this.undoManager = new Y.UndoManager(opts.ytext);
    this.prose = isProseFile(opts.path);
    const ext = extensionOf(opts.path);
    const language: Extension[] = ['tex', 'sty', 'cls', 'ltx', 'bib', 'bbx', 'cbx', 'dtx', 'tikz'].includes(ext)
      ? [
          StreamLanguage.define(stex), latexSupport({ path: opts.path, texts: () => [], files: () => [], ...opts.project }),
          keymap.of([
            { key: 'Mod-i', preventDefault: true, run: wrapWith('\\emph') },
            { key: 'Mod-b', preventDefault: true, run: wrapWith('\\textbf') },
          ]),
        ]
      : [];
    let saveTimer = 0;
    const scheduleSave = () => {
      if (!opts.onViewState) return;
      window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => opts.onViewState!(this.view.state.selection.main.head, this.view.scrollDOM.scrollTop), 120);
    };
    this.flushState = () => {
      window.clearTimeout(saveTimer);
      if (opts.onViewState) opts.onViewState(this.view.state.selection.main.head, this.view.scrollDOM.scrollTop);
    };
    const state = EditorState.create({
      doc: opts.ytext.toString(),
      extensions: [
        // Vim goes before every other keymap.
        this.vimMode.of(opts.vim ? vim({ status: true }) : []),
        lineNumbers(),
        foldGutter(),
        highlightSpecialChars(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        rectangularSelection(),
        crosshairCursor(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        highlightSelectionMatches(),
        this.themeMode.of(codeThemeExtensions(getPrefs().theme)),
        // Default off: long formulas scroll horizontally inside .cm-scroller.
        // User can enable soft wrap in Settings; toggled live via Compartment.
        this.wrapMode.of(getPrefs().wordWrap ? EditorView.lineWrapping : []),
        // Read-only refuses edits but keeps the caret and keyboard selection,
        // so viewers can still select text to comment on.
        EditorState.readOnly.of(Boolean(opts.readOnly)),
        flashField,
        authorsField,
        commentsField,
        aiField,
        commentTooltip(
          () => this.startComment(),
          opts.onAiAnnotate ? () => this.startAiAnnotate() : undefined,
          { isSuppressed: () => this.tipSuppressed, onShownUpdate: () => {} },
        ),
        EditorView.domEventHandlers({
          // Comment and AI highlights stay ordinary editable text: a click
          // only places the caret. Threads open from the gutter markers (or
          // the comments list / PDF pins), so editing commented text is never
          // interrupted by a popover stealing focus.
          // Double-click still selects the word, and also shows it in the PDF.
          dblclick: (e, view) => {
            const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
            if (pos !== null) opts.onSyncToPdf(view.state.doc.lineAt(pos).number);
            return false;
          },
        }),
        ...language,
        this.spellMode.of(opts.spellcheck && this.prose ? spellcheck() : []),
        keymap.of([
          { key: 'Mod-s', preventDefault: true, run: () => { opts.onCompile(); return true; } },
          { key: 'Mod-Enter', preventDefault: true, run: () => { opts.onCompile(); return true; } },
          { key: 'Mod-Alt-ArrowRight', preventDefault: true, run: () => { opts.onSyncToPdf(); return true; } },
          { key: 'Mod-Alt-m', preventDefault: true, run: () => { this.startComment(); return true; } },
          { key: 'Mod-Alt-a', preventDefault: true, run: () => { this.startAiAnnotate(); return true; } },
          ...closeBracketsKeymap,
          ...yUndoManagerKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...foldKeymap,
          indentWithTab,
        ]),
        yCollab(opts.ytext, opts.awareness, { undoManager: this.undoManager }),
        EditorView.updateListener.of((update) => {
          if (update.selectionSet || update.docChanged) {
            const head = update.state.selection.main.head;
            const line = update.state.doc.lineAt(head);
            opts.onCursor(line.number, head - line.from + 1);
            if (update.selectionSet) scheduleSave();
          }
        }),
      ],
    });
    this.view = new EditorView({ state, parent });
    this.prefsCleanup = onPrefsChange((p) => this.applyPrefs(p));
    // Hide the Comment/AI tooltip while a finger (or mouse) is dragging native
    // selection handles, and only bring it back once the selection settles.
    // Otherwise the tooltip follows the handle under the finger and interrupts
    // the drag on Android/touch devices.
    const hideTip = () => {
      this.tipSuppressed = true;
      window.clearTimeout(this.tipSettleTimer);
      // Force tooltip field to drop its current tooltip immediately.
      if (this.view.state.selection.main) this.view.dispatch({ effects: tipRefreshEffect.of(null) });
    };
    const scheduleTipShow = () => {
      window.clearTimeout(this.tipSettleTimer);
      this.tipSettleTimer = window.setTimeout(() => {
        this.tipSuppressed = false;
        if (this.view.state.selection.main.empty) return;
        this.view.dispatch({ effects: tipRefreshEffect.of(null) });
      }, 450);
    };
    const onDocPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      if ((e.target as HTMLElement | null)?.closest?.('.cm-comment-tip')) return;
      hideTip();
    };
    const onPointerRelease = () => {
      if (this.tipSuppressed) scheduleTipShow();
    };
    const onSelectionChange = () => {
      // Trailing native selection updates right after releasing a handle.
      if (this.tipSuppressed && this.tipSettleTimer) scheduleTipShow();
    };
    document.addEventListener('pointerdown', onDocPointerDown, true);
    window.addEventListener('pointerup', onPointerRelease, true);
    window.addEventListener('pointercancel', onPointerRelease, true);
    window.addEventListener('blur', onPointerRelease);
    document.addEventListener('selectionchange', onSelectionChange);
    this.tipGateCleanup = () => {
      window.clearTimeout(this.tipSettleTimer);
      document.removeEventListener('pointerdown', onDocPointerDown, true);
      window.removeEventListener('pointerup', onPointerRelease, true);
      window.removeEventListener('pointercancel', onPointerRelease, true);
      window.removeEventListener('blur', onPointerRelease);
      document.removeEventListener('selectionchange', onSelectionChange);
    };
    // The undo stack is the truth for the buttons: it grows when this person
    // types, shrinks when they undo, and the redo stack follows.
    this.onHistory = opts.onHistory;
    this.historyListener = () => this.onHistory?.({ canUndo: this.undoManager.canUndo(), canRedo: this.undoManager.canRedo() });
    this.undoManager.on('stack-item-added', this.historyListener);
    this.undoManager.on('stack-item-popped', this.historyListener);
    this.undoManager.on('stack-item-updated', this.historyListener);
    this.undoManager.on('stack-cleared', this.historyListener);
    this.historyListener();
    if (opts.restore) {
      const anchor = Math.max(0, Math.min(opts.restore.anchor, this.view.state.doc.length));
      const top = Math.max(0, opts.restore.scrollTop);
      this.view.dispatch({ selection: { anchor } });
      this.view.scrollDOM.scrollTop = top;
      // CodeMirror finishes measuring after the first frame; keep the restored place.
      requestAnimationFrame(() => {
        if (this.view.scrollDOM.isConnected) this.view.scrollDOM.scrollTop = top;
      });
    }
    this.view.scrollDOM.addEventListener('scroll', scheduleSave, { passive: true });
    vimSave.set(this.view, opts.onCompile);
    this.onComment = opts.onComment;
    // Gutter markers sit outside the content DOM that CodeMirror's own
    // handlers cover, so listen on the whole editor.
    this.view.dom.addEventListener('mousedown', (e) => {
      const aiMarker = (e.target as HTMLElement).closest('.cm-ai-marker') as HTMLElement | null;
      if (aiMarker) {
        e.preventDefault();
        const first = aiMarker.dataset.aiIds!.split(' ')[0];
        opts.onOpenAiAnnotation?.(first, aiMarker.getBoundingClientRect());
        return;
      }
      const marker = (e.target as HTMLElement).closest('.cm-comment-marker') as HTMLElement | null;
      if (!marker) return;
      e.preventDefault();
      opts.onOpenThread?.(marker.dataset.threads!.split(' '), marker.getBoundingClientRect());
    });
    this.onAiAnnotate = opts.onAiAnnotate;
  }

  private readonly onComment?: (from: number, to: number, rect: DOMRect) => void;
  private readonly onAiAnnotate?: (from: number, to: number, rect: DOMRect) => void;

  private startComment(): void {
    const sel = this.view.state.selection.main;
    if (sel.empty || !this.onComment) return;
    const coords = this.view.coordsAtPos(sel.to) ?? this.view.coordsAtPos(sel.from);
    const rect = coords ? new DOMRect(coords.left, coords.top, 1, coords.bottom - coords.top) : this.view.dom.getBoundingClientRect();
    this.onComment(sel.from, sel.to, rect);
  }

  private startAiAnnotate(): void {
    const sel = this.view.state.selection.main;
    if (sel.empty || !this.onAiAnnotate) return;
    const coords = this.view.coordsAtPos(sel.to) ?? this.view.coordsAtPos(sel.from);
    const rect = coords ? new DOMRect(coords.left, coords.top, 1, coords.bottom - coords.top) : this.view.dom.getBoundingClientRect();
    this.onAiAnnotate(sel.from, sel.to, rect);
  }

  setVim(on: boolean): void {
    this.view.dispatch({ effects: this.vimMode.reconfigure(on ? vim({ status: true }) : []) });
  }

  setSpellcheck(on: boolean): void {
    this.view.dispatch({ effects: this.spellMode.reconfigure(on && this.prose ? spellcheck() : []) });
  }

  private applyPrefs(p: UserPrefs): void {
    this.view.dispatch({
      effects: [
        this.wrapMode.reconfigure(p.wordWrap ? EditorView.lineWrapping : []),
        this.themeMode.reconfigure(codeThemeExtensions(p.theme)),
      ],
    });
  }

  /** Colour the text by author; null turns the view off. */
  setAuthors(marks: AuthorMark[] | null): void {
    this.view.dispatch({ effects: setAuthorsEffect.of(marks) });
  }

  setComments(marks: CommentMark[]): void {
    this.view.dispatch({ effects: setCommentsEffect.of(marks) });
  }

  setAiMarks(marks: AiMark[]): void {
    this.view.dispatch({ effects: setAiEffect.of(marks) });
  }

  currentLine(): number {
    return this.view.state.doc.lineAt(this.view.state.selection.main.head).number;
  }

  /**
   * Undo the last change this person made. The history is per person, so a
   * collaborator's edits are never undone (same as Ctrl+Z).
   */
  undo(): boolean {
    if (!this.undoManager.canUndo()) return false;
    const focused = this.view.hasFocus;
    yUndo(this.view);
    if (focused) this.view.focus();
    return true;
  }

  /** Redo what was just undone (Ctrl+Y / Ctrl+Shift+Z). */
  redo(): boolean {
    if (!this.undoManager.canRedo()) return false;
    const focused = this.view.hasFocus;
    yRedo(this.view);
    if (focused) this.view.focus();
    return true;
  }

  /** The file's search bar (what Ctrl+F opens inside the editor). */
  openSearch(): void {
    this.view.focus();
    openSearchPanel(this.view);
  }

  goToLine(line: number, focus = true, column?: number): void {
    const doc = this.view.state.doc;
    const target = doc.line(Math.max(1, Math.min(line, doc.lines)));
    const anchor = typeof column === 'number' && Number.isFinite(column)
      ? Math.min(target.to, target.from + Math.max(0, Math.floor(column) - 1))
      : target.from;
    this.view.dispatch({
      selection: { anchor },
      effects: [EditorView.scrollIntoView(anchor, { y: 'center' }), flashEffect.of(target.number)],
    });
    if (focus) this.view.focus();
  }

  /** Put the caret at a comment's text, scroll it to the middle and flash it. */
  selectRange(from: number, to: number): void {
    const len = this.view.state.doc.length;
    const a = Math.max(0, Math.min(from, len));
    const b = Math.max(a, Math.min(to, len));
    this.view.dispatch({
      // A caret, not a selection: the commented text is already highlighted,
      // and a selection would pop up the Comment button.
      selection: { anchor: a },
      effects: [EditorView.scrollIntoView(b > a ? a : a, { y: 'center' }), flashEffect.of(this.view.state.doc.lineAt(a).number)],
    });
    this.view.focus();
  }

  revealPosition(pos: number): void {
    const clamped = Math.max(0, Math.min(pos, this.view.state.doc.length));
    const line = this.view.state.doc.lineAt(clamped).number;
    this.view.dispatch({ effects: [EditorView.scrollIntoView(clamped, { y: 'center' }), flashEffect.of(line)] });
  }

  /** Current caret offset and scroll position, for saving across a refresh. */
  viewState(): { anchor: number; scrollTop: number } {
    return { anchor: this.view.state.selection.main.head, scrollTop: this.view.scrollDOM.scrollTop };
  }

  /** Write the current caret/scroll position immediately (e.g. before unload). */
  flushViewState(): void {
    this.flushState();
  }

  destroy(): void {
    this.flushState();
    this.prefsCleanup();
    this.tipGateCleanup();
    this.view.destroy();
    this.undoManager.off('stack-item-added', this.historyListener);
    this.undoManager.off('stack-item-popped', this.historyListener);
    this.undoManager.off('stack-item-updated', this.historyListener);
    this.undoManager.off('stack-cleared', this.historyListener);
    this.undoManager.destroy();
  }
}
