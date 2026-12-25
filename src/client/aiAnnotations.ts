import type * as Y from 'yjs';
import {
  aiAgentEnabled, aiPresetName, aiPresets, allAiAnnotations, type AiAnnotationItem, type AiPresetInfo,
} from '@shared/aiAnnotations.ts';
import { api, confirmDialog, formatTime, h, toast } from './ui.ts';

/**
 * NeoSetzer AI annotations in the browser: the "AI" right-hand tab, popovers
 * anchored in the source editor or on a PDF badge, and the composer for new
 * AI annotations.
 *
 * The source of truth for annotations on the host is NeoSetzer's per-document
 * `AiAnnotations` model; both sides meet in `Y.Doc`'s `aiAnnotations` map. WebUI
 * reads it live via Yjs and sends every mutation through `/api/ai-annotations`,
 * so viewers can draft annotations too. Sending to the agent is dispatched by
 * NeoSetzer (`AnnotationSender`), and its result comes back on
 * `aiAnnotationMeta.result` as a toast here.
 */

export interface AiAnnotationsOptions {
  project: () => string;
  doc: Y.Doc;
  /** Whether this user may dispatch annotations to the host's AI agent (edit role). */
  canSend: () => boolean;
  /** Open the file and jump to the annotation's range in the source editor. */
  reveal: (item: AiAnnotationItem) => void;
  /** Called whenever annotations or visibility settings change (highlights, pins). */
  onChange: () => void;
}

const SHOW_KEY = 'texwerk-show-ai-annotations';
const AI_COLOR = '#e5a50a';

export class AiAnnotationsPanel {
  readonly panel = h('div', { class: 'comments-view ai-view' });
  private readonly opts: AiAnnotationsOptions;
  private items: AiAnnotationItem[] = [];
  private presets: AiPresetInfo[] = [];
  private agentEnabled = true;
  private filter: 'pending' | 'all' = 'pending';
  private popover: HTMLElement | null = null;
  private popoverAnnotation: string | null = null;
  private popoverEdit = false;
  private selected: string | null = null;
  private editingId: string | null = null;
  private knownResultKeys = new Set<string>();
  private resultsSeeded = false;
  show = true;

