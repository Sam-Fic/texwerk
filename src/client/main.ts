import { api, consumeUrlName, h, storedName, storeName } from './ui.ts';
import { showPicker, type Me } from './picker.ts';
import { renderEditor } from './editor.ts';
import { installPressFeedback } from './press.ts';
import { initPrefs } from './prefs.ts';
import { initI18n } from './i18n.ts';
import { openSettingsDialog } from './settings.ts';

initPrefs();
initI18n();
// Ctrl+, / Cmd+, opens Settings from anywhere (picker or editor).
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key === ',') {
    e.preventDefault();
    openSettingsDialog();
  }
});

/**
 * Keep the app shell sized to the *visible* viewport, not the layout viewport:
 * mobile browser toolbars and the on-screen keyboard change visualViewport
 * without updating 100vh. CSS falls back to 100dvh until this runs.
 */
function syncViewportHeight(): void {
  const vv = window.visualViewport;
  const h = vv ? vv.height : window.innerHeight;
  document.documentElement.style.setProperty('--app-h', `${Math.round(h)}px`);
}
syncViewportHeight();
window.visualViewport?.addEventListener('resize', syncViewportHeight);
window.addEventListener('resize', syncViewportHeight);

// Touch presses are drawn by the app instead of the browser's blue square.
installPressFeedback();

/**
 * One page, two views: without ?project= the project picker, with it the
 * editor. Without tailnet identity (--access), the first visit asks for a
 * name to show on carets and in history.
 */
async function boot(): Promise<void> {
  consumeUrlName();
  const app = document.getElementById('app')!;
  const me = await api<Me>('GET', '/api/me');
  if (!me.access && !storedName()) {
    await askName(app);
  }
  const project = new URLSearchParams(location.search).get('project');
  if (project) await renderEditor(app, project, me);
  else {
    document.title = 'TeXWerk';
    showPicker({ me, dismissable: false });
  }
}

function askName(app: HTMLElement): Promise<void> {
  return new Promise((resolve) => {
    const input = h('input', { placeholder: 'Your name', autofocus: true, spellcheck: 'false' });
    const go = () => {
      const name = input.value.trim();
      if (!name) { input.focus(); return; }
      storeName(name);
      app.replaceChildren();
      resolve();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    app.replaceChildren(h('div', { class: 'name-page' },
      h('div', { class: 'dialog name-dialog' },
        h('h2', {}, 'Who are you?'),
        h('p', { class: 'muted' }, 'Collaborators see this name next to your cursor and in the history.'),
        input,
        h('div', { class: 'actions' }, h('button', { class: 'primary', onclick: go }, 'Continue')))));
    input.focus();
  });
}

boot().catch((err) => {
  document.getElementById('app')!.replaceChildren(h('div', { class: 'picker' }, h('p', { class: 'muted' }, `Could not start: ${(err as Error).message}`)));
});
