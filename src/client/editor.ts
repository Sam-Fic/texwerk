import * as Y from 'yjs';
import { Awareness } from 'y-protocols/awareness';
import { colorFor, projectFolderName } from '@shared/files.ts';
import { Provider } from '@shared/provider.ts';
import { formatMegabytes, GITHUB_MAX_FILE_BYTES, LARGE_FILE_BYTES, pdfSizeLevel, PDF_SIZE_BAD, PDF_SIZE_WARN, type BinInfo, type CompileSummary, type HostControlInfo, type Identity, type ProjectSettings, type ServerEvent } from '@shared/protocol.ts';
import { CodeEditor } from './codeEditor.ts';
import { FileTree } from './tree.ts';
import { HistoryView } from './historyView.ts';
import { Viewer, type FigureClick, type PdfPin, type SlowPage } from './viewer.ts';
import { Comments } from './comments.ts';
import { AiAnnotationsPanel } from './aiAnnotations.ts';
import { aiPresetName, aiPresets } from '@shared/aiAnnotations.ts';
import { Chat } from './chat.ts';
import { fitMiddle, fitMiddleAll } from './truncate.ts';
import { authorRuns } from '@shared/provenance.ts';
import { findInclude, graphicsPaths, resolveGraphic } from '@shared/figures.ts';
import type { AuthorInfo } from '@shared/protocol.ts';
import type { CommentThread } from '@shared/comments.ts';
import { api, ApiError, copyText, deviceId, dialog, h, initials, menu, menuAt, prompt, storedName, storeName, toast, toggleMenu, withName } from './ui.ts';
import { buildPresenceSummary } from './presence.ts';
import { showPicker, showShareDialog, type Me } from './picker.ts';
import { icon } from './icons.ts';
import { openSettingsDialog } from './settings.ts';

const AI_COLOR = '#e5a50a';

/**
 * The project editor: file tree | code editor | PDF viewer, with live
 * collaboration over one WebSocket. Everyone's caret and selection show in
 * the editor; everyone's current file shows in the tree and the toolbar.
 */

interface PeerState {
  user?: { name: string; color: string; colorLight: string; agent?: boolean; device?: string };
  file?: string | null;
  cursor?: unknown;
}