  constructor(opts: AiAnnotationsOptions) {
    this.opts = opts;
    try { this.show = localStorage.getItem(SHOW_KEY) !== '0'; } catch { /* default on */ }
    let queued = false;
    const schedule = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; this.refresh(); });
    };
    opts.doc.getMap('aiAnnotations').observeDeep(schedule);
    opts.doc.getMap('aiAnnotationMeta').observeDeep(schedule);
    let textTimer: number | undefined;
    opts.doc.getMap('text').observeDeep(() => {
      window.clearTimeout(textTimer);
      textTimer = window.setTimeout(() => { if (this.items.length) this.refresh(); }, 400);
    });
    document.addEventListener('mousedown', (e) => {
      const target = e.target as HTMLElement | null;
      if (!this.popover || !target) return;
      // Keep the selection tooltip (.cm-comment-tip holds both Comment and ✨ AI)
      // out of outside-click closing: otherwise the button's mousedown opens the
      // composer and bubbling to document closes it in the very same click.
      if (this.popover.contains(target) || target.closest('.cm-ai-marker, .cm-ai-range, .pdf-ai-pin, .pdf-ai-mark, .ai-popover, .cm-comment-tip')) return;
      this.closePopover();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.popover && !document.querySelector('.backdrop')) {
        e.stopPropagation();
        this.closePopover();
      }
    });
    // Never leave a half-typed instruction stuck if focus moved elsewhere.
    this.panel.addEventListener('focusout', () => {
      window.setTimeout(() => {
        if (!this.isTypingInside(this.panel)) this.renderPanel();
      }, 80);
    });
    queueMicrotask(() => this.refresh());
  }

  all(): AiAnnotationItem[] {
    return this.items;
  }

  find(id: string): AiAnnotationItem | undefined {
    return this.items.find((a) => a.id === id);
  }

  get pendingCount(): number {
    return this.items.filter((a) => !a.sent).length;
  }

  /** Unsent annotations with text still attached — drawn in editor and PDF. */
  visible(path?: string): AiAnnotationItem[] {
    if (!this.show) return [];
    return this.items.filter((a) => !a.sent && a.from !== null && a.to !== null && a.to > a.from && (!path || a.path === path));
  }

  setShow(show: boolean): void {
    this.show = show;
    try { localStorage.setItem(SHOW_KEY, show ? '1' : '0'); } catch { /* ignore */ }
    this.renderPanel();
    this.opts.onChange();
  }

  private isTypingInside(root: HTMLElement | null): boolean {
    if (!root) return false;
    const active = document.activeElement as HTMLElement | null;
    if (!active || !root.contains(active)) return false;
    return active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || active.tagName === 'INPUT';
  }

  private refresh(): void {
    this.items = allAiAnnotations(this.opts.doc);
    this.presets = aiPresets(this.opts.doc);
    this.agentEnabled = aiAgentEnabled(this.opts.doc);
    this.checkResults();
    if (!this.isTypingInside(this.panel)) this.renderPanel();
    if (this.popover && this.popoverAnnotation) {
      const a = this.items.find((x) => x.id === this.popoverAnnotation);
      if (!a) this.closePopover();
      else if (!this.isTypingInside(this.popover)) {
        this.popover.replaceChildren(...(this.popoverEdit ? this.editBody(a) : this.itemBody(a, true)));
      }
    }
    this.opts.onChange();
  }

  private checkResults(): void {
    const r = this.opts.doc.getMap('aiAnnotationMeta').get('result') as { cid?: unknown; ts?: unknown; ok?: unknown; message?: unknown } | undefined;
    if (!r || typeof r !== 'object') return;
    const key = `${String(r.ts ?? 0)}:${String(r.cid ?? '')}`;
    if (!this.resultsSeeded) {
      // Only toast results that arrive after this page loaded.
      this.resultsSeeded = true;
      this.knownResultKeys.add(key);
      return;
    }
    if (this.knownResultKeys.has(key)) return;
    this.knownResultKeys.add(key);
    if (this.knownResultKeys.size > 60) {
      const first = this.knownResultKeys.values().next().value;
      if (first) this.knownResultKeys.delete(first);
    }
    const message = String(r.message ?? '').trim();
    if (message) toast(message, r.ok === false ? 'bad' : 'ok', 4500);
  }

  private async act(body: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    try {
      return await api<Record<string, unknown>>('POST', `/api/ai-annotations?project=${encodeURIComponent(this.opts.project())}`, body);
    } catch (err) {
      toast((err as Error).message, 'bad');
      return null;
    }
  }

  private presetSelect(current: string | null): HTMLSelectElement {
    const select = h('select', { class: 'ai-preset-select', title: 'Preset instruction (from NeoSetzer Preferences)' }) as HTMLSelectElement;
    select.append(h('option', { value: '', selected: !current }, 'Custom (No Preset)'));
    for (const p of this.presets) {
      select.append(h('option', { value: p.id, selected: p.id === current }, p.name));
    }
    select.addEventListener('keydown', (e) => e.stopPropagation());
    return select;
  }

  private itemBody(a: AiAnnotationItem, inPopover: boolean): Node[] {
    const where = a.from === null
      ? `${a.path} · text deleted`
      : `${a.path}:${a.line}${a.endLine && a.line && a.endLine !== a.line ? `–${a.endLine}` : ''}`;
    const presetLabel = aiPresetName(this.presets, a.preset) || 'Custom';
    const head = h('div', { class: 'thread-head ai-head' },
      h('span', { class: 'ai-badge', title: `NeoSetzer AI annotation #${a.number || ''}` }, `AI #${a.number || '…'}`),
      h('span', { class: 'thread-where', title: 'Go to the annotated source' }, where),
      h('span', { class: 'spacer' }),
      h('span', { class: 'ai-preset-label', title: 'Preset instruction' }, presetLabel));
    head.querySelector('.thread-where')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.reveal(a);
    });

    const buttons: Node[] = [];
    if (this.opts.canSend()) {
      buttons.push(h('button', {
        class: a.sent ? 'ghost icon' : 'primary ai-send-one',
        title: a.sent ? 'Send this annotation to the agent again' : 'Send this annotation to the NeoSetzer agent now',
        onclick: (e: Event) => {
          e.stopPropagation();
          void this.act({ op: 'send', id: a.id });
        },
      }, a.sent ? 'Resend' : 'Send'));
    }
    if (a.sent) {
      buttons.push(h('button', {
        class: 'ghost icon', title: 'Move back to pending: re-highlights the text in NeoSetzer and WebUI',
        onclick: (e: Event) => { e.stopPropagation(); void this.act({ op: 'update', id: a.id, sent: false }); },
      }, 'Restore'));
    }
    buttons.push(h('button', {
      class: 'ghost icon', title: 'Edit instruction and preset',
      onclick: (e: Event) => {
        e.stopPropagation();
        if (inPopover) {
          this.popoverEdit = true;
          if (this.popover) this.popover.replaceChildren(...this.editBody(a));
        } else {
          this.editingId = a.id;
          this.renderPanel();
        }
      },
    }, 'Edit'));
    buttons.push(h('button', {
      class: 'ghost icon ai-delete', title: 'Delete this AI annotation in both WebUI and NeoSetzer',
      onclick: (e: Event) => {
        e.stopPropagation();
        void confirmDialog('Delete AI annotation', 'Remove this AI annotation from NeoSetzer and the web session?', 'Delete', true)
          .then((ok) => { if (ok) void this.act({ op: 'delete', id: a.id }).then((res) => { if (res && inPopover) this.closePopover(); }); });
      },
    }, 'Delete'));

    const actions = h('div', { class: 'ai-card-actions' }, ...buttons);
    const quote = h('div', { class: 'thread-quote', title: a.quote }, a.quote.length > 200 ? `${a.quote.slice(0, 200)}…` : a.quote);
    quote.addEventListener('click', (e) => { e.stopPropagation(); this.reveal(a); });
    const commentText = a.comment.trim()
      ? a.comment
      : (a.preset ? `Run preset "${presetLabel}"` : '(no instructions)');
    const commentEl = h('div', { class: `msg-text ai-comment${a.comment.trim() ? '' : ' muted'}` }, commentText);
    const metaLine = h('div', { class: 'ai-meta' },
      a.sent
        ? `Sent · ${formatTime(a.updatedAt || a.createdAt)} · waiting for agent`
        : `Drafted by ${a.author || 'NeoSetzer'}`);

    return [head, quote, commentEl, actions, metaLine];
  }

  private editBody(a: AiAnnotationItem): Node[] {
    const presetSelect = this.presetSelect(a.preset);
    const box = h('textarea', { class: 'reply-box ai-edit-box', rows: '3', placeholder: 'Instructions for the AI (optional when a preset is chosen)…' }) as HTMLTextAreaElement;
    box.value = a.comment;
    box.addEventListener('keydown', (e) => e.stopPropagation());
    const save = h('button', { class: 'primary' }, 'Save');
    const cancel = h('button', {}, 'Cancel');
    save.addEventListener('click', () => {
      const comment = box.value.trim();
      const preset = presetSelect.value || null;
      if (!comment && !preset) { box.focus(); toast('Add an instruction or choose a preset', 'bad'); return; }
      save.setAttribute('disabled', 'true');
      void this.act({ op: 'update', id: a.id, comment, preset }).then((res) => {
        save.removeAttribute('disabled');
        if (!res) return;
        this.editingId = null;
        if (this.popoverAnnotation === a.id) {
          this.popoverEdit = false;
          if (this.popover) this.popover.replaceChildren(...this.itemBody(a, true));
        }
        this.renderPanel();
      });
    });
    cancel.addEventListener('click', () => {
      this.editingId = null;
      if (this.popoverAnnotation === a.id) {
        this.popoverEdit = false;
        if (this.popover) this.popover.replaceChildren(...this.itemBody(a, true));
      } else {
        this.renderPanel();
      }
    });
    return [
      h('div', { class: 'thread-head' }, h('span', { class: 'ai-badge' }, `AI #${a.number || '…'}`), h('span', { class: 'thread-where' }, 'Edit AI annotation')),
      h('div', { class: 'thread-quote' }, a.quote.length > 200 ? `${a.quote.slice(0, 200)}…` : a.quote),
      presetSelect,
      box,
      h('div', { class: 'actions' }, cancel, save),
    ];
  }

  private reveal(a: AiAnnotationItem): void {
    if (a.from === null) { toast('The text of this annotation has been deleted.'); return; }
    this.opts.reveal(a);
  }

  // ------------------------------------------------------------ public UI

  openAnnotation(id: string, rect: DOMRect): void {
    const a = this.find(id);
    if (!a) { toast('That AI annotation no longer exists.'); return; }
    this.select(id);
    this.popoverAnnotation = id;
    this.popoverEdit = false;
    this.placePopover(this.itemBody(a, true), rect);
  }

  compose(path: string, from: number, to: number, quote: string, rect: DOMRect, onDone: () => void): void {
    this.popoverAnnotation = null;
    this.popoverEdit = false;
    const presetSelect = this.presetSelect(null);
    const box = h('textarea', { class: 'reply-box ai-compose-box', rows: '3', placeholder: 'What should the AI change? (optional with a preset)' });
    const add = h('button', { class: 'primary' }, 'Add AI Annotation');
    const cancel = h('button', {}, 'Cancel');
    const submit = () => {
      const comment = box.value.trim();
      const preset = presetSelect.value || null;
      if (!comment && !preset) { box.focus(); toast('Add an instruction or choose a preset', 'bad'); return; }
      add.setAttribute('disabled', 'true');
      void this.act({ op: 'create', path, from, to, comment, preset }).then((res) => {
        add.removeAttribute('disabled');
        if (!res) return;
        this.closePopover();
        onDone();
        toast('AI annotation added', 'ok', 1800);
      });
    };
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); }
      e.stopPropagation();
    });
    add.addEventListener('click', submit);
    cancel.addEventListener('click', () => { this.closePopover(); onDone(); });
    this.placePopover([
      h('div', { class: 'thread-head' }, h('span', { class: 'ai-badge' }, 'AI'), h('span', { class: 'thread-where' }, 'New AI annotation')),
      h('div', { class: 'thread-quote' }, quote.length > 160 ? `${quote.slice(0, 160)}…` : quote),
      presetSelect,
      box,
      h('div', { class: 'actions' }, cancel, add),
    ], rect);
    box.focus();
  }

  private placePopover(content: Node[], rect: DOMRect): void {
    this.popover?.remove();
    const pop = h('div', { class: 'comment-popover ai-popover' }, ...content);
    document.body.append(pop);
    const width = pop.offsetWidth;
    const vw = window.visualViewport?.width ?? window.innerWidth;
    const vh = window.visualViewport?.height ?? window.innerHeight;
    const left = Math.max(8, Math.min(rect.right + 10, vw - width - 8));
    const top = Math.max(46, Math.min(rect.top - 8, vh - pop.offsetHeight - 30));
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
    this.popover = pop;
  }

  closePopover(): void {
    this.popover?.remove();
    this.popover = null;
    this.popoverAnnotation = null;
    this.popoverEdit = false;
  }

  select(id: string | null): void {
    this.selected = id;
    if (id && this.filter === 'pending' && this.find(id)?.sent) {
      this.filter = 'all';
      this.renderPanel();
    }
    this.panel.querySelectorAll('.ai-card').forEach((c) => c.classList.toggle('selected', (c as HTMLElement).dataset.aiId === id));
    if (id) this.panel.querySelector(`.ai-card[data-ai-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  private renderPanel(): void {
    const pending = this.items.filter((a) => !a.sent);
    const history = this.items.filter((a) => a.sent);
    const canSend = this.opts.canSend();

    const filter = h('select', { class: 'ai-filter', title: 'Which AI annotations to list' },
      h('option', { value: 'pending', selected: this.filter === 'pending' }, `Pending (${pending.length})`),
      h('option', { value: 'all', selected: this.filter === 'all' }, `All (${this.items.length})`)) as HTMLSelectElement;
    filter.addEventListener('change', () => { this.filter = filter.value as 'pending' | 'all'; this.renderPanel(); });

    const toggle = h('label', { class: 'comments-toggle', title: 'Show AI highlights in the editor and badges in the PDF' },
      h('input', { type: 'checkbox', checked: this.show }), 'editor & PDF');
    toggle.querySelector('input')!.addEventListener('change', (e) => this.setShow((e.target as HTMLInputElement).checked));

    const sendAll = h('button', {
      class: 'primary ai-send-all',
      disabled: !canSend || !pending.length,
      title: canSend ? 'Send all pending AI annotations to the NeoSetzer agent' : 'Requires edit access to send to the host AI agent',
      onclick: () => { void this.act({ op: 'send_all' }); },
    }, 'Send All');

    const bar = h('div', { class: 'comments-bar ai-bar' }, filter, sendAll, h('span', { class: 'spacer' }), toggle);

    const nodes: Node[] = [bar];
    if (!this.agentEnabled) {
      nodes.push(h('div', { class: 'ai-banner' },
        'AI agent is disabled in NeoSetzer (Preferences → General → AI Settings). Annotations drafted here will sync to NeoSetzer.'));
    }
    if (!canSend) {
      nodes.push(h('div', { class: 'ai-banner muted' },
        'View-only access: you can draft and edit AI annotations; a collaborator with edit access can send them to the AI.'));
    }

    const list: Node[] = [];
    const shown = this.filter === 'pending' ? pending : this.items;
    if (!shown.length) {
      list.push(h('div', { class: 'comments-empty' },
        this.items.length
          ? 'No pending AI annotations.'
          : 'No AI annotations yet. Select source text in the editor and click ✨ AI (or press Ctrl+Alt+A). Syncs with NeoSetzer AI annotations.'));
    }
    let historyHeading = false;
    for (const a of shown) {
      if (a.sent && !historyHeading) {
        list.push(h('div', { class: 'comments-section' }, `Sent / History (${history.length})`));
        historyHeading = true;
      }
      const card = a.id === this.editingId
        ? h('div', { class: 'thread-card ai-card editing', 'data-ai-id': a.id }, ...this.editBody(a))
        : h('div', { class: `thread-card ai-card${a.sent ? ' ai-sent' : ''}${a.id === this.selected ? ' selected' : ''}`, 'data-ai-id': a.id, style: a.sent ? '' : `--ai-c:${AI_COLOR}` }, ...this.itemBody(a, false));
      card.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('button, textarea, select, a')) return;
        this.select(a.id);
      });
      list.push(card);
    }
    const listEl = h('div', { class: 'comments-list ai-list' }, ...list);
    const prevScroll = this.panel.querySelector('.ai-list')?.scrollTop ?? 0;
    this.panel.replaceChildren(...nodes, listEl);
    listEl.scrollTop = prevScroll;
  }
}
