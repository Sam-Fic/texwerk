import { dialog, h } from './ui.ts';
import { icon } from './icons.ts';
import { defaultPrefs, getPrefs, onPrefsChange, setPrefs, type Lang, type UserPrefs } from './prefs.ts';
import { t } from './i18n.ts';

let closeActive: (() => void) | null = null;

/**
 * Global preferences dialog: colour theme (Dark / Light), language (中文 / English)
 * and editor word wrap. Every control applies immediately and persists; closing
 * never reverts.
 */
export function openSettingsDialog(): void {
  if (closeActive) { closeActive(); closeActive = null; }
  let unsubscribe: (() => void) | null = null;
  closeActive = dialog((close) => {
    const themeGroup = h('div', { class: 'seg-control settings-theme-group', role: 'radiogroup', 'aria-label': 'Colour theme' });
    const langGroup = h('div', { class: 'seg-control settings-lang-group', role: 'radiogroup', 'aria-label': 'Language' });
    const wrapInput = h('input', {
      type: 'checkbox', class: 'settings-wordwrap-input', id: 'settings-wordwrap',
      onchange: (e: Event) => setPrefs({ wordWrap: (e.target as HTMLInputElement).checked }),
    }) as HTMLInputElement;
    const wrapTitle = h('span', { class: 'switch-title' });
    const wrapDesc = h('span', { class: 'switch-desc' });
    const wrapSwitch = h('label', { class: 'switch-row settings-wordwrap-row', for: 'settings-wordwrap' },
      wrapInput,
      h('span', { class: 'switch-track', 'aria-hidden': 'true' }),
      h('span', { class: 'switch-copy' }, wrapTitle, wrapDesc));

    const headTitle = h('h2', {}, t('Settings'));
    const appearanceH3 = h('h3', {}, t('Appearance'));
    const appearanceHint = h('span', { class: 'settings-hint' }, t('Theme'));
    const langH3 = h('h3', {}, t('Language'));
    const langHint = h('span', { class: 'settings-hint' }, getPrefs().lang === 'zh' ? '界面显示语言' : 'Interface language');
    const editorH3 = h('h3', {}, t('Editor'));
    const editorHint = h('span', { class: 'settings-hint' }, getPrefs().lang === 'zh' ? '代码与差异视图' : 'Code and diffs');
    const noteP = h('p', { class: 'muted settings-note' });
    const resetBtn = h('button', {
      class: 'settings-reset',
      onclick: () => setPrefs({ ...defaultPrefs(), lang: getPrefs().lang }),
    });
    const doneBtn = h('button', { class: 'primary settings-done', onclick: () => close() });
    const closeBtn = h('button', {
      class: 'ghost icon-only settings-close', title: t('Close settings (Esc)'), 'aria-label': t('Close settings'), onclick: () => close(),
    }, icon('close-line', 14));

    const sync = (prefs: UserPrefs) => {
      const zh = prefs.lang === 'zh';
      headTitle.textContent = zh ? '设置' : 'Settings';
      appearanceH3.textContent = zh ? '外观' : 'Appearance';
      appearanceHint.textContent = zh ? '主题配色' : 'Theme';
      langH3.textContent = zh ? '语言' : 'Language';
      langHint.textContent = zh ? '界面显示语言' : 'Interface language';
      editorH3.textContent = zh ? '编辑器' : 'Editor';
      editorHint.textContent = zh ? '代码与差异视图' : 'Code and diffs';
      wrapTitle.textContent = zh ? '自动换行 (Word wrap)' : 'Word wrap';
      wrapDesc.textContent = zh
        ? '开启后长行按编辑器宽度折行；关闭时保持原生横向滚动（默认关闭）'
        : 'Wrap long lines to the editor width. Off keeps native horizontal scrolling (default).';
      noteP.textContent = zh
        ? '所有更改即时生效并自动保存在本机浏览器，对代码编辑器与历史 diff 同时生效。'
        : 'Changes apply immediately and are saved in this browser for both the code editor and history diffs.';
      resetBtn.textContent = zh ? '恢复默认' : 'Reset defaults';
      doneBtn.textContent = zh ? '完成' : 'Done';
      closeBtn.title = zh ? '关闭设置 (Esc)' : 'Close settings (Esc)';
      closeBtn.setAttribute('aria-label', zh ? '关闭设置' : 'Close settings');

      themeGroup.replaceChildren(
        ...(['dark', 'light'] as const).map((t) => h('button', {
          type: 'button',
          class: `seg-btn${prefs.theme === t ? ' active' : ''}`,
          role: 'radio',
          'aria-checked': String(prefs.theme === t),
          onclick: () => setPrefs({ theme: t }),
        }, t === 'dark' ? (zh ? '深色' : 'Dark') : (zh ? '浅色' : 'Light'))));

      langGroup.replaceChildren(
        ...(([
          ['zh', '中文'],
          ['en', 'English'],
        ]) as Array<[Lang, string]>).map(([l, label]) => h('button', {
          type: 'button',
          class: `seg-btn settings-lang-${l}${prefs.lang === l ? ' active' : ''}`,
          role: 'radio',
          'aria-checked': String(prefs.lang === l),
          lang: l === 'zh' ? 'zh-CN' : 'en',
          onclick: () => setPrefs({ lang: l }),
        }, label)));

      wrapInput.checked = prefs.wordWrap;
    };
    sync(getPrefs());
    unsubscribe = onPrefsChange(sync);

    return [
      h('div', { class: 'settings-head' }, headTitle, closeBtn),
      h('div', { class: 'settings-body' },
        h('section', { class: 'settings-section' },
          h('div', { class: 'settings-label-row' }, appearanceH3, appearanceHint),
          themeGroup),
        h('section', { class: 'settings-section settings-lang-section' },
          h('div', { class: 'settings-label-row' }, langH3, langHint),
          langGroup),
        h('section', { class: 'settings-section' },
          h('div', { class: 'settings-label-row' }, editorH3, editorHint),
          wrapSwitch,
          noteP)),
      h('div', { class: 'actions settings-actions' }, resetBtn, doneBtn),
    ];
  }, {
    className: 'settings-dialog',
    ariaLabel: getPrefs().lang === 'zh' ? '设置' : 'Settings',
    onClose: () => {
      unsubscribe?.();
      unsubscribe = null;
      closeActive = null;
    },
  });
}