export async function renderEditor(app: HTMLElement, project: string, meInfo: Me): Promise<void> {
  const access = meInfo.access;
  // `project` changes when the project is renamed from here or elsewhere
  // (followMove); everything reads it at the time of use.
  let projectName = project.split('/').pop()!;
  document.title = `${projectName} — TeXWerk`;
  let readOnly = false;
  const doc = new Y.Doc();
  const texts = doc.getMap<Y.Text>('text');
  const bins = doc.getMap<BinInfo>('bin');
  const dirs = doc.getMap<boolean>('dirs');
  const awareness = new Awareness(doc);
  let me: Identity = { login: '', name: storedName() || 'Anonymous', color: colorFor(storedName()) };
  const myDeviceId = deviceId();
  let settings: ProjectSettings = { mainFile: '', engine: 'pdflatex', autoCompile: true };
  let compile: CompileSummary | null = null;
  let hostControl: HostControlInfo | null = null;
  let current: CodeEditor | null = null;
  let currentPath: string | null = null;
  let historyView: HistoryView | null = null;
  // Bumped whenever the open editor changes, so late history events from the
  // previous file cannot switch the buttons on.
  let historyToken = 0;

  // ------------------------------------------------------------ chrome
  const presenceEl = h('div', { class: 'presence' });
  type PresenceEntry = { isMe: boolean; user: NonNullable<PeerState['user']>; agent: boolean; files: string; active?: PeerState };
  let presencePeople: PresenceEntry[] = [];
  const brand = h('a', { class: 'brand', href: './', title: 'All projects' }, icon('arrow-left-s-line'), h('span', {}, 'TEXWERK'));
  brand.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    showPicker({ me: meInfo, dismissable: true, current: project });
  });
  const compileBtn = h('button', { class: 'primary', title: 'Compile (Ctrl+S / Ctrl+Enter)' },
    h('span', { class: 'play-glyph' }, icon('play-fill')), h('span', { class: 'recompile-word' }, 'Recompile'));
  const compileMore = h('button', { class: 'primary menu-trigger', title: 'Compile settings', 'aria-label': 'Compile settings', 'aria-expanded': 'false' }, icon('arrow-down-s-line'));
  // The compiled PDF's size, and a warning when pages are slow to draw.
  const pdfInfoBtn = h('button', { class: 'pdf-info', hidden: true });
  const historyBtn = h('button', { title: 'Full edit history, labelled versions' }, 'History');
  const labelBtn = h('button', { title: 'Save a named version (a git commit)' }, 'Label version');
  const gitBtn = h('button', { title: 'Git remote, push and pull' }, 'Git…');
  const agentBtn = h('button', { title: 'Launch an AI agent on the host, or mirror this project to a local folder' }, 'Agent…');
  const downloadBtn = h('button', { class: 'download-btn menu-trigger', title: 'Download', 'aria-expanded': 'false' }, h('span', {}, 'Download'), icon('arrow-down-s-line', 12));
  const shareBtn = h('button', { title: 'Who can open and edit this project' }, 'Share…');
  // Persistent sidebar toggle, modelled on VSCode's left activity/title-bar
  // layout button: always in the same spot (even in the 901–1200px compact
  // toolbar), never a text button that disappears or moves. Icon shows fold/unfold.
  const treeToggle = h('button', { class: 'ghost icon-only tree-toggle on', title: 'Hide Files sidebar (Ctrl+B)', 'aria-label': 'Toggle Files sidebar', 'aria-pressed': 'true' }, icon('sidebar-fold-line'));
  // Narrow windows show one of editor and viewer at a time.
  const paneToggle = h('button', { class: 'pane-toggle', title: 'Switch between the editor and the PDF' }, 'PDF');
  const moreBtn = h('button', { class: 'ghost icon icon-only mobile-more', title: 'More actions', 'aria-label': 'More actions' }, icon('more-fill', 16));
  const settingsBtn = h('button', { class: 'ghost icon-only settings-btn', title: 'Settings (Ctrl+,)', 'aria-label': 'Settings', onclick: () => openSettingsDialog() }, icon('settings-4-line'));
  paneToggle.addEventListener('click', () => {
    const showing = body.classList.toggle('show-viewer');
    body.classList.remove('show-tree');
    paneToggle.textContent = showing ? 'Editor' : 'PDF';
    syncMobileNav();
  });
  // Narrow screens jump straight to any pane from one native picker instead
  // of overflowing the toolbar with buttons.
  type MobilePane = 'tree' | 'editor' | 'pdf' | 'log' | 'comments' | 'ai' | 'chat';
  const mobileNav = h('select', { class: 'mobile-nav', title: 'Switch pane', 'aria-label': 'Switch pane' },
    h('option', { value: 'editor' }, 'Editor'),
    h('option', { value: 'tree' }, 'Files'),
    h('option', { value: 'pdf' }, 'PDF'),
    h('option', { value: 'log' }, 'Log'),
    h('option', { value: 'comments' }, 'Comments'),
    h('option', { value: 'ai' }, 'AI'),
    h('option', { value: 'chat' }, 'Chat')) as HTMLSelectElement;
  mobileNav.addEventListener('change', () => {
    applyMobilePane(mobileNav.value as MobilePane);
  });
  function syncMobileNav(): void {
    if (body.classList.contains('show-tree')) mobileNav.value = 'tree';
    else if (!body.classList.contains('show-viewer')) mobileNav.value = 'editor';
    else mobileNav.value = viewer.activeTab === 'file' ? 'pdf' : viewer.activeTab;
    paneToggle.textContent = body.classList.contains('show-viewer') ? 'Editor' : 'PDF';
    if (historyView) closeHistory();
  }
  function applyMobilePane(pane: MobilePane): void {
    if (historyView) closeHistory();
    body.classList.toggle('show-tree', pane === 'tree');
    body.classList.toggle('show-viewer', pane !== 'tree' && pane !== 'editor');
    if (pane !== 'tree' && pane !== 'editor') viewer.showTab(pane);
    syncMobileNav();
  }
  const roBadge = h('span', { class: 'readonly-badge', title: 'You have view-only access to this project', hidden: true }, 'view only');
  const titleEl = h('span', { class: 'title', title: project }, projectName);
  fitMiddle(titleEl);
  const toolbar = h('div', { class: 'toolbar' },
    brand,
    treeToggle,
    h('span', { class: 'sep' }),
    mobileNav,
    titleEl,
    roBadge,
    h('span', { class: 'group' }, compileBtn, compileMore),
    pdfInfoBtn,
    h('span', { class: 'spacer' }),
    presenceEl,
    h('span', { class: 'sep' }),
    historyBtn, labelBtn, gitBtn, agentBtn, ...(access ? [shareBtn] : []), downloadBtn, paneToggle, settingsBtn, moreBtn);

  const statusConn = h('span', { class: 'status-conn' }, h('span', { class: 'dot' }), h('span', { class: 'status-conn-label' }, 'connecting'));
  const statusCompile = h('span', { class: 'status-compile' });
  const statusBusy = h('span', { class: 'busy status-busy' });
  const statusCursor = h('span', { class: 'status-cursor' }, 'Ln 1, Col 1');
  const statusbar = h('div', { class: 'statusbar' }, statusConn, statusCompile, statusBusy, h('span', { class: 'spacer' }), statusCursor);

  const setStatus = (text: string | null) => { statusBusy.textContent = text ?? ''; };

  const editorHead = h('div', { class: 'pane-head editor-pane-head' });
  // Authors: colour the text by who last wrote each part of it.
  const authorsMap = doc.getMap<AuthorInfo>('authors');
  let showAuthors = false;
  try { showAuthors = localStorage.getItem('texwerk-show-authors') === '1'; } catch { /* default off */ }
  editorHead.classList.toggle('showing-authors', showAuthors);
  const authorsBtn = h('button', { class: `ghost icon authors-toggle${showAuthors ? ' on' : ''}`, title: 'Colour the text by who last wrote it' }, 'Authors');
  const authorsLegend = h('span', { class: 'authors-legend' });
  authorsBtn.addEventListener('click', () => {
    showAuthors = !showAuthors;
    authorsBtn.classList.toggle('on', showAuthors);
    editorHead.classList.toggle('showing-authors', showAuthors);
    try { localStorage.setItem('texwerk-show-authors', showAuthors ? '1' : '0'); } catch { /* ignore */ }
    updateAuthors();
  });
  let authorsTimer: number | undefined;
  function scheduleAuthors(): void {
    if (!showAuthors) return;
    window.clearTimeout(authorsTimer);
    authorsTimer = window.setTimeout(updateAuthors, 250);
  }
  function updateAuthors(): void {
    if (!current || !currentPath) return;
    const ytext = texts.get(currentPath);
    if (!showAuthors || !ytext) {
      current.setAuthors(null);
      authorsLegend.replaceChildren();
      return;
    }
    const runs = authorRuns(ytext, authorsMap);
    const total = runs.reduce((n, r) => n + (r.to - r.from), 0) || 1;
    const share = new Map<string, { chars: number; color: string }>();
    for (const r of runs) {
      const s = share.get(r.author) ?? { chars: 0, color: r.color };
      s.chars += r.to - r.from;
      share.set(r.author, s);
    }
    current.setAuthors(runs.map((r) => ({ from: r.from, to: r.to, color: r.color, label: `Last written by ${r.author}` })));
    authorsLegend.replaceChildren(...[...share.entries()].sort((a, b) => b[1].chars - a[1].chars).map(([name, s]) =>
      h('span', { class: 'authors-chip', style: `--c:${s.color}`, title: `${name}: ${(s.chars / total * 100).toFixed(1)}% of this file` },
        `${name} ${Math.round(s.chars / total * 100)}%`)));
  }
  doc.getMap('text').observeDeep(() => scheduleAuthors());
  // Spelling and grammar, per browser; on unless turned off.
  let spellOn = true;
  try { spellOn = localStorage.getItem('texwerk-spellcheck') !== '0'; } catch { /* default on */ }
  const spellBtn = h('button', { class: `ghost icon authors-toggle${spellOn ? ' on' : ''}`, title: 'Check spelling and grammar (right-click a flagged word for suggestions)' }, 'Spell');
  spellBtn.addEventListener('click', () => {
    spellOn = !spellOn;
    spellBtn.classList.toggle('on', spellOn);
    try { localStorage.setItem('texwerk-spellcheck', spellOn ? '1' : '0'); } catch { /* ignore */ }
    current?.setSpellcheck(spellOn);
  });

  // Vim keybindings, per browser.
  let vimOn = false;
  try { vimOn = localStorage.getItem('texwerk-vim') === '1'; } catch { /* default off */ }
  const vimBtn = h('button', { class: `ghost icon authors-toggle${vimOn ? ' on' : ''}`, title: 'Vim keybindings (:w compiles)' }, 'Vim');
  vimBtn.addEventListener('click', () => {
    vimOn = !vimOn;
    vimBtn.classList.toggle('on', vimOn);
    try { localStorage.setItem('texwerk-vim', vimOn ? '1' : '0'); } catch { /* ignore */ }
    current?.setVim(vimOn);
    current?.view.focus();
  });
  // Undo and redo: the editor's own per-person history, the same one Ctrl+Z
  // uses. A phone has no Ctrl+Z, so these are real buttons in the editor's
  // header, next to the other editor-wide switches.
  const undoBtn = h('button', { class: 'ghost icon icon-only', title: 'Undo (Ctrl+Z)', 'aria-label': 'Undo', disabled: true }, icon('arrow-go-back-line'));
  const redoBtn = h('button', { class: 'ghost icon icon-only', title: 'Redo (Ctrl+Y / Ctrl+Shift+Z)', 'aria-label': 'Redo', disabled: true }, icon('arrow-go-forward-line'));

  /**
   * A tap on a button next to the editor must not blur it: on a phone that
   * closes the on-screen keyboard and drops the caret. The action runs on
   * pointerdown, which is cancelled so the editor keeps the focus; the click
   * that follows is ignored, so it happens exactly once. A keyboard's Enter
   * fires no pointerdown, and its click carries no click count, so it runs the
   * action the way a tap does.
   */
  function tapAction(btn: HTMLElement, act: () => void): void {
    btn.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      e.preventDefault();
      act();
    });
    btn.addEventListener('click', (e) => {
      if (e.detail > 0) return; // a pointer click: the pointerdown ran it
      act();
    });
  }
  tapAction(undoBtn, () => current?.undo());
  tapAction(redoBtn, () => current?.redo());

  authorsMap.observe(() => scheduleAuthors());
  const editorHost = h('div', { class: 'editor-host' });
  const editorPane = h('div', { class: 'pane editor-pane' }, editorHead, editorHost);

  const tree = new FileTree({
    project: () => project, texts, bins, dirs,
    onOpen: (path) => openFile(path),
    setStatus,
    getMainFile: () => settings.mainFile,
    setMainFile: (path) => void saveSettings({ mainFile: path }),
    onToggleCollapsed: () => setTreeCollapsed(body, treeToggle, !body.classList.contains('tree-collapsed')),
  });
  treeToggle.addEventListener('click', () => setTreeCollapsed(body, treeToggle, !body.classList.contains('tree-collapsed')));
  const viewer = new Viewer({
    project: () => project,
    onJumpToSource: (file, line, column) => openFile(file, line, column),
    onCloseFile: () => tree.setViewing(null),
    onSyncFromCursor: () => void syncToPdf(),
    onPinClick: (id, rect) => {
      if (id.startsWith('ai:')) aiPanel.openAnnotation(id.slice(3), rect);
      else comments.openThread(id, rect);
    },
    onPdfLoaded: () => schedulePins(0),
    onTabChange: (tab) => { if (tab === 'chat') chat.shown(); syncMobileNav(); },
    onSlowPages: (pages) => { slowPages = pages; renderPdfInfo(); },
    onFigureDoubleClick: (click) => void figureMenu(click),
  });

  /**
   * A double-click on an included figure: a small menu right there, to open
   * the figure's file or go to the \includegraphics that places it. Anything
   * else (or a figure we cannot trace) jumps to the source as before.
   */
  async function figureMenu(click: FigureClick): Promise<void> {
    const at = await viewer.sourceAt(click.page, click.x, click.y);
    if (!at) return;
    const source = texts.get(at.file)?.toString();
    const include = source ? findInclude(source, at.line, click.index, click.count) : null;
    if (!include) { openFile(at.file, at.line); return; }
    const files = [...texts.keys(), ...bins.keys()];
    const graphic = resolveGraphic(include.name, files, graphicsPaths([...texts.values()].map((t) => t.toString())));
    menuAt(click.clientX, click.clientY, [
      h('div', { class: 'menu-head figure-name', title: graphic ?? include.name }, graphic ?? include.name),
      h('button', {
        disabled: !graphic,
        title: graphic ? `Show ${graphic}` : `No file in the project matches "${include.name}"`,
        onclick: () => graphic && openFile(graphic),
      }, 'Jump into figure'),
      h('button', { onclick: () => openFile(at.file, include.line) },
        'Jump to where it is included', h('span', { class: 'hint' }, `${at.file.split('/').pop()}:${include.line}`)),
    ]);
  }

  // ------------------------------------------------------------ PDF weight
  let slowPages: SlowPage[] = [];
  const pageList = (pages: SlowPage[]) => {
    const numbers = pages.map((p) => p.page);
    return `page${numbers.length === 1 ? '' : 's'} ${numbers.length > 3 ? `${numbers.slice(0, 3).join(', ')}…` : numbers.join(', ')}`;
  };

  function renderPdfInfo(): void {
    const bytes = compile?.hasPdf ? compile.pdfBytes : undefined;
    pdfInfoBtn.hidden = bytes === undefined && !slowPages.length;
    if (pdfInfoBtn.hidden) return;
    const level = bytes === undefined ? 'ok' : pdfSizeLevel(bytes);
    pdfInfoBtn.className = `pdf-info ${slowPages.length ? 'bad' : level}`;
    pdfInfoBtn.replaceChildren(
      bytes !== undefined ? h('span', { class: `size ${level}` }, formatMegabytes(bytes)) : '',
      slowPages.length ? h('span', { class: 'slow' }, icon('error-warning-line', 12), `slow ${pageList(slowPages)}`) : '');
    pdfInfoBtn.title = [
      bytes !== undefined ? `The compiled PDF is ${formatMegabytes(bytes)}. Everyone opening the project downloads all of it.` : '',
      slowPages.length ? `Some pages take long to draw: ${pageList(slowPages)}.` : '',
      'Click for details.',
    ].filter(Boolean).join(' ');
  }

  pdfInfoBtn.addEventListener('click', () => {
    const bytes = compile?.hasPdf ? compile.pdfBytes : undefined;
    const heavy = compile?.heaviestInputs ?? [];
    dialog((close) => [
      h('h2', {}, 'PDF size and speed'),
      ...(bytes !== undefined ? [
        h('p', {}, 'The compiled PDF is ', h('b', { class: `pdf-size-text ${pdfSizeLevel(bytes)}` }, formatMegabytes(bytes)), '. ',
          'Everyone opening the project downloads all of it, which is slow on a home connection; after a compile, viewers only download what changed, usually much less unless a figure changed. ',
          `The size shows green below ${PDF_SIZE_WARN / 1e6} MB, yellow below ${PDF_SIZE_BAD / 1e6} MB, and red above.`),
        ...(heavy.length && pdfSizeLevel(bytes) !== 'ok' ? [
          h('h3', {}, 'Largest files the paper includes'),
          h('ul', {}, ...heavy.map((f) => h('li', {}, h('code', {}, f.path), ` — ${formatMegabytes(f.bytes)}`))),
          h('p', { class: 'muted' }, 'Figures exported at print resolution with losslessly stored images are the usual culprits. 300 dpi JPEG images are plenty for a paper: re-export them, or shrink a PDF figure with ',
            h('code', {}, 'gs -sDEVICE=pdfwrite -dPDFSETTINGS=/printer -sColorConversionStrategy=RGB -o small.pdf big.pdf'), '.'),
        ] : []),
      ] : []),
      ...(slowPages.length ? [
        h('h3', {}, 'Slow pages'),
        h('ul', {}, ...slowPages.map((p) => h('li', {},
          `Page ${p.page}: ${(p.ms / 1000).toFixed(1)} s to draw here`,
          p.ops ? `, ${p.ops.toLocaleString('en-US')} drawing operations` : '', '.'))),
        h('p', {}, 'Usually a plot with very many vector elements, such as a scatter plot with tens of thousands of points: every viewer redraws each one. ',
          'Rasterize the dense part (matplotlib: ', h('code', {}, 'rasterized=True'), ' on the scatter, then save the PDF with ', h('code', {}, 'dpi=300'), '), or save the figure as a PNG.'),
      ] : []),
      h('div', { class: 'actions' }, h('button', { class: 'primary', onclick: close }, 'OK')),
    ]);
  });

  // ------------------------------------------------------------ comments
  let pinsTimer: number | undefined;
  let pinsRequest = 0;
  const comments = new Comments({
    project: () => project,
    doc,
    me: () => me,
    canModerate: () => meInfo.admin,
    canSendAi: () => !readOnly,
    reveal: (t) => revealThread(t),
    onChange: () => {
      updateEditorComments();
      viewer.setCommentsPanel(comments.panel, comments.openCount);
      schedulePins(500);
    },
  });
  viewer.setCommentsPanel(comments.panel, comments.openCount);

  // -------------------------------------------------- NeoSetzer AI annotations
  const aiPanel = new AiAnnotationsPanel({
    project: () => project,
    doc,
    canSend: () => !readOnly,
    reveal: (a) => {
      if (a.from === null || a.to === null) return;
      openFile(a.path);
      setTimeout(() => current?.selectRange(a.from!, a.to!), 0);
    },
    onChange: () => {
      updateEditorAiMarks();
      viewer.setAiPanel(aiPanel.panel, aiPanel.pendingCount);
      schedulePins(400);
    },
  });
  viewer.setAiPanel(aiPanel.panel, aiPanel.pendingCount);

  // ------------------------------------------------------------ chat
  const chat = new Chat({
    project: () => project,
    doc,
    me: () => me,
    present: () => [...new Set([...(awareness.getStates() as Map<number, PeerState>).values()].map((s) => s.user?.name).filter((n): n is string => Boolean(n)))],
    visible: () => viewer.activeTab === 'chat',
    isFile: (path) => texts.has(path) || bins.has(path),
    openRef: (ref) => {
      if ('commentId' in ref) goToThread(ref.commentId);
      else if (texts.has(ref.file)) openFile(ref.file, ref.line);
      else toast(`"${ref.file}" is not a text file in this project.`);
    },
    onChange: () => {
      viewer.setChatPanel(chat.panel, chat.unread, chat.mentioned > 0);
      updateDocumentTitle();
    },
  });
  viewer.setChatPanel(chat.panel, chat.unread, chat.mentioned > 0);
  function updateDocumentTitle(): void {
    document.title = `${chat.titlePrefix}${projectName} — TeXWerk`;
  }

  function updateEditorComments(): void {
    if (!current || !currentPath) return;
    current.setComments(comments.visible(currentPath).map((t) => ({
      id: t.id, from: t.from!, to: t.to!, color: colorFor(t.login.replace(/:agent$/, '')), replies: t.messages.length,
    })));
    updateEditorAiMarks();
  }

  function updateEditorAiMarks(): void {
    if (!current || !currentPath) return;
    const presets = aiPresets(doc);
    current.setAiMarks(aiPanel.visible(currentPath).map((a) => ({
      id: a.id,
      from: a.from!,
      to: a.to!,
      number: a.number,
      tooltip: `AI #${a.number || '?'}${aiPresetName(presets, a.preset) ? ` · ${aiPresetName(presets, a.preset)}` : ''}\n${a.comment || 'Preset instruction'}`.slice(0, 400),
    })));
  }

  /** Open a thread from a chat reference or a comment link: its card and its text. */
  function goToThread(id: string): void {
    const t = comments.find(id);
    if (!t) { toast('That comment no longer exists.'); return; }
    viewer.showTab('comments');
    comments.select(t.id);
    revealThread(t);
  }

  function revealThread(t: CommentThread): void {
    if (t.from === null) { toast('The text this comment was on has been deleted.'); return; }
    openFile(t.path);
    setTimeout(() => current?.selectRange(t.from!, t.to!), 0);
  }

  function schedulePins(delay: number): void {
    window.clearTimeout(pinsTimer);
    pinsTimer = window.setTimeout(() => void refreshPins(), delay);
  }
  async function refreshPins(): Promise<void> {
    const threads = comments.visible();
    const aiItems = aiPanel.visible();
    if (!viewer.pdfLoaded || (!threads.length && !aiItems.length)) { viewer.setPins([]); return; }
    const request = ++pinsRequest;
    const targets = [
      ...threads.map((t) => ({ kind: 'comment' as const, file: t.path, line: t.line, t })),
      ...aiItems.map((a) => ({ kind: 'ai' as const, file: a.path, line: a.line ?? 1, a })),
    ];
    try {
      const r = await api<{ results: Array<{ page: number; x: number; top: number; bottom: number } | null> }>('POST', `/api/synctex/lines?project=${encodeURIComponent(project)}`,
        { items: targets.map((x) => ({ file: x.file, line: x.line })) });
      if (request !== pinsRequest) return;
      const pins: PdfPin[] = [];
      for (const [i, target] of targets.entries()) {
        const pos = r.results[i];
        if (!pos) continue;
        // SyncTeX knows the paragraph; the PDF's own text says where the words are.
        const spot = await viewer.locate(pos.page, pos.top, pos.bottom, target.kind === 'ai' ? target.a.quote : target.t.quote, pos.x);
        if (!spot) continue;
        if (target.kind === 'comment') {
          const t = target.t;
          pins.push({ id: t.id, page: pos.page, x: spot.x, y: spot.y, width: spot.width, height: spot.height, boxes: spot.boxes, color: colorFor(t.login.replace(/:agent$/, '')), title: `${t.messages[0]?.author}: ${t.messages[0]?.text ?? ''}`.slice(0, 200) });
        } else {
          const a = target.a;
          const pname = aiPresetName(aiPresets(doc), a.preset) || a.preset || '';
          const title = `AI #${a.number || '?'}${pname ? ` · ${pname}` : ''}${a.comment ? `: ${a.comment}` : ''}`;
          pins.push({ id: `ai:${a.id}`, page: pos.page, x: spot.x, y: spot.y, width: spot.width, height: spot.height, boxes: spot.boxes, color: AI_COLOR, title: title.slice(0, 240), kind: 'ai', label: String(a.number || 'AI') });
        }
      }
      if (request !== pinsRequest) return;
      viewer.setPins(pins);
    } catch { /* no synctex: no pins */ }
  }

  const leftSplit = h('div', { class: 'splitter' });
  const rightSplit = h('div', { class: 'splitter right' });
  const body = h('div', { class: 'body' }, tree.root, leftSplit, editorPane, rightSplit, viewer.root);
  const shell = h('div', { class: 'shell' }, toolbar, h('div'), body, statusbar);
  app.replaceChildren(shell);
  restoreLayout(body);
  syncTreeToggleState(body, treeToggle);
  narrowQuery.addEventListener('change', () => {
    if (!narrowQuery.matches) {
      body.classList.remove('show-tree');
      body.classList.remove('show-viewer');
    }
  });
  bindSplitter(leftSplit, body, 'left');
  bindSplitter(rightSplit, body, 'right');

  if (!access) {
    // A small way to change the typed name without leaving the project.
    const nameInput = h('input', { class: 'statusbar-name', value: storedName(), spellcheck: 'false', title: 'Your name', 'aria-label': 'Your name' });
    const rename = () => {
      const v = nameInput.value.trim();
      if (!v || v === storedName()) return;
      storeName(v);
      location.reload();
    };
    nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') rename(); });
    statusbar.insertBefore(h('span', { class: 'status-name-wrap' }, h('span', { class: 'status-name-label' }, 'you: '), nameInput), statusCursor);
  }

  // ------------------------------------------------------------ connection
  const wsUrl = () => {
    const url = new URL(withName(`/ws?project=${encodeURIComponent(project)}`), location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return url.href;
  };
  let synced = false;
  let pendingOpen: string | null = new URLSearchParams(location.search).get('file');
  // A comment link (?comment=<id>): opened once the document is here.
  const pendingComment = new URLSearchParams(location.search).get('comment');
  const provider = new Provider({
    url: wsUrl(),
    doc,
    awareness,
    onStatus: (status, detail) => {
      const dot = status === 'connected' ? 'ok' : status === 'connecting' ? 'warn' : 'bad';
      statusConn.replaceChildren(h('span', { class: `dot ${dot}` }), h('span', { class: 'status-conn-label' }, status === 'connected' ? 'live' : status === 'connecting' ? 'connecting…' : `offline${detail ? ` — ${detail}` : ' — reconnecting'}`));
    },
    onSynced: () => {
      if (synced) return;
      synced = true;
      const initial = pendingOpen && (texts.has(pendingOpen) || bins.has(pendingOpen)) ? pendingOpen
        : settings.mainFile && texts.has(settings.mainFile) ? settings.mainFile
          : [...texts.keys()].find((p) => p.endsWith('.tex')) ?? null;
      pendingOpen = null;
      if (initial) openFile(initial);
      else showPlaceholder();
      if (pendingComment) {
        goToThread(pendingComment);
        const url = new URL(location.href);
        url.searchParams.delete('comment');
        history.replaceState(null, '', url);
      }
    },
    onEvent: (event) => onServerEvent(event),
    // The server restarted and reloaded the project: this tab's copy belongs
    // to the old document. Start over from the server's.
    onReset: () => {
      statusConn.replaceChildren(h('span', { class: 'dot warn' }), h('span', { class: 'status-conn-label' }, 'server restarted — reloading…'));
      setTimeout(() => location.reload(), 600);
    },
  });
  window.addEventListener('beforeunload', () => provider.destroy());

  function onServerEvent(event: ServerEvent): void {
    if (event.t === 'hello') {
      me = event.you;
      settings = event.settings;
      hostControl = event.hostControl ?? null;
      if (event.readOnly !== readOnly) {
        readOnly = event.readOnly;
        applyReadOnly();
      }
      awareness.setLocalStateField('user', { name: me.name, color: me.color, colorLight: `${me.color}33`, device: myDeviceId });
      setCompile(event.compile);
      void api<{ compile: CompileSummary; output: string; log: string }>('GET', `/api/compile?project=${encodeURIComponent(project)}`)
        .then((r) => viewer.setCompile(r.compile, r.output, r.log));
      tree.render();
    } else if (event.t === 'compile') {
      setCompile(event.compile);
      if (event.compile.state === 'done') {
        void api<{ compile: CompileSummary; output: string; log: string }>('GET', `/api/compile?project=${encodeURIComponent(project)}`)
          .then((r) => viewer.setCompile(r.compile, r.output, r.log));
      }
    } else if (event.t === 'settings') {
      settings = event.settings;
      tree.render();
    } else if (event.t === 'host_control') {
      hostControl = event.control;
      if (compile) setCompile(compile);
    } else if (event.t === 'role') {
      if (event.readOnly !== readOnly) {
        readOnly = event.readOnly;
        applyReadOnly();
        toast(event.readOnly ? 'You now have view-only access' : 'You can edit again');
      }
    } else if (event.t === 'compile_request') {
      // Browser-initiated requests are handled by the host's NeoSetzer; if this
      // browser clicked, runCompile() already showed a confirmation toast.
    } else if (event.t === 'history' || event.t === 'git') {
      if (historyView) scheduleHistoryRefresh();
    } else if (event.t === 'renamed') {
      if (currentPath === event.from) setTimeout(() => openFile(event.to), 30);
    } else if (event.t === 'moved') {
      followMove(event.to);
    } else if (event.t === 'notice') {
      toast(event.message);
    }
  }

  /** View-only access: nothing on screen may look like it changes the project. */
  function applyReadOnly(): void {
    roBadge.hidden = !readOnly;
    updateTitleAffordance();
    for (const b of [compileMore, labelBtn, gitBtn, agentBtn]) b.hidden = readOnly;
    tree.setReadOnly(readOnly);
    if (currentPath) {
      const path = currentPath;
      currentPath = null;
      openFile(path);
    }
  }

  shareBtn.addEventListener('click', () => showShareDialog(project, meInfo));

  // ------------------------------------------------------------ renaming
  /**
   * The project now lives at `to` — renamed from this tab or another. The
   * server closes our socket once the folder has moved; pointing the provider
   * at the new id first makes the reconnect resume the same document.
   */
  function followMove(to: string): void {
    if (to === project) return;
    project = to;
    projectName = to.split('/').pop()!;
    titleEl.dataset.midFull = projectName;
    titleEl.textContent = projectName;
    updateTitleAffordance();
    fitMiddle(titleEl);
    updateDocumentTitle();
    const params = new URLSearchParams(location.search);
    params.set('project', to);
    history.replaceState(history.state, '', `${location.pathname}?${params}`);
    provider.setUrl(wsUrl());
  }

  // Click the name to rename the project in a dialog. Only the owner may (the
  // server checks too); a view-only person or a non-owner just sees the name.
  let canRename = !access;
  let renaming = false;
  const updateTitleAffordance = () => {
    titleEl.classList.toggle('editable', canRename && !readOnly);
    titleEl.dataset.midFull = projectName;
    titleEl.title = canRename && !readOnly ? `${projectName} — click to rename` : projectName;
    fitMiddle(titleEl);
  };
  if (access) {
    void api<{ canManage?: boolean }>('GET', `/api/access?project=${encodeURIComponent(project)}`)
      .then((r) => { canRename = Boolean(r.canManage); updateTitleAffordance(); }, () => {});
  }
  updateTitleAffordance();
  titleEl.addEventListener('click', async () => {
    if (!canRename || readOnly || renaming) return;
    const name = await prompt('Rename project', 'The project folder on the server is renamed too.', projectName, 'Rename');
    if (!name || name === projectName) return;
    renaming = true;
    setStatus('Renaming…');
    try {
      const r = await api<{ id: string }>('POST', `/api/projects/rename?project=${encodeURIComponent(project)}&newName=${encodeURIComponent(name)}`);
      followMove(r.id);
      updateTitleAffordance();
      toast(`Renamed to ${projectName}`, 'ok');
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      renaming = false;
      setStatus(null);
    }
  });

  // ------------------------------------------------------------ files
  function showPlaceholder(): void {
    current?.destroy();
    current = null;
    currentPath = null;
    // No editor, no history: the undo/redo buttons stay greyed out.
    historyToken++;
    undoBtn.disabled = true;
    redoBtn.disabled = true;
    editorHead.replaceChildren(
      h('div', { class: 'pane-head-main' },
        h('span', { class: 'pane-head-id' }, h('span', { class: 'label' }, 'Editor'))),
      h('div', { class: 'pane-head-sub' }, authorsLegend));
    editorHost.replaceChildren(h('div', { class: 'editor-placeholder' },
      h('div', {}, h('div', {}, 'No file open.'), h('div', { class: 'muted' }, 'Pick a file on the left, or drop files there to upload.'))));
    awareness.setLocalStateField('file', null);
    awareness.setLocalStateField('cursor', null);
    tree.select(null);
  }

  type SavedView = { anchor: number; scrollTop: number };
  const posKey = (path: string) => `texwerk-pos:${project}:${path}`;
  function loadViewState(path: string): SavedView | undefined {
    try {
      const raw = JSON.parse(localStorage.getItem(posKey(path)) ?? 'null') as Partial<SavedView> | null;
      if (raw && typeof raw.anchor === 'number' && typeof raw.scrollTop === 'number' && Number.isFinite(raw.anchor) && Number.isFinite(raw.scrollTop)) {
        return { anchor: raw.anchor, scrollTop: raw.scrollTop };
      }
    } catch { /* private mode or bad JSON */ }
    return undefined;
  }
  function saveViewState(path: string, anchor: number, scrollTop: number): void {
    try { localStorage.setItem(posKey(path), JSON.stringify({ anchor, scrollTop })); } catch { /* private mode */ }
  }
  window.addEventListener('pagehide', () => current?.flushViewState());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') current?.flushViewState(); });

  function openFile(path: string, line?: number, column?: number): void {
    if (historyView) closeHistory();
    const ytext = texts.get(path);
    if (!ytext) {
      const info = bins.get(path);
      if (!info) { toast(`${path} is not in the project`, 'bad'); return; }
      viewer.showFile(path, info.hash);
      tree.setViewing(path);
      if (isNarrowViewport()) {
        body.classList.remove('show-tree');
        body.classList.add('show-viewer');
        syncMobileNav();
      }
      return;
    }
    if (currentPath !== path) {
      current?.destroy();
      // Our caret leaves the old file before it appears in the new one.
      awareness.setLocalStateField('cursor', null);
      editorHost.replaceChildren();
      const token = ++historyToken;
      current = new CodeEditor(editorHost, {
        path,
        ytext,
        readOnly,
        awareness,
        vim: vimOn,
        spellcheck: spellOn,
        project: {
          texts: () => [...texts.entries()].map(([p, t]) => [p, () => t.toString()] as [string, () => string]),
          files: () => [...texts.keys(), ...bins.keys()],
        },
        restore: line === undefined ? loadViewState(path) : undefined,
        onViewState: (anchor, scrollTop) => saveViewState(path, anchor, scrollTop),
        onCursor: (l, c) => { statusCursor.textContent = `Ln ${l}, Col ${c}`; },
        onCompile: () => void runCompile(),
        onSyncToPdf: (line) => void syncToPdf(line),
        onComment: (from, to, rect) => {
          const quote = ytext.toString().slice(from, to);
          comments.compose(path, from, to, quote, rect, () => current?.view.focus());
        },
        onOpenThread: (ids, rect) => comments.openThread(ids[0], rect),
        onAiAnnotate: (from, to, rect) => {
          const quote = ytext.toString().slice(from, to);
          aiPanel.compose(path, from, to, quote, rect, () => current?.view.focus());
        },
        onOpenAiAnnotation: (id, rect) => aiPanel.openAnnotation(id, rect),
        onHistory: (state) => {
          // A file switch makes the previous editor's late events irrelevant.
          if (token !== historyToken) return;
          undoBtn.disabled = !state.canUndo;
          redoBtn.disabled = !state.canRedo;
        },
      });
      currentPath = path;
      updateEditorComments();
      awareness.setLocalStateField('file', path);
      const isMain = path === settings.mainFile;
      // Two fixed-height rows: main title row (always --bar-h) + optional
      // Authors legend sub-row (the exact same height). Enabling Authors
      // therefore doubles the bar height (32+32=64px on desktop/iPad >900px,
      // 44+44=88px on mobile layout), like VSCode's editor title + sub-bar.
      editorHead.replaceChildren(
        h('div', { class: 'pane-head-main' },
          h('span', { class: 'pane-head-id' },
            h('span', { class: 'label' }, 'Editor'),
            h('span', { class: 'path' }, path),
            isMain ? h('span', { class: 'main-badge' }, 'MAIN') : ''),
          h('span', { class: 'pane-head-actions' },
            h('span', { class: 'pane-head-group undo-group' }, undoBtn, redoBtn),
            h('span', { class: 'pane-head-group toggles-group' }, authorsBtn, spellBtn, vimBtn))),
        h('div', { class: 'pane-head-sub' }, authorsLegend));
      updateAuthors();
      // A long path is cut in the middle, so the file name stays readable.
      fitMiddleAll(editorHead, '.path');
      tree.select(path);
      const url = new URL(location.href);
      url.searchParams.set('file', path);
      history.replaceState(null, '', url);
    }
    if (isNarrowViewport() && (body.classList.contains('show-tree') || body.classList.contains('show-viewer'))) {
      body.classList.remove('show-tree', 'show-viewer');
      syncMobileNav();
    }
    if (line) setTimeout(() => current?.goToLine(line, true, column), 0);
    else current!.view.focus();
  }

  // An open file deleted or renamed elsewhere.
  texts.observe((event) => {
    if (currentPath && event.keysChanged.has(currentPath) && !texts.has(currentPath)) {
      const gone = currentPath;
      setTimeout(() => { if (currentPath === gone && !texts.has(gone)) showPlaceholder(); }, 60);
    }
  });
  bins.observe((event) => {
    const viewing = viewer.viewingFile;
    if (viewing && event.keysChanged.has(viewing)) {
      const info = bins.get(viewing);
      if (info) viewer.showFile(viewing, info.hash);
      else { viewer.closeFile(); tree.setViewing(null); }
    }
  });

  // ------------------------------------------------------------ presence
  function renderPresence(): void {
    // Group by stable browser device id, never by name|color: two collaborators
    // named "Sam" have the same colorFor(name) and must both stay visible.
    const states = awareness.getStates() as Map<number, PeerState>;
    const summary = buildPresenceSummary(states, doc.clientID, (id) => awareness.meta.get(id)?.lastUpdated ?? 0);
    tree.setPresence(summary.byFile);
    const sorted = summary.groups;
    presencePeople = sorted.map((g) => ({
      isMe: g.isMe, user: g.user, agent: g.agent, files: g.files, active: g.active ?? undefined,
    }));
    moreBtn.classList.toggle('has-people', summary.othersCount > 0);
    presenceEl.replaceChildren(...sorted.map((g, i) => {
      const entry = presencePeople[i];
      const u = g.user;
      const elsewhere = g.isMe && g.sessions.length > 1 ? `, also open in ${g.sessions.length - 1} other window${g.sessions.length > 2 ? 's' : ''}` : '';
      const node = h('span', {
        class: `person${g.isMe ? ' me' : ''}${entry.agent ? ' agent' : ''}`,
        style: `background:${u.color}`,
        title: `${u.name}${g.isMe ? ` (you${elsewhere})` : ''}${g.files ? ` — ${g.files}` : ''}`,
      }, entry.agent ? icon('robot-2-line', 12) : initials(u.name));
      if (!g.isMe && entry.active) node.addEventListener('click', () => followPeer(entry.active!));
      return node;
    }));
  }
  awareness.on('change', renderPresence);

  /** Jump to where someone is working. */
  function followPeer(state: PeerState): void {
    if (!state.file) return;
    openFile(state.file);
    const cursor = state.cursor as { head?: unknown } | null | undefined;
    const ytext = texts.get(state.file);
    if (cursor?.head && ytext && current) {
      try {
        const rel = Y.createRelativePositionFromJSON(cursor.head);
        const abs = Y.createAbsolutePositionFromRelativePosition(rel, doc);
        if (abs && abs.type === ytext) current.revealPosition(abs.index);
      } catch { /* stale */ }
    }
  }

  // ------------------------------------------------------------ compile
  let compileClickedAt = 0;
  let compileLabelTimer: number | undefined;
  function setCompile(summary: CompileSummary): void {
    compile = summary;
    viewer.setCompile(summary);
    renderPdfInfo();
    const running = summary.state === 'running';
    // A compile with nothing to do finishes in a tenth of a second; keep the
    // busy state up long enough to be seen, so a click visibly did something.
    window.clearTimeout(compileLabelTimer);
    const shownFor = Date.now() - compileClickedAt;
    if (running || shownFor < 700) {
      compileBtn.replaceChildren(h('span', { class: 'play-glyph' }, icon('loader-4-line', 14, 'spin')), h('span', { class: 'recompile-word' }, 'Compiling'));
      compileBtn.classList.add('busy');
      if (!running) compileLabelTimer = window.setTimeout(() => setCompile(summary), 700 - shownFor);
      if (!running) return;
    } else {
      const deny = externalCompileUi() && hostControl?.webCompile === 'deny';
      compileBtn.replaceChildren(
        h('span', { class: 'play-glyph' }, icon(deny ? 'prohibited-line' : 'play-fill')),
        h('span', { class: 'recompile-word' }, externalCompileUi() ? (deny ? 'Host Controlled' : 'Request Compile') : 'Recompile'));
      compileBtn.classList.remove('busy');
    }
    compileBtn.disabled = externalCompileUi() && hostControl?.webCompile === 'deny';
    if (externalCompileUi()) {
      compileBtn.title = hostControl?.webCompile === 'deny'
        ? 'Compilation is controlled exclusively by NeoSetzer on the host'
        : 'Request a compile from NeoSetzer on the host (compiler and engine are managed by NeoSetzer)';
    } else {
      compileBtn.title = 'Compile (Ctrl+S / Ctrl+Enter)';
    }
    const errors = summary.issues.filter((i) => i.level === 'error').length;
    const finished = new Date(summary.finishedAt);
    const fullTime = finished.toLocaleTimeString();
    const shortTime = finished.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    const texts = (full: string, short: string) => [
      h('span', { class: 'status-text-full' }, full),
      h('span', { class: 'status-text-short' }, short),
    ];
    if (running) {
      const text = `compiling${summary.by ? ` (${summary.by})` : ''}…`;
      statusCompile.replaceChildren(h('span', { class: 'dot warn' }), ...texts(text, text));
    } else if (summary.rev === 0) {
      statusCompile.replaceChildren(h('span', { class: 'dot' }), ...texts('not compiled', 'not compiled'));
    } else {
      const dot = h('span', { class: `dot ${summary.ok ? 'ok' : errors ? 'bad' : 'warn'}` });
      if (summary.ok) {
        statusCompile.replaceChildren(dot, ...texts(
          summary.upToDate ? `up to date — nothing changed since the last compile (${fullTime})` : `compiled ${fullTime}`,
          summary.upToDate ? `up to date ${shortTime}` : `compiled ${shortTime}`,
        ));
      } else {
        const text = `${errors} error${errors === 1 ? '' : 's'}`;
        statusCompile.replaceChildren(dot, ...texts(text, text));
      }
    }
    if (!running && compileClickedAt && Date.now() - compileClickedAt < 5 * 60_000 && summary.by === me.name) {
      compileClickedAt = 0;
      if (summary.upToDate && summary.ok) toast('Already up to date — nothing changed since the last compile.', '', 2200);
      statusCompile.classList.remove('flash');
      void statusCompile.offsetWidth;
      statusCompile.classList.add('flash');
    }
  }

  function externalCompileUi(): boolean {
    return Boolean(hostControl?.externalCompile);
  }

  async function runCompile(clean = false): Promise<void> {
    if (externalCompileUi() && (clean || hostControl?.webCompile === 'deny')) return;
    compileClickedAt = Date.now();
    viewer.noteCompileClicked(me.name);
    compileBtn.replaceChildren(
      h('span', { class: 'play-glyph' }, icon('loader-4-line', 14, 'spin')),
      h('span', { class: 'recompile-word' }, externalCompileUi() ? 'Requesting' : 'Compiling'));
    compileBtn.classList.add('busy');
    try {
      const r = await api<{ accepted?: boolean; policy?: string }>('POST', `/api/compile?project=${encodeURIComponent(project)}${clean ? '&clean=1' : ''}`);
      if (externalCompileUi()) {
        // Real compile progress arrives over WS from the host when PhiTeX starts.
        if (compile) setCompile(compile);
        toast(r?.accepted === false
          ? 'Compilation is controlled by NeoSetzer on the host.'
          : 'Compile request sent to NeoSetzer on the host.', '', 2600);
      }
    } catch (err) {
      if (externalCompileUi() && compile) setCompile(compile);
      toast((err as Error).message, 'bad');
    }
  }

  async function saveSettings(patch: Partial<ProjectSettings>): Promise<void> {
    try {
      const r = await api<{ settings: ProjectSettings }>('POST', `/api/settings?project=${encodeURIComponent(project)}`, patch);
      settings = r.settings;
      tree.render();
    } catch (err) { toast((err as Error).message, 'bad'); }
  }

  /**
   * Show a source line in the PDF: the cursor's (Ctrl+Alt+→), or a
   * double-clicked one — which stays quiet where the PDF has nothing, since
   * double-clicking is also how people select a word.
   */
  async function syncToPdf(clicked?: number): Promise<void> {
    if (!current || !currentPath) return;
    const line = clicked ?? current.currentLine();
    const r = await api<{ page: number | null; y?: number; rect?: { x: number; y: number; w: number; h: number }; reason?: string }>('GET', `/api/synctex/view?project=${encodeURIComponent(project)}&file=${encodeURIComponent(currentPath)}&line=${line}`);
    if (r.page) viewer.revealInPdf(r.page, r.y ?? 0, r.rect);
    else if (clicked === undefined) toast(r.reason === 'updating' ? 'Sync data is still updating — try again in a moment.' : 'No position in the PDF for this line (compile first).');
  }

  compileBtn.addEventListener('click', () => void runCompile());
  compileMore.addEventListener('click', () => {
    const mainSelect = h('select', {});
    for (const p of [...texts.keys()].filter((f) => f.endsWith('.tex')).sort()) {
      mainSelect.append(h('option', { value: p, selected: p === settings.mainFile }, p));
    }
    mainSelect.addEventListener('change', () => void saveSettings({ mainFile: mainSelect.value }));
    const engine = h('select', {});
    for (const e of ['pdflatex', 'xelatex', 'lualatex'] as const) engine.append(h('option', { value: e, selected: e === settings.engine }, e));
    engine.addEventListener('change', () => void saveSettings({ engine: engine.value as ProjectSettings['engine'] }));
    const auto = h('input', { type: 'checkbox', checked: settings.autoCompile });
    auto.addEventListener('change', () => void saveSettings({ autoCompile: (auto as HTMLInputElement).checked }));
    if (externalCompileUi()) {
      const policyText = hostControl?.webCompile === 'deny'
        ? 'Only host NeoSetzer triggers compiles'
        : hostControl?.webCompile === 'ask'
          ? 'Compile requests need host confirmation'
          : 'Web compile requests are sent to host NeoSetzer';
      toggleMenu(compileMore, [
        h('div', { class: 'menu-head' }, 'Compile — Managed by NeoSetzer'),
        h('div', { class: 'menu-field' }, h('span', { class: 'muted' }, 'compiler'), h('span', {}, hostControl?.compilerLabel || 'NeoSetzer (PhiTeX)')),
        h('div', { class: 'menu-field' }, h('span', { class: 'muted' }, 'policy'), h('span', { class: 'muted' }, policyText)),
        h('div', { class: 'menu-field' }, h('span', { class: 'muted' }, 'main'), mainSelect),
        h('div', { class: 'menu-sep' }),
        h('button', { onclick: () => viewer.showTab('log') }, 'Show compile log'),
      ]);
      return;
    }
    toggleMenu(compileMore, [
      h('div', { class: 'menu-head' }, 'Compile'),
      h('label', { class: 'item' }, auto, 'Auto-compile after edits'),
      h('div', { class: 'menu-field' }, h('span', { class: 'muted' }, 'main'), mainSelect),
      h('div', { class: 'menu-field' }, h('span', { class: 'muted' }, 'engine'), engine),
      h('div', { class: 'menu-sep' }),
      h('button', { onclick: () => viewer.showTab('log') }, 'Show compile log'),
      h('button', { title: 'Delete all build files (aux, bbl, …) and compile again', onclick: () => void runCompile(true) }, 'Recompile from scratch'),
    ]);
  });

  // ------------------------------------------------------------ history
  let historyTimer: number | undefined;
  function scheduleHistoryRefresh(): void {
    window.clearTimeout(historyTimer);
    historyTimer = window.setTimeout(() => void historyView?.refresh(), 400);
  }

  function openHistory(): void {
    if (historyView) { closeHistory(); return; }
    historyView = new HistoryView({ project: () => project, onClose: closeHistory, onLabel: openLabelDialog });
    editorPane.style.display = 'none';
    rightSplit.style.display = 'none';
    viewer.root.style.display = 'none';
    body.append(historyView.root);
    historyBtn.classList.add('on');
    void historyView.refresh().catch((err) => toast((err as Error).message, 'bad'));
  }

  function closeHistory(): void {
    historyView?.destroy();
    historyView?.root.remove();
    historyView = null;
    editorPane.style.display = '';
    rightSplit.style.display = '';
    viewer.root.style.display = '';
    historyBtn.classList.remove('on');
  }
  historyBtn.addEventListener('click', openHistory);

  // ------------------------------------------------------------ large files
  type LargeFile = { path: string; bytes: number };

  // "Don't ask again" holds for this project in this browser: another
  // project's repository may well need the warning.
  const largeFilesKey = () => `texwerk-large-files-ok:${project}`;
  const largeFilesAllowed = () => { try { return localStorage.getItem(largeFilesKey()) === '1'; } catch { return false; } };
  const setLargeFilesAllowed = (on: boolean) => {
    try { if (on) localStorage.setItem(largeFilesKey(), '1'); else localStorage.removeItem(largeFilesKey()); } catch { /* private mode: ask every time */ }
  };

  function confirmLargeFiles(files: LargeFile[]): Promise<boolean> {
    return new Promise((resolve) => {
      let proceed = false;
      const dontAsk = h('input', { type: 'checkbox' });
      const cancel = h('button', { class: 'primary' }, 'Cancel');
      const one = files.length === 1;
      const refused = files.some((f) => f.bytes > GITHUB_MAX_FILE_BYTES);
      const closeDialog = dialog((close) => [
        h('h2', {}, `Commit ${files.length === 1 ? 'a large file' : `${files.length} large files`}?`),
        h('ul', { class: 'large-files' }, ...files.map((f) => h('li', {},
          h('code', {}, f.path), ` — ${formatMegabytes(f.bytes)}`,
          f.bytes > GITHUB_MAX_FILE_BYTES ? h('span', { class: 'bad' }, ' (too big for GitHub)') : ''))),
        h('p', {}, `${one ? 'This file is' : 'These files are'} ${LARGE_FILE_BYTES / 1e6} MB or more. Git keeps every version of a file for good: once committed and pushed, `,
          `${one ? 'it stays' : 'they stay'} in the repository's history and every clone downloads ${one ? 'it' : 'them'}, even after you delete or shrink ${one ? 'it' : 'them'}. `,
          refused ? 'GitHub refuses files over 100 MB, so a push would fail.' : 'GitHub warns about files over 50 MB and refuses them over 100 MB.'),
        h('p', { class: 'muted' }, 'Shrinking a figure first is usually easy: 300 dpi JPEG images are plenty for a paper, and the PDF size button next to Recompile shows how.'),
        h('div', { class: 'actions' },
          h('label', { class: 'dont-ask', title: 'Commit large files in this project without asking, in this browser. Git… turns the question back on.' }, dontAsk, 'Don\'t ask again'),
          cancel,
          h('button', { class: 'danger', onclick: () => {
            proceed = true;
            if ((dontAsk as HTMLInputElement).checked) setLargeFilesAllowed(true);
            close();
          } }, 'Proceed anyway')),
      ], { onClose: () => resolve(proceed) });
      cancel.addEventListener('click', closeDialog);
      // Enter should never commit the large files: the safe answer has the focus.
      cancel.focus();
    });
  }

  /**
   * Send a request that commits. When the server answers with large files
   * instead, ask, and send it again with `allowLarge` — or return null.
   */
  async function committing<T>(send: (allowLarge: boolean) => Promise<T>): Promise<T | null> {
    if (largeFilesAllowed()) return send(true);
    try {
      return await send(false);
    } catch (err) {
      const files = err instanceof ApiError && err.status === 409 ? err.data.largeFiles as LargeFile[] | undefined : undefined;
      if (!files?.length) throw err;
      if (!await confirmLargeFiles(files)) return null;
      return send(true);
    }
  }

  function openLabelDialog(): void {
    dialog((close) => {
      const input = h('input', { placeholder: 'e.g. Submitted to NeurIPS', spellcheck: 'false' });
      const go = h('button', { class: 'primary' }, 'Label');
      const submit = async () => {
        const message = input.value.trim();
        if (!message) { input.focus(); return; }
        go.disabled = true;
        try {
          const done = await committing((allowLarge) => api('POST', `/api/label?project=${encodeURIComponent(project)}`, { message, allowLarge }));
          if (!done) { go.disabled = false; input.focus(); return; }
          close();
          toast(`Labelled "${message}"`, 'ok');
          if (historyView) scheduleHistoryRefresh();
        } catch (err) { toast((err as Error).message, 'bad'); go.disabled = false; }
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') void submit(); });
      go.addEventListener('click', () => void submit());
      return [
        h('h2', {}, 'Label this version'),
        h('p', { class: 'muted' }, 'Saves the whole project as a named version: a git commit authored by you. Labels show in the history, can be reverted to, and are what Git… pushes.'),
        input,
        h('div', { class: 'actions' }, h('button', { onclick: close }, 'Cancel'), go),
      ];
    });
  }
  labelBtn.addEventListener('click', openLabelDialog);

  // ------------------------------------------------------------ git
  gitBtn.addEventListener('click', () => {
    dialog((close) => {
      const info = h('div', { class: 'kv' }, h('span', {}, 'loading…'));
      const remote = h('input', { placeholder: 'git@github.com:you/paper.git', spellcheck: 'false' });
      const out = h('pre', { class: 'out', hidden: true });
      const keyBox = h('div', { class: 'deploy-key' });
      const run = async (label: string, work: () => Promise<{ output?: string }>) => {
        out.hidden = false;
        out.classList.remove('bad');
        out.textContent = `${label}…`;
        try {
          const r = await work();
          out.textContent = r.output || `${label}: done.`;
        } catch (err) {
          out.classList.add('bad');
          out.textContent = (err as Error).message;
        }
        await load();
      };
      const load = async () => {
        const r = await api<{ status: { branch: string; remote: string; ahead: number | null; behind: number | null; dirty: boolean; hasCommits: boolean }; deployKey: string | null; host: string }>('GET', `/api/git?project=${encodeURIComponent(project)}`);
        const { status } = r;
        // Filled on first load even though the field has focus; later only if untouched.
        if (!remote.dataset.loaded || document.activeElement !== remote) remote.value = status.remote;
        remote.dataset.loaded = '1';
        info.replaceChildren(
          h('span', {}, 'branch'), h('b', {}, status.branch),
          h('span', {}, 'since label'), h('b', {}, !status.hasCommits ? 'no labels yet — label a version to make the first commit' : status.dirty ? 'unlabelled changes' : 'nothing new'),
          h('span', {}, 'remote'), h('b', {}, status.ahead === null ? (status.remote ? 'not pushed yet' : 'none')
            : `${status.ahead} to push, ${status.behind} to pull`),
          ...(largeFilesAllowed() ? [h('span', {}, 'large files'), h('b', {}, 'committed without asking (this browser) ',
            h('button', { class: 'ghost', onclick: () => { setLargeFilesAllowed(false); void load(); } }, 'Ask again'))] : []));
        renderKey(r.deployKey, status.remote || remote.value.trim(), r.host);
      };
      const createKey = h('button', { class: 'primary', onclick: () => void api('POST', `/api/git/deploy-key?project=${encodeURIComponent(project)}`).then(load, (err) => toast((err as Error).message, 'bad')) }, 'Create this project\'s deploy key');
      const closeBtn = h('button', { onclick: close }, 'Close');
      const foot = h('div', { class: 'actions' }, closeBtn);
      /** GitHub owner/repo from a remote URL, when it is one. */
      const githubRepo = (url: string) => /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(url);
      const renderKey = (key: string | null, url: string, host: string) => {
        const ssh = /^(git@|ssh:\/\/)/.test(url);
        if (url && !ssh) {
          keyBox.replaceChildren(h('p', { class: 'muted' }, 'This remote uses HTTPS: fine for pulling public repositories. To push, use the SSH address (git@github.com:owner/repo.git) and a deploy key.'));
          foot.replaceChildren(closeBtn);
          return;
        }
        if (!key) {
          keyBox.replaceChildren(
            h('p', { class: 'muted' }, 'To push to (or pull from) a private repository, this project gets its own SSH key, which you add to that one repository as a deploy key. It can reach that repository and nothing else, and it does not depend on anyone\'s personal account.'));
          foot.replaceChildren(closeBtn, createKey);
          return;
        }
        foot.replaceChildren(closeBtn);
        const m = githubRepo(url);
        const repo = m ? `${m[1]}/${m[2]}` : 'OWNER/REPO';
        const title = `TeXWerk: ${projectName} (${host})`;
        const agentText = [
          `Please give the TeXWerk server push access to the GitHub repository ${repo}, using the GitHub CLI (gh).`,
          '',
          ...(m ? [] : [
            'The TeXWerk project has no GitHub remote yet. First create a private repository for it (ask me for the',
            `owner and name if unsure; suggested name: ${projectName.replace(/[^\w.-]+/g, '-')}), e.g.:`,
            '    gh repo create OWNER/REPO --private',
            'and tell me its SSH address (git@github.com:OWNER/REPO.git) so I can paste it into TeXWerk as the remote.',
            '',
          ]),
          `Then add this SSH public key to ${repo} as a deploy key WITH WRITE ACCESS:`,
          '',
          "cat > /tmp/texwerk-deploy-key.pub <<'EOF'",
          key,
          'EOF',
          `gh repo deploy-key add /tmp/texwerk-deploy-key.pub --repo ${repo} --allow-write --title "${title}"`,
          '',
          `Check it with: gh repo deploy-key list --repo ${repo}`,
          'It is a public key; it is safe to share. Do not generate a different key: TeXWerk already holds the private half.',
        ].join('\n');
        keyBox.replaceChildren(
          h('p', {}, 'This project\'s deploy key. Add it to ', m ? h('b', {}, repo) : 'the repository', ' with write access — once:'),
          h('pre', { class: 'cmd' }, key),
          h('ul', {},
            h('li', {}, 'By hand: on GitHub open the repository → Settings → Deploy keys → Add deploy key, paste the key, tick ', h('b', {}, 'Allow write access'), '.'),
            h('li', {}, 'Or let your agent do it (it needs the GitHub CLI, gh, logged in as someone who administers the repository): copy the instructions below into it.')),
          h('div', { class: 'actions' },
            h('button', { onclick: () => void copyText(key).then(() => toast('Key copied', 'ok', 1200)) }, 'Copy key'),
            h('button', { onclick: () => void copyText(agentText).then(() => toast('Instructions copied — paste them into your agent', 'ok', 2500)) }, 'Copy instructions for your agent'),
            h('button', { title: 'Check that the server can reach the repository with this key', onclick: () => void run('Testing the connection', () => api('POST', `/api/git/test?project=${encodeURIComponent(project)}`)) }, 'Test connection')),
          h('details', {}, h('summary', {}, 'Show the instructions for your agent'), h('pre', { class: 'cmd agent-text' }, agentText)));
      };
      void load();
      return [
        h('h2', {}, 'Git'),
        h('p', { class: 'muted' }, 'This project is a git repository on the server. Each label is a commit; push sends labels to the remote, pull merges the remote in (unlabelled changes are committed first).'),
        info,
        h('h3', {}, 'Remote (origin)'),
        h('div', { class: 'row' }, remote,
          h('button', { onclick: () => void run('Saving remote', () => api('POST', `/api/git/remote?project=${encodeURIComponent(project)}`, { url: remote.value.trim() })) }, 'Save')),
        h('div', { class: 'row' },
          h('button', { onclick: openLabelDialog }, 'Label version…'),
          h('span', { class: 'spacer' }),
          h('button', { onclick: () => void run('Pulling', async () => (await committing((allowLarge) => api<{ output?: string }>('POST', `/api/git/pull?project=${encodeURIComponent(project)}`, { allowLarge })))
            ?? { output: 'Pull cancelled: nothing was committed or pulled.' }) }, 'Pull'),
          h('button', { class: 'primary', onclick: () => void run('Pushing', () => api('POST', `/api/git/push?project=${encodeURIComponent(project)}`)) }, 'Push')),
        out,
        h('h3', {}, 'Deploy key'),
        keyBox,
        foot,
      ];
    }, { wide: true });
  });

  // ------------------------------------------------------------ agent
  agentBtn.addEventListener('click', () => {
    const origin = location.origin;
    const session = `${origin}/?project=${encodeURIComponent(project)}${access ? '' : `&name=${encodeURIComponent(me.name)}`}`;
    const folder = projectFolderName(project);
    const command = `curl -fsSL ${origin}/texwerk-connect.mjs -o texwerk-connect.mjs && node texwerk-connect.mjs '${session}' '${folder}'`;
    const compileItem = !externalCompileUi()
      ? h('span', {}, 'The agent can compile and read the result: ', h('code', {}, 'node .texwerk/tw compile'), ' prints errors; the PDF lands in ', h('code', {}, '.texwerk/output.pdf'), '. Instructions are in ', h('code', {}, '.texwerk/AGENT.md'), '.')
      : hostControl?.webCompile === 'deny'
        ? h('span', {}, 'Compiles are host-controlled: ', h('code', {}, 'node .texwerk/tw compile'), ' explains why web builds are off. After the host compiles, the PDF lands in ', h('code', {}, '.texwerk/output.pdf'), '. Instructions are in ', h('code', {}, '.texwerk/AGENT.md'), '.')
        : h('span', {}, 'The agent can request a host compile with ', h('code', {}, 'node .texwerk/tw compile'), ' — it waits for NeoSetzer on the host to build (per Web Compile Requests policy) and prints the result; the PDF lands in ', h('code', {}, '.texwerk/output.pdf'), '. Instructions are in ', h('code', {}, '.texwerk/AGENT.md'), '.');
    let launchInFlight = false;
    let launchLabel = 'Launch Agent';
    let closeAgentDialog = (): void => {};
    const openChatForAgent = (): void => {
      closeAgentDialog();
      if (isNarrowViewport()) applyMobilePane('chat');
      else viewer.showTab('chat');
      chat.focusInput();
    };
    const launchBtn = h('button', { class: 'primary' }, launchLabel);
    const openChatBtn = h('button', {
      class: 'agent-open-chat',
      title: 'Switch to the Chat tab and mention @agent to talk to your agent',
      onclick: openChatForAgent,
    }, 'Open Chat (@agent)');
    const launchStatus = h('p', { class: 'muted' }, 'Starts your configured agent CLI on the computer running NeoSetzer — bare, with no preset prompt, directly in the live project folder.');
    const chatTip = h('p', { class: 'agent-chat-tip' }, 'To talk to it from the browser: go to ', h('b', {}, 'Chat'), ' and mention ', h('code', {}, '@agent'), ' (you can also type directly in its terminal).');
    launchBtn.addEventListener('click', async () => {
      if (launchInFlight) return;
      launchInFlight = true;
      launchBtn.setAttribute('disabled', '');
      launchBtn.textContent = 'Starting Agent…';
      launchStatus.className = 'muted';
      launchStatus.textContent = 'Starting on the host without a preset prompt — if NeoSetzer asks for tool confirmation, approve it there.';
      try {
        const r = await api<{ tool?: string; folder?: string; chat_relay?: boolean; message?: string }>('POST', `/api/agent/launch?project=${encodeURIComponent(project)}`, {});
        launchStatus.className = '';
        const started = `Started ${r.tool || 'agent'} on the host without a preset prompt${r.folder ? ` (working directly in ${r.folder})` : ''}.`;
        launchStatus.textContent = started + (r.chat_relay !== false
          ? ' Use the button below (or the Chat tab) and write @agent — your message goes straight to the agent and it replies in Chat.'
          : ' Talk to it in its terminal, or ask it there to run `node .texwerk/tw chat --wait` so it receives @agent chat messages.');
        openChatBtn.classList.add('primary');
        toast(`Agent started on the host${r.tool ? ` (${r.tool})` : ''}`, 'ok', 2500);
      } catch (err) {
        launchStatus.className = 'muted agent-err';
        launchStatus.textContent = (err as Error).message || 'Could not launch the agent on the host.';
      } finally {
        launchInFlight = false;
        launchBtn.removeAttribute('disabled');
        launchBtn.textContent = launchLabel;
      }
    });
    const oneClickBox = h('div', { class: 'agent-oneclick' },
      h('h3', {}, 'One-click on the host (NeoSetzer)'),
      h('p', {}, 'Uses your active agent CLI from NeoSetzer Preferences. It works ', h('b', {}, 'directly in the original project folder'), ' on the host — no mirror copy: saves sync live to everyone here, and compiles run through NeoSetzer (PhiTeX).'),
      h('div', { class: 'actions' }, launchBtn, openChatBtn),
      launchStatus,
      chatTip,
    );
    oneClickBox.style.display = 'none';
    const manualDetails = h('details', { class: 'agent-manual', open: '' },
      h('summary', {}, 'Run on another computer, or use a separate mirror folder'),
      h('p', {}, 'Run this on another computer (needs Node 22+). It mirrors the project into ', h('code', {}, `./${folder}`), ' and keeps it in sync both ways, live, for as long as it runs. (On the host computer itself, an editor or agent can also open the project folder directly — it is already live.)'),
      h('pre', { class: 'cmd' }, command),
      h('div', { class: 'actions' }, h('button', { onclick: () => void copyText(command).then(() => toast('Command copied', 'ok', 1500)) }, 'Copy command')),
      h('h3', {}, 'With a mirror folder'),
      h('ul', {},
        h('li', {}, 'Start Claude Code, Codex or any agent in that folder. Every save it makes reaches everyone here within a fraction of a second, merged character by character with what people are typing, and shows in History as ', h('b', {}, `${me.name} · agent`), '.'),
        h('li', {}, 'Or open the folder in your own editor (VS Code, Vim, Emacs…). Turn on auto-reload of changed files so collaborators\' edits appear in your buffer.'),
        h('li', {}, compileItem),
        h('li', {}, 'Talk to it in the Chat tab: write ', h('code', {}, '@agent'), '. An agent waiting with ', h('code', {}, 'node .texwerk/tw chat --wait'), ' gets the message and answers with ', h('code', {}, 'tw say "…"'), '; it reads the conversation in ', h('code', {}, '.texwerk/chat.md'), '.')),
      h('p', { class: 'muted' }, 'Ctrl+C stops the mirror bridge; the folder stays.'),
    );
    dialog((close) => {
      closeAgentDialog = close;
      return [
        h('h2', {}, 'Bring your own agent — or editor'),
        oneClickBox,
        manualDetails,
        h('div', { class: 'actions' }, h('button', { onclick: close }, 'Close')),
      ];
    }, { wide: true });
    void api<{ available?: boolean; tool?: string; tool_available?: boolean; chat_relay?: boolean }>('GET', `/api/agent/status?project=${encodeURIComponent(project)}`)
      .then((st) => {
        if (!st.available) return;
        oneClickBox.style.display = '';
        manualDetails.removeAttribute('open');
        if (st.tool) {
          launchLabel = `Launch Agent (${st.tool})`;
          launchBtn.textContent = launchLabel;
          if (st.tool_available === false) {
            launchStatus.className = 'muted agent-err';
            launchStatus.textContent = `The selected agent CLI (${st.tool}) was not found on the host. Pick an installed one in NeoSetzer Preferences → AI Settings.`;
            launchBtn.setAttribute('disabled', '');
          }
        }
      })
      .catch(() => { /* one-click unavailable: manual instructions stay expanded */ });
  });

  // ------------------------------------------------------------ download
  function downloadItems(): Node[] {
    const go = (url: string) => { const a = h('a', { href: withName(url) }); document.body.append(a); a.click(); a.remove(); };
    return [
      h('button', { onclick: () => go(`/api/zip?project=${encodeURIComponent(project)}`) }, 'Project as .zip'),
      h('button', { onclick: () => go(`/api/zip?project=${encodeURIComponent(project)}&comments=1`) }, 'Project as .zip + comments'),
      h('div', { class: 'menu-sep' }),
      h('button', { disabled: !compile?.hasPdf, onclick: () => go(`/pdf/${encodeURIComponent(project)}/output.pdf?download=1`) }, 'Compiled PDF'),
      h('button', { disabled: !compile?.hasPdf, title: 'The PDF with each open comment as a sticky note, for any PDF reader', onclick: () => void downloadAnnotated() }, 'Compiled PDF with comments'),
    ];
  }
  downloadBtn.addEventListener('click', () => toggleMenu(downloadBtn, downloadItems()));

  // Phones hide the secondary toolbar buttons and presence; keep every action and collaborator reachable from one ⋯ menu.
  moreBtn.addEventListener('click', () => {
    const items: Node[] = [];
    const compactToolbar = innerWidth <= 1200;
    const others = presencePeople.filter((p) => !p.isMe);
    if (others.length) {
      items.push(h('div', { class: 'menu-head' }, 'People'));
      for (const p of others) {
        items.push(h('button', {
          class: 'menu-person',
          title: `${p.user.name}${p.files ? ` — ${p.files}` : ''}`,
          disabled: !p.active,
          onclick: () => { if (p.active) followPeer(p.active); },
        },
          h('span', { class: `person${p.agent ? ' agent' : ''}`, style: `background:${p.user.color}` }, p.agent ? icon('robot-2-line', 12) : initials(p.user.name)),
          h('span', { class: 'menu-person-name' }, p.user.name),
          h('span', { class: 'menu-person-file' }, p.files || 'No file open')));
      }
      items.push(h('div', { class: 'menu-sep' }));
    }
    items.push(h('button', { onclick: () => historyBtn.click() }, 'History'));
    if (!readOnly) {
      items.push(
        h('button', { onclick: () => labelBtn.click() }, 'Label version'),
        h('button', { onclick: () => gitBtn.click() }, 'Git…'),
        h('button', { onclick: () => agentBtn.click() }, 'Agent…'),
      );
    }
    if (access) items.push(h('button', { onclick: () => shareBtn.click() }, 'Share…'));
    if (!pdfInfoBtn.hidden) items.push(h('button', { onclick: () => pdfInfoBtn.click() }, 'PDF size & speed…'));
    items.push(h('div', { class: 'menu-sep' }), h('button', { onclick: () => menu(moreBtn, downloadItems()) }, 'Download…'));
    items.push(h('button', { class: 'menu-settings-item', onclick: () => openSettingsDialog() }, 'Settings…', h('span', { class: 'hint' }, 'Ctrl+,')));
    toggleMenu(moreBtn, items);
  });

  async function downloadAnnotated(): Promise<void> {
    await refreshPins();
    const timer = window.setTimeout(() => setStatus('Adding comments to the PDF…'), 500);
    try {
      const r = await fetch(withName(`/pdf/${encodeURIComponent(project)}/output.pdf?comments=1`), {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ positions: viewer.pinPositions() }),
      });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `${r.status}`);
      const url = URL.createObjectURL(await r.blob());
      const a = h('a', { href: url, download: `${projectName} (comments).pdf` });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      toast(`Could not build the PDF: ${(err as Error).message}`, 'bad');
    } finally {
      window.clearTimeout(timer);
      setStatus(null);
    }
  }

  // ------------------------------------------------------------ window-level drop
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    dragDepth++;
    if (!document.querySelector('.drop-overlay')) document.body.append(h('div', { class: 'drop-overlay' }, 'Drop to upload into the project root — or onto a folder in the file tree'));
  });
  window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) document.querySelector('.drop-overlay')?.remove(); });
  window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    dragDepth = 0;
    document.querySelector('.drop-overlay')?.remove();
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    void tree.dropFiles(e.dataTransfer, '');
  });

  // ------------------------------------------------------------ keys
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'Enter')) { e.preventDefault(); void runCompile(); }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'b' && !isNarrowViewport()) {
      e.preventDefault();
      setTreeCollapsed(body, treeToggle, !body.classList.contains('tree-collapsed'));
    }
    // Ctrl+F searches the pane last clicked in: the PDF, or the file being
    // edited (inside the editor, its own search handles the key first). The
    // browser's find sees neither: the PDF is drawn, and the editor only
    // renders the lines in view.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f' && !e.defaultPrevented) {
      if (lastPane === 'viewer' && viewer.pdfLoaded) { e.preventDefault(); viewer.openFind(); }
      else if (current) { e.preventDefault(); current.openSearch(); }
    }
    // Fullscreen PDF: Esc exits (inner popups/menus/dialogs keep their own Esc
    // first via stopPropagation/preventDefault); bare F toggles from the viewer.
    if (e.key === 'Escape' && viewer.isPdfFullscreen && !e.defaultPrevented
      && !document.querySelector('.backdrop, .menu, .comment-popover, .ai-popover')) {
      e.preventDefault();
      viewer.setPdfFullscreen(false);
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'f' && !e.defaultPrevented
      && (viewer.isPdfFullscreen || (lastPane === 'viewer' && viewer.activeTab === 'pdf'))
      && (!(e.target instanceof Element) || !e.target.closest('input, textarea, select, [contenteditable="true"], .cm-editor'))) {
      e.preventDefault();
      viewer.togglePdfFullscreen();
    }
  });
  let lastPane: 'editor' | 'viewer' = 'editor';
  document.addEventListener('pointerdown', (e) => {
    const target = e.target as Node;
    if (viewer.root.contains(target)) lastPane = 'viewer';
    else if (editorPane.contains(target)) lastPane = 'editor';
  }, true);

}

