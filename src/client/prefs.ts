/**
 * Browser-local user preferences (appearance, editor behaviour, language).
 * Stored in localStorage AND a host-only cookie so preferences survive when a
 * share server restarts on a different port (same reason as `texwerk-name`).
 * Changes apply immediately and are broadcast via `onPrefsChange`.
 */

export type Lang = 'en' | 'zh';

export interface UserPrefs {
  theme: 'dark' | 'light';
  wordWrap: boolean;
  lang: Lang;
}

const PREFS_KEY = 'texwerk-prefs';
const PREFS_COOKIE = 'texwerk-prefs';

function defaultLang(): Lang {
  try {
    if (typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('zh')) return 'zh';
  } catch { /* non-browser */ }
  return 'en';
}

export function defaultPrefs(): UserPrefs {
  return { theme: 'dark', wordWrap: false, lang: defaultLang() };
}

/** Kept for compatibility with callers importing DEFAULT_PREFS; static defaults. */
export const DEFAULT_PREFS: UserPrefs = { theme: 'dark', wordWrap: false, lang: 'en' };

type Listener = (prefs: UserPrefs) => void;
const listeners = new Set<Listener>();
let current: UserPrefs | null = null;

function sanitize(raw: unknown): Partial<UserPrefs> {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const out: Partial<UserPrefs> = {};
  if (obj.theme === 'dark' || obj.theme === 'light') out.theme = obj.theme;
  if (typeof obj.wordWrap === 'boolean') out.wordWrap = obj.wordWrap;
  if (obj.lang === 'zh' || obj.lang === 'en') out.lang = obj.lang;
  return out;
}

function readCookiePrefs(): Partial<UserPrefs> {
  try {
    if (typeof document === 'undefined') return {};
    for (const part of document.cookie.split(';')) {
      const eq = part.indexOf('=');
      if (eq < 0) continue;
      if (part.slice(0, eq).trim() !== PREFS_COOKIE) continue;
      return sanitize(JSON.parse(decodeURIComponent(part.slice(eq + 1))));
    }
  } catch { /* malformed cookie or unavailable */ }
  return {};
}

function writeCookiePrefs(prefs: UserPrefs): void {
  try {
    if (typeof document !== 'undefined') {
      const val = encodeURIComponent(JSON.stringify(prefs));
      document.cookie = `${PREFS_COOKIE}=${val}; Path=/; Max-Age=31536000; SameSite=Lax`;
    }
  } catch { /* cookie blocked */ }
}

function applyDom(prefs: UserPrefs): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = prefs.theme;
  root.style.colorScheme = prefs.theme;
  root.lang = prefs.lang === 'zh' ? 'zh-CN' : 'en';
  root.dataset.lang = prefs.lang;
  root.classList.toggle('word-wrap-on', prefs.wordWrap);
}

export function getPrefs(): UserPrefs {
  if (current) return current;
  let stored: Partial<UserPrefs> = {};
  try { stored = sanitize(JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null')); } catch { /* private mode */ }
  const cookie = readCookiePrefs();
  current = { ...defaultPrefs(), ...cookie, ...stored };
  applyDom(current);
  return current;
}

export function initPrefs(): void {
  getPrefs();
  applyDom(getPrefs());
  // Follow changes made in another tab of the same origin.
  window.addEventListener('storage', (e) => {
    if (e.key !== PREFS_KEY) return;
    try {
      const next: UserPrefs = { ...defaultPrefs(), ...readCookiePrefs(), ...sanitize(JSON.parse(e.newValue ?? 'null')) };
      current = next;
      applyDom(next);
      for (const fn of listeners) fn(next);
    } catch { /* ignore malformed */ }
  });
}

export function setPrefs(patch: Partial<UserPrefs>): UserPrefs {
  const next: UserPrefs = { ...getPrefs(), ...sanitize(patch) };
  current = next;
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  writeCookiePrefs(next);
  applyDom(next);
  for (const fn of listeners) fn(next);
  return next;
}

export function onPrefsChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
