import type * as Y from 'yjs';
import {
  allPromptPresets, allThreads, DEFAULT_PROMPT_TEMPLATE, renderCommentPrompt, sortThreads,
  type CommentPromptPreset, type CommentThread,
} from '@shared/comments.ts';
import { colorFor } from '@shared/files.ts';
import { api, confirmDialog, copyText, dialog, formatTime, h, prompt, toast } from './ui.ts';
import { icon } from './icons.ts';

/**
 * Comment threads in the browser: the list (the Comments tab), a thread
 * popover anchored in the editor or on the PDF, and the composer for a new
 * comment. Threads come from the project's Y.Doc, so everything here updates
 * live; every change goes through /api/comments, so view-only people can
 * comment too.
 */

export interface CommentsOptions {
  project: () => string;
  doc: Y.Doc;
  me: () => { login: string; name: string };
  canModerate: () => boolean;
  /** Whether this user may dispatch AI annotations to the host's AI agent (edit role). */
  canSendAi: () => boolean;
  /** Jump to a thread's text in the editor (opening the file). */
  reveal: (thread: CommentThread) => void;
  /** Called whenever the set of threads changes. */
  onChange: () => void;
}

const SHOW_KEY = 'texwerk-show-comments';

export class Comments {
  readonly panel = h('div', { class: 'comments-view' });
  private readonly opts: CommentsOptions;
  private threads: CommentThread[] = [];
  private filter: 'open' | 'all' = 'open';
  private popover: HTMLElement | null = null;
  private popoverThread: string | null = null;
  private selected: string | null = null;
  private selectedIds = new Set<string>();
  private promptBtn: HTMLButtonElement | null = null;
  show = true;