// ------------------------------------------------------------ layout

const narrowQuery = window.matchMedia('(max-width: 900px)');

function isNarrowViewport(): boolean {
  return narrowQuery.matches;
}

interface SavedLayout { tree?: number; viewer?: number; treeCollapsed?: boolean }

function readSavedLayout(): SavedLayout {
  try { return JSON.parse(localStorage.getItem('texwerk-layout') ?? '{}') as SavedLayout; } catch { return {}; }
}

function writeSavedLayout(saved: SavedLayout): void {
  try { localStorage.setItem('texwerk-layout', JSON.stringify(saved)); } catch { /* ignore */ }
}

function restoreLayout(body: HTMLElement): void {
  const saved = readSavedLayout();
  if (saved.tree) body.style.setProperty('--tree-w', `${saved.tree}px`);
  if (saved.viewer) body.style.setProperty('--viewer-w', `${saved.viewer}px`);
  body.classList.toggle('tree-collapsed', Boolean(saved.treeCollapsed));
}

function syncTreeToggleState(body: HTMLElement, toggleBtn: HTMLElement): void {
  const collapsed = body.classList.contains('tree-collapsed');
  toggleBtn.setAttribute('aria-pressed', String(!collapsed));
  toggleBtn.classList.toggle('on', !collapsed);
  toggleBtn.title = collapsed ? 'Show Files sidebar (Ctrl+B)' : 'Hide Files sidebar (Ctrl+B)';
  toggleBtn.setAttribute('aria-label', toggleBtn.title);
  toggleBtn.replaceChildren(icon(collapsed ? 'sidebar-unfold-line' : 'sidebar-fold-line'));
}

function setTreeCollapsed(body: HTMLElement, toggleBtn: HTMLElement, on: boolean): void {
  body.classList.toggle('tree-collapsed', on);
  syncTreeToggleState(body, toggleBtn);
  writeSavedLayout({ ...readSavedLayout(), treeCollapsed: on });
}

function bindSplitter(handle: HTMLElement, body: HTMLElement, side: 'left' | 'right'): void {
  handle.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    handle.classList.add('dragging');
    const rect = body.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      if (side === 'left') {
        const w = Math.max(140, Math.min(500, ev.clientX - rect.left));
        body.style.setProperty('--tree-w', `${w}px`);
      } else {
        const w = Math.max(240, Math.min(rect.width - 400, rect.right - ev.clientX));
        body.style.setProperty('--viewer-w', `${w}px`);
      }
    };
    const up = () => {
      handle.classList.remove('dragging');
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      writeSavedLayout({
        ...readSavedLayout(),
        tree: parseInt(body.style.getPropertyValue('--tree-w')) || undefined,
        viewer: parseInt(body.style.getPropertyValue('--viewer-w')) || undefined,
      });
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
  });
}