  constructor(opts: CommentsOptions) {
    this.opts = opts;
    try { this.show = localStorage.getItem(SHOW_KEY) !== '0'; } catch { /* default on */ }
    let queued = false;
    opts.doc.getMap('comments').observeDeep(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; this.refresh(); });
    });
    // Anchors move as people type; the list's line numbers follow lazily.
    let textQueued: number | undefined;
    opts.doc.getMap('text').observeDeep(() => {
      window.clearTimeout(textQueued);
      textQueued = window.setTimeout(() => { if (this.threads.length) this.refresh(); }, 400);
    });
    document.addEventListener('mousedown', (e) => {
      if (this.popover && !this.popover.contains(e.target as Node) && !(e.target as HTMLElement).closest('.cm-comment-marker, .pdf-pin, .pdf-comment-mark, .cm-comment-range, .cm-comment-tip')) this.closePopover();
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.popover && !document.querySelector('.backdrop')) this.closePopover(); });
    // After the constructor returns: onChange may use the instance.
    queueMicrotask(() => this.refresh());
  }

  all(): CommentThread[] {
    return this.threads;
  }

  /** A thread by id, also right after the document arrived (before the list caught up). */
  find(id: string): CommentThread | undefined {
    if (!this.threads.some((t) => t.id === id)) this.refresh();
    return this.threads.find((t) => t.id === id);
  }

  /** The address that opens the project at this thread (`?comment=`). */
  link(id: string): string {
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set('project', this.opts.project());
    url.searchParams.set('comment', id);
    return url.href;
  }

  /** Open threads with text still attached — what the editor and PDF show. */
  visible(path?: string): CommentThread[] {
    if (!this.show) return [];
    return this.threads.filter((t) => !t.resolved && t.from !== null && (!path || t.path === path));
  }

  get openCount(): number {
    return this.threads.filter((t) => !t.resolved).length;
  }

  setShow(show: boolean): void {
    this.show = show;
    try { localStorage.setItem(SHOW_KEY, show ? '1' : '0'); } catch { /* ignore */ }
    this.renderPanel();
    this.opts.onChange();
  }

  private refresh(): void {
    this.threads = sortThreads(allThreads(this.opts.doc));
    const alive = new Set(this.threads.map((t) => t.id));
    for (const id of [...this.selectedIds]) if (!alive.has(id)) this.selectedIds.delete(id);
    this.updatePromptButton();
    this.renderPanel();
    if (this.popoverThread) {
      const t = this.threads.find((x) => x.id === this.popoverThread);
      if (t) this.popover?.replaceChildren(...this.threadBody(t, true));
      else this.closePopover();
    }
    this.opts.onChange();
  }

  private async act(body: Record<string, unknown>): Promise<boolean> {
    try {
      await api('POST', `/api/comments?project=${encodeURIComponent(this.opts.project())}`, body);
      return true;
    } catch (err) {
      toast((err as Error).message, 'bad');
      return false;
    }
  }

  // ------------------------------------------------------------ one thread

  private threadBody(t: CommentThread, inPopover: boolean): Node[] {
    const me = this.opts.me();
    const select = inPopover ? null : h('input', {
      type: 'checkbox',
      class: 'thread-select',
      title: 'Select this comment for a prompt',
      'aria-label': `Select comment ${t.id}`,
    }) as HTMLInputElement;
    if (select) {
      select.checked = this.selectedIds.has(t.id);
      select.addEventListener('click', (e) => e.stopPropagation());
      select.addEventListener('change', () => {
        if (select.checked) this.selectedIds.add(t.id);
        else this.selectedIds.delete(t.id);
        this.updatePromptButton();
      });
    }
    const head = h('div', { class: 'thread-head' },
      select ? h('label', { class: 'thread-check' }, select) : null,
      h('span', { class: 'thread-where', title: 'Go to the text' },
        t.from === null ? `${t.path} · text deleted` : `${t.path}:${t.line}`),
      h('span', { class: 'spacer' }),
      h('button', { class: 'ghost icon', title: 'Copy a link that opens this comment — for anyone who has access to the project', onclick: (e: Event) => {
        e.stopPropagation();
        const link = this.link(t.id);
        void copyText(link).then(() => toast('Link to this comment copied', 'ok', 1500), () => toast(link));
      } }, icon('link'), 'Link'),
      t.resolved
        ? h('button', { class: 'ghost icon', title: 'Reopen this thread', onclick: () => void this.act({ op: 'reopen', id: t.id }) }, icon('refresh-line'), 'Reopen')
        : h('button', { class: 'ghost icon', title: 'Mark as resolved: hidden from the editor and PDF, kept in the list', onclick: () => void this.act({ op: 'resolve', id: t.id }).then((ok) => { if (ok && inPopover) this.closePopover(); }) }, icon('check-line'), 'Resolve'));
    head.querySelector('.thread-where')!.addEventListener('click', (e) => { e.stopPropagation(); this.opts.reveal(t); });
    const quote = h('div', { class: 'thread-quote', title: t.quote }, t.quote.length > 160 ? `${t.quote.slice(0, 160)}…` : t.quote);
    const messages = t.messages.map((m, i) => {
      const mine = m.login === me.login;
      const text = h('div', { class: 'msg-text' }, m.text);
      const tools = h('span', { class: 'msg-tools' });
      if (mine) {
        tools.append(h('button', { class: 'ghost icon', title: 'Edit', onclick: () => this.editMessage(t, m.id, m.text, text) }, 'edit'));
      }
      if (mine || this.opts.canModerate()) {
        tools.append(h('button', { class: 'ghost icon', title: i === 0 ? 'Delete the whole thread' : 'Delete this reply', onclick: async () => {
          if (i === 0 && !await confirmDialog('Delete thread', 'Delete this comment and all its replies?', 'Delete', true)) return;
          void this.act({ op: 'delete', id: t.id, messageId: m.id });
        } }, 'delete'));
      }
      return h('div', { class: 'msg' },
        h('div', { class: 'msg-head' },
          h('span', { class: 'msg-dot', style: `background:${colorFor(m.login.replace(/:agent$/, ''))}` }),
          h('span', { class: 'msg-author' }, m.author),
          h('span', { class: 'msg-time', title: new Date(m.ts).toLocaleString() }, `${formatTime(m.ts)}${m.edited ? ' · edited' : ''}`),
          h('span', { class: 'spacer' }), tools),
        text);
    });
    const reply = h('textarea', { class: 'reply-box', rows: '1', placeholder: t.resolved ? 'Reply (reopens the thread)…' : 'Reply…' });
    const send = h('button', { class: 'primary', hidden: true }, 'Reply');
    const submit = async () => {
      const text = reply.value.trim();
      if (!text) return;
      send.disabled = true;
      if (await this.act({ op: 'reply', id: t.id, text })) reply.value = '';
      send.disabled = false;
    };
    reply.addEventListener('input', () => { send.hidden = !reply.value.trim(); reply.style.height = 'auto'; reply.style.height = `${Math.min(160, reply.scrollHeight)}px`; });
    reply.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void submit(); } e.stopPropagation(); });
    reply.addEventListener('click', (e) => e.stopPropagation());
    send.addEventListener('click', (e) => { e.stopPropagation(); void submit(); });
    return [head, quote, ...messages, h('div', { class: 'reply-row' }, reply, send)];
  }

  private editMessage(t: CommentThread, messageId: string, current: string, textEl: HTMLElement): void {
    const box = h('textarea', { class: 'reply-box', rows: '3' });
    box.value = current;
    const save = h('button', { class: 'primary' }, 'Save');
    const cancel = h('button', {}, 'Cancel');
    const row = h('div', { class: 'reply-row' }, box, cancel, save);
    textEl.replaceWith(row);
    box.focus();
    box.addEventListener('keydown', (e) => e.stopPropagation());
    cancel.addEventListener('click', () => row.replaceWith(textEl));
    save.addEventListener('click', () => void this.act({ op: 'edit', id: t.id, messageId, text: box.value }));
  }

  // ------------------------------------------------------------ popover

  /** Show a thread next to `rect` (a gutter marker, highlighted text or PDF pin). */
  openThread(id: string, rect: DOMRect): void {
    const t = this.threads.find((x) => x.id === id);
    if (!t) return;
    this.select(id);
    this.popoverThread = id;
    this.placePopover(this.threadBody(t, true), rect);
    (this.popover?.querySelector('.reply-box') as HTMLElement | null)?.focus();
  }

  /** The composer for a new comment on [from, to) of `path`. */
  compose(path: string, from: number, to: number, quote: string, rect: DOMRect, onDone: () => void): void {
    this.popoverThread = null;
    const box = h('textarea', { class: 'reply-box', rows: '3', placeholder: 'Add a comment…' });
    const post = h('button', { class: 'primary' }, 'Comment');
    const cancel = h('button', {}, 'Cancel');
    const submit = async () => {
      const text = box.value.trim();
      if (!text) { box.focus(); return; }
      post.disabled = true;
      if (await this.act({ op: 'create', path, from, to, text })) { this.closePopover(); onDone(); }
      post.disabled = false;
    };
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void submit(); } e.stopPropagation(); });
    post.addEventListener('click', () => void submit());
    cancel.addEventListener('click', () => { this.closePopover(); onDone(); });
    this.placePopover([
      h('div', { class: 'thread-head' }, h('span', { class: 'thread-where' }, 'New comment')),
      h('div', { class: 'thread-quote' }, quote.length > 160 ? `${quote.slice(0, 160)}…` : quote),
      box,
      h('div', { class: 'actions' }, cancel, post),
    ], rect);
    box.focus();
  }

  private placePopover(content: Node[], rect: DOMRect): void {
    this.popover?.remove();
    const pop = h('div', { class: 'comment-popover' }, ...content);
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
    this.popoverThread = null;
  }

  // ------------------------------------------------------------ list

  select(id: string | null): void {
    this.selected = id;
    // A resolved thread is only in the list when it shows all threads.
    if (id && this.filter === 'open' && this.threads.find((t) => t.id === id)?.resolved) {
      this.filter = 'all';
      this.renderPanel();
    }
    this.panel.querySelectorAll('.thread-card').forEach((c) => c.classList.toggle('selected', (c as HTMLElement).dataset.id === id));
    if (id) this.panel.querySelector(`.thread-card[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  private updatePromptButton(): void {
    const btn = this.promptBtn;
    if (!btn) return;
    const n = this.selectedIds.size;
    btn.disabled = n === 0;
    btn.textContent = n ? `Prompt (${n})` : 'Prompt';
    btn.title = n ? 'Compose a prompt from the selected comments for an AI' : 'Select comments below to build a prompt';
  }

  private openPromptDialog(): void {
    const threads = this.threads.filter((t) => this.selectedIds.has(t.id));
    if (!threads.length) { toast('Select some comments first.', 'bad'); return; }
    const project = this.opts.project();
    const me = this.opts.me();
    let presets: CommentPromptPreset[] = allPromptPresets(this.opts.doc);
    let currentPresetId = '';

    const templateBox = h('textarea', {
      class: 'prompt-template',
      rows: '4',
      placeholder: 'Instructions for the AI. {{comments}} inserts the selected threads.',
    }) as HTMLTextAreaElement;
    templateBox.value = DEFAULT_PROMPT_TEMPLATE;
    templateBox.addEventListener('keydown', (e) => e.stopPropagation());

    const presetSelect = h('select', { class: 'prompt-preset', title: 'Saved prompt preset' }) as HTMLSelectElement;
    presetSelect.addEventListener('keydown', (e) => e.stopPropagation());
    const saveBtn = h('button', { class: 'ghost icon', title: 'Save the instruction as a preset' }, 'Save preset');
    const deleteBtn = h('button', { class: 'ghost icon', title: 'Delete the selected preset' }, 'Delete');
    const preview = h('pre', { class: 'prompt-preview' });
    const copyBtn = h('button', { class: 'ghost icon', title: 'Copy the prompt' }, 'Copy');
    const chatBtn = h('button', { class: 'ghost icon', title: 'Send the prompt to the project chat, addressed to @agent' }, 'Send to Chat');
    const aiBtn = h('button', {
      class: 'primary',
      title: this.opts.canSendAi()
        ? 'Create AI annotations for these comments and send them to the host AI'
        : 'Add AI annotations for these comments to the AI tab',
    }, this.opts.canSendAi() ? 'Send to AI' : 'To AI tab');

    const finalPrompt = () => renderCommentPrompt(templateBox.value, project, threads);
    const updatePreview = () => { preview.textContent = finalPrompt(); };

    const canEditCurrent = () => {
      if (!currentPresetId) return true;
      const p = presets.find((x) => x.id === currentPresetId);
      return !p || p.login === me.login || this.opts.canModerate();
    };

    const refreshPresetControls = () => {
      const preset = presets.find((p) => p.id === currentPresetId) ?? null;
      saveBtn.disabled = !canEditCurrent();
      deleteBtn.disabled = !preset || !canEditCurrent();
      saveBtn.title = preset ? 'Update this preset with the instruction above' : 'Save the instruction above as a new preset';
    };

    const renderPresetOptions = (keep: string) => {
      currentPresetId = keep && presets.some((p) => p.id === keep) ? keep : '';
      presetSelect.replaceChildren(
        h('option', { value: '', selected: currentPresetId === '' }, 'Default'),
        ...presets.map((p) => h('option', { value: p.id, selected: p.id === currentPresetId }, p.name)),
      );
      refreshPresetControls();
    };

    renderPresetOptions('');

    presetSelect.addEventListener('change', () => {
      currentPresetId = presetSelect.value;
      const p = presets.find((x) => x.id === currentPresetId);
      templateBox.value = p ? p.template : DEFAULT_PROMPT_TEMPLATE;
      refreshPresetControls();
      updatePreview();
    });
    templateBox.addEventListener('input', updatePreview);

    dialog((close) => {
      saveBtn.addEventListener('click', async () => {
        const template = templateBox.value.trim() || DEFAULT_PROMPT_TEMPLATE;
        const preset = presets.find((x) => x.id === currentPresetId);
        if (preset) {
          try {
            await api('POST', `/api/prompt-presets?project=${encodeURIComponent(project)}`, { op: 'update', id: preset.id, template });
            toast('Preset updated', 'ok', 1600);
            presets = allPromptPresets(this.opts.doc);
            if (!presets.some((x) => x.id === preset.id)) {
              presets = [...presets, { ...preset, template, updatedAt: Date.now() }].sort((a, b) => a.name.localeCompare(b.name));
            }
            renderPresetOptions(preset.id);
            updatePreview();
          } catch (err) { toast((err as Error).message, 'bad'); }
          return;
        }
        const name = await prompt('Save prompt preset', 'Everyone in this project can use this instruction.', '', 'Save');
        if (!name) return;
        try {
          const res = await api<{ id: string }>('POST', `/api/prompt-presets?project=${encodeURIComponent(project)}`, { op: 'create', name, template });
          toast('Preset saved', 'ok', 1600);
          presets = allPromptPresets(this.opts.doc);
          if (!presets.some((x) => x.id === res.id)) {
            const now = Date.now();
            presets = [...presets, { id: res.id, name, template, author: me.name, login: me.login, createdAt: now, updatedAt: now }]
              .sort((a, b) => a.name.localeCompare(b.name));
          }
          renderPresetOptions(res.id);
          updatePreview();
        } catch (err) { toast((err as Error).message, 'bad'); }
      });

      deleteBtn.addEventListener('click', async () => {
        const preset = presets.find((x) => x.id === currentPresetId);
        if (!preset) return;
        if (!await confirmDialog('Delete preset', `Delete the prompt preset "${preset.name}"?`, 'Delete', true)) return;
        try {
          await api('POST', `/api/prompt-presets?project=${encodeURIComponent(project)}`, { op: 'delete', id: preset.id });
          toast('Preset deleted', 'ok', 1600);
          presets = allPromptPresets(this.opts.doc).filter((x) => x.id !== preset.id);
          templateBox.value = DEFAULT_PROMPT_TEMPLATE;
          renderPresetOptions('');
          updatePreview();
        } catch (err) { toast((err as Error).message, 'bad'); }
      });

      copyBtn.addEventListener('click', () => {
        const text = finalPrompt();
        void copyText(text).then(() => toast('Prompt copied', 'ok', 1500), () => toast('Could not copy the prompt', 'bad'));
      });

      chatBtn.addEventListener('click', async () => {
        const text = `@agent\n${finalPrompt()}`.slice(0, 20_000);
        chatBtn.disabled = true;
        try {
          await api('POST', `/api/chat?project=${encodeURIComponent(project)}`, { text });
          toast('Sent to chat', 'ok', 1800);
          close();
        } catch (err) { toast((err as Error).message, 'bad'); }
        chatBtn.disabled = false;
      });

      aiBtn.addEventListener('click', async () => {
        const anchored = threads.filter((t) => t.from !== null && t.to !== null);
        if (!anchored.length) { toast('The commented text of every selected thread was deleted.', 'bad'); return; }
        aiBtn.disabled = true;
        try {
          const created: string[] = [];
          for (const t of anchored) {
            const comment = renderCommentPrompt(templateBox.value, project, [t]);
            const res = await api<{ id: string }>('POST', `/api/ai-annotations?project=${encodeURIComponent(project)}`, {
              op: 'create', path: t.path, from: t.from, to: t.to, comment, preset: null,
            });
            created.push(res.id);
          }
          if (this.opts.canSendAi()) {
            await api('POST', `/api/ai-annotations?project=${encodeURIComponent(project)}`, { op: 'send', ids: created });
            toast(`Sent ${created.length} AI annotation${created.length === 1 ? '' : 's'} to the AI`, 'ok', 2200);
          } else {
            toast(`Added ${created.length} AI annotation${created.length === 1 ? '' : 's'} to the AI tab`, 'ok', 2200);
          }
          if (anchored.length < threads.length) toast(`${threads.length - anchored.length} thread(s) skipped: their commented text was deleted.`);
          close();
        } catch (err) { toast((err as Error).message, 'bad'); }
        aiBtn.disabled = false;
      });

      updatePreview();
      return [
        h('h2', {}, 'Prompt from comments'),
        h('p', { class: 'muted' }, `${threads.length} selected comment${threads.length === 1 ? '' : 's'} · ${threads.map((t) => t.id).join(', ')}`),
        h('div', { class: 'row prompt-preset-row' }, presetSelect, h('div', { class: 'prompt-preset-actions' }, saveBtn, deleteBtn)),
        templateBox,
        h('p', { class: 'muted prompt-hint' }, 'Placeholders: {{comments}} (selected threads), {{project}}, {{count}}, {{ids}}, {{files}}. Without {{comments}}, the threads are appended at the end.'),
        h('details', { class: 'prompt-preview-wrap' }, h('summary', {}, 'Preview prompt'), preview),
        h('div', { class: 'prompt-actions' }, h('button', { onclick: close }, 'Close'), copyBtn, chatBtn, aiBtn),
      ];
    }, { wide: true });
  }

  private renderPanel(): void {
    const open = this.threads.filter((t) => !t.resolved);
    const resolved = this.threads.filter((t) => t.resolved);
    const toggle = h('label', { class: 'comments-toggle', title: 'Show comment highlights in the editor and pins in the PDF' },
      h('input', { type: 'checkbox', checked: this.show }), 'show in editor & PDF');
    toggle.querySelector('input')!.addEventListener('change', (e) => this.setShow((e.target as HTMLInputElement).checked));
    const filter = h('select', { title: 'Which threads to list' },
      h('option', { value: 'open', selected: this.filter === 'open' }, `Open (${open.length})`),
      h('option', { value: 'all', selected: this.filter === 'all' }, `All (${this.threads.length})`));
    filter.addEventListener('change', () => { this.filter = filter.value as 'open' | 'all'; this.renderPanel(); });
    const promptBtn = h('button', {
      class: 'ghost icon prompt-open',
      disabled: this.selectedIds.size === 0,
      title: this.selectedIds.size ? 'Compose a prompt from the selected comments for an AI' : 'Select comments below to build a prompt',
      onclick: () => this.openPromptDialog(),
    }, this.selectedIds.size ? `Prompt (${this.selectedIds.size})` : 'Prompt');
    const cards: Node[] = [];
    const list = this.filter === 'open' ? open : [...open, ...resolved];
    if (!list.length) {
      cards.push(h('div', { class: 'comments-empty' },
        this.threads.length ? 'No open comments.' : 'No comments yet. Select text in the editor and press Comment (Ctrl+Alt+M).'));
    }
    let resolvedHeading = false;
    for (const t of list) {
      if (t.resolved && !resolvedHeading) { cards.push(h('div', { class: 'comments-section' }, 'Resolved')); resolvedHeading = true; }
      const card = h('div', { class: `thread-card${t.resolved ? ' resolved' : ''}${t.id === this.selected ? ' selected' : ''}`, 'data-id': t.id }, ...this.threadBody(t, false));
      card.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('button, textarea, a, input, .thread-check')) return;
        this.select(t.id);
        this.opts.reveal(t);
      });
      cards.push(card);
    }
    const scroll = this.panel.querySelector('.comments-list')?.scrollTop ?? 0;
    // Keep a reply being typed across live updates.
    const typing = this.panel.contains(document.activeElement) && (document.activeElement as HTMLElement).classList.contains('reply-box');
    if (typing) return;
    this.promptBtn = promptBtn;
    const listEl = h('div', { class: 'comments-list' }, ...cards);
    this.panel.replaceChildren(h('div', { class: 'comments-bar' }, filter, promptBtn, h('span', { class: 'spacer' }), toggle), listEl);
    listEl.scrollTop = scroll;
  }
}
