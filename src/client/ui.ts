/** Small DOM and chrome helpers shared by the picker and the editor. */
import { fitMiddleAll, unwatchMiddle } from './truncate.ts';

type Attrs = Record<string, string | number | boolean | EventListener | null | undefined>;
type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'class') node.className = String(value);
    else if (key === 'style') node.setAttribute('style', String(value));
    else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, String(value));
  }
  for (const child of children) if (child !== null && child !== undefined && child !== false) node.append(child);
  return node;
}

// ------------------------------------------------------------- identity

const NAME_KEY = 'texwerk-name';
const NAME_COOKIE = 'texwerk-name';
const NAME_MAX_LEN = 60;

/**
 * Read the display name from a host-only cookie.
 * Why a cookie in addition to localStorage: browsers scope localStorage to the
 * full origin (scheme + host + PORT), while NeoSetzer's share server picks a
 * different free port on many restarts. Per RFC 6265 §8.5 cookies ignore the
 * port, so the same phone re-opening the share link on another port on the
 * same host (LAN IP or hostname) still finds its remembered name here.
 */
function readNameCookie(): string {
  try {
    if (typeof document === 'undefined' || typeof document.cookie !== 'string') return '';
    for (const part of document.cookie.split(';')) {
      const eq = part.indexOf('=');
      if (eq < 0) continue;
      if (part.slice(0, eq).trim() !== NAME_COOKIE) continue;
      return decodeURIComponent(part.slice(eq + 1)).trim().slice(0, NAME_MAX_LEN);
    }
  } catch { /* cookie blocked or malformed escape */ }
  return '';
}

export function storedName(): string {
  try {
    const local = localStorage.getItem(NAME_KEY) ?? '';
    if (local.trim()) return local;
  } catch { /* localStorage unavailable (private mode / new origin) */ }
  const fromCookie = readNameCookie();
  if (fromCookie) {
    try { localStorage.setItem(NAME_KEY, fromCookie); } catch { /* private window */ }
  }
  return fromCookie;
}

const DEVICE_KEY = 'texwerk-device-id';
const DEVICE_COOKIE = 'texwerk-device-id';

function isValidDeviceId(value: string): boolean {
  return /^[A-Za-z0-9_-]{8,80}$/.test(value);
}

function readDeviceCookie(): string {
  try {
    if (typeof document === 'undefined' || typeof document.cookie !== 'string') return '';
    for (const part of document.cookie.split(';')) {
      const eq = part.indexOf('=');
      if (eq < 0) continue;
      if (part.slice(0, eq).trim() !== DEVICE_COOKIE) continue;
      const val = part.slice(eq + 1).trim();
      return isValidDeviceId(val) ? val : '';
    }
  } catch { /* cookie blocked */ }
  return '';
}

function writeDeviceCookie(value: string): void {
  try {
    if (typeof document !== 'undefined') {
      document.cookie = `${DEVICE_COOKIE}=${value}; Path=/; Max-Age=31536000; SameSite=Lax`;
    }
  } catch { /* cookie blocked */ }
}

/**
 * Stable random id per browser profile, independent of the chosen display name.
 * Two collaborators with the same name get different device ids; two tabs on the
 * same device share one, and the host-only cookie keeps it stable across ports.
 */
export function deviceId(): string {
  let id = '';
  try {
    const local = (localStorage.getItem(DEVICE_KEY) || '').trim();
    if (isValidDeviceId(local)) id = local;
  } catch { /* localStorage unavailable */ }
  if (!id) id = readDeviceCookie();
  if (!id) {
    try {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') id = crypto.randomUUID();
    } catch { /* fallback below */ }
    if (!id) id = `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
    if (id.length < 8) id = `device-${id}`;
  }
  try { localStorage.setItem(DEVICE_KEY, id); } catch { /* private mode */ }
  writeDeviceCookie(id);
  return id;
}

export function storeName(name: string): void {
  const clean = (name || '').trim().slice(0, NAME_MAX_LEN);
  try {
    if (clean) localStorage.setItem(NAME_KEY, clean);
    else localStorage.removeItem(NAME_KEY);
  } catch { /* private window */ }
  try {
    if (typeof document !== 'undefined') {
      // Host-only cookie (no Domain attribute): shared across all ports on this
      // host. Max-Age one year, SameSite=Lax; value is the plain display name
      // (the server identity still comes from ?name= via withName).
      document.cookie = `${NAME_COOKIE}=${encodeURIComponent(clean)}; Path=/; Max-Age=31536000; SameSite=Lax`;
    }
  } catch { /* cookie blocked */ }
}

/**
 * NeoSetzer's "open in browser" link carries ?name=<display name> so the host
 * does not have to type the name again in its own browser. Adopt it only when
 * this browser profile has no stored name yet (an existing choice wins), then
 * strip it from the address bar so bookmarks/refreshes do not keep re-applying it.
 */
export function consumeUrlName(): void {
  try {
    const u = new URL(location.href);
    const raw = u.searchParams.get('name');
    if (raw === null) return;
    u.searchParams.delete('name');
    const clean = raw.trim().slice(0, 60);
    if (clean && !storedName()) storeName(clean);
    const next = u.pathname + (u.searchParams.size > 0 ? u.search : '') + u.hash;
    history.replaceState(null, '', next);
  } catch { /* non-DOM test environment */ }
}

/**
 * Every request carries the typed name and this browser profile's device id
 * (both ignored when tailnet identity is on; the device id keys host-managed
 * LAN guest roles).
 */
export function withName(url: string): string {
  const u = new URL(url, location.href);
  const name = storedName();
  if (name) u.searchParams.set('name', name);
  u.searchParams.set('device', deviceId());
  return u.pathname + u.search;
}

/** A refused request, with the server's whole answer for callers that need more than the message. */
export class ApiError extends Error {
  readonly status: number;
  readonly data: Record<string, unknown>;
  constructor(status: number, message: string, data: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function api<T = unknown>(method: string, url: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, headers: {} };
  if (body instanceof Blob || body instanceof ArrayBuffer || body instanceof Uint8Array) init.body = body as BodyInit;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)['content-type'] = 'application/json';
  }
  const response = await fetch(withName(url), init);
  const text = await response.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { error: text }; }
  if (!response.ok) throw new ApiError(response.status, (data as { error?: string })?.error ?? `${response.status} ${response.statusText}`, (data ?? {}) as Record<string, unknown>);
  return data as T;
}

/** PUT with upload progress, for drag-and-drop uploads. */
export function upload(url: string, file: Blob, onProgress: (fraction: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', withName(url));
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else {
        let message = `${xhr.status}`;
        try { message = JSON.parse(xhr.responseText).error ?? message; } catch { /* keep */ }
        reject(new Error(message));
      }
    };
    xhr.onerror = () => reject(new Error('network error'));
    xhr.send(file);
  });
}

// ------------------------------------------------------------- feedback

let toastTimer: number | undefined;

export function toast(message: string, kind: 'ok' | 'bad' | '' = '', ms = 3500): void {
  document.querySelector('.toast')?.remove();
  const node = h('div', { class: `toast ${kind}` }, message);
  document.body.append(node);
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => node.remove(), ms);
}

/**
 * Run `work` with delayed activity feedback: nothing for fast operations,
 * the status text after 500 ms for slow ones.
 */
export async function withBusy<T>(setStatus: (text: string | null) => void, text: string, work: () => Promise<T>): Promise<T> {
  const timer = window.setTimeout(() => setStatus(text), 500);
  try {
    return await work();
  } finally {
    window.clearTimeout(timer);
    setStatus(null);
  }
}

// ------------------------------------------------------------- dialogs

export function dialog(
  content: (close: () => void) => Node[],
  opts: { wide?: boolean; className?: string; ariaLabel?: string; onClose?: () => void } = {},
): () => void {
  const backdrop = h('div', { class: 'backdrop' });
  const box = h('div', { class: `dialog${opts.wide ? ' wide' : ''}${opts.className ? ` ${opts.className}` : ''}`, role: 'dialog' });
  if (opts.ariaLabel) box.setAttribute('aria-label', opts.ariaLabel);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    backdrop.remove();
    document.removeEventListener('keydown', onKey, true);
    opts.onClose?.();
  };
  const onKey = (e: KeyboardEvent) => {
    // A dialog opened over another (a confirmation) takes Escape first, and alone.
    const open = document.querySelectorAll('.backdrop');
    if (e.key !== 'Escape' || open[open.length - 1] !== backdrop) return;
    e.stopPropagation();
    close();
  };
  box.append(...content(close));
  backdrop.append(box);
  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
  document.addEventListener('keydown', onKey, true);
  document.body.append(backdrop);
  (box.querySelector('input, textarea, button.primary') as HTMLElement | null)?.focus();
  return close;
}

export function prompt(title: string, label: string, initial = '', okText = 'OK'): Promise<string | null> {
  return new Promise((resolve) => {
    let result: string | null = null;
    dialog((close) => {
      const input = h('input', { value: initial, spellcheck: 'false' });
      const finish = () => { result = input.value.trim() || null; close(); };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') finish(); });
      setTimeout(() => {
        input.focus();
        // Select the name without its extension, the part people usually change.
        const dot = initial.lastIndexOf('.');
        input.setSelectionRange(0, dot > 0 ? dot : initial.length);
      });
      return [
        h('h2', {}, title),
        h('p', { class: 'muted' }, label),
        input,
        h('div', { class: 'actions' },
          h('button', { onclick: close }, 'Cancel'),
          h('button', { class: 'primary', onclick: finish }, okText)),
      ];
    }, { onClose: () => resolve(result) });
  });
}

export function confirmDialog(title: string, message: string, okText: string, danger = false): Promise<boolean> {
  return new Promise((resolve) => {
    let result = false;
    dialog((close) => [
      h('h2', {}, title),
      h('p', {}, message),
      h('div', { class: 'actions' },
        h('button', { onclick: close }, 'Cancel'),
        h('button', { class: danger ? 'danger' : 'primary', onclick: () => { result = true; close(); } }, okText)),
    ], { onClose: () => resolve(result) });
  });
}

type ActiveMenu = { anchor: HTMLElement; node: HTMLElement; close: (restoreFocus?: boolean) => void };
let activeMenu: ActiveMenu | null = null;

/** Close the currently open dropdown, if any, and restore its trigger state. */
export function closeMenu(restoreFocus = false): void {
  activeMenu?.close(restoreFocus);
}

/** Open a dropdown menu anchored under `anchor`. Closes on outside click or Escape. */
export function menu(anchor: HTMLElement, items: Node[]): () => void {
  closeMenu();
  const node = h('div', { class: 'menu' }, ...items);
  document.body.append(node);
  // A long file name in the menu is cut in the middle, so its end stays readable.
  fitMiddleAll(node, '.menu-person-file, .menu-head.figure-name');
  const rect = anchor.getBoundingClientRect();
  const width = node.offsetWidth;
  const height = node.offsetHeight;
  const vw = window.visualViewport?.width ?? window.innerWidth;
  const vh = window.visualViewport?.height ?? window.innerHeight;
  const vvLeft = window.visualViewport?.offsetLeft ?? 0;
  const vvTop = window.visualViewport?.offsetTop ?? 0;
  let top = rect.bottom + 2;
  // Flip above the anchor when there is no room below, so menus never open off-screen.
  if (top + height > vvTop + vh - 8 && rect.top - height - 2 >= vvTop + 8) top = rect.top - height - 2;
  else top = Math.max(vvTop + 8, Math.min(top, vvTop + vh - height - 8));
  node.style.top = `${Math.round(top)}px`;
  node.style.left = `${Math.round(Math.max(vvLeft + 8, Math.min(rect.left, vvLeft + vw - width - 8)))}px`;
  node.setAttribute('role', 'menu');
  for (const b of node.querySelectorAll<HTMLElement>(':scope > button, :scope > label.item')) b.setAttribute('role', b.tagName === 'LABEL' ? 'menuitemcheckbox' : 'menuitem');
  const isTrigger = anchor.tagName === 'BUTTON';
  const prevFocus = document.activeElement as HTMLElement | null;
  const close = (restoreFocus = false) => {
    if (activeMenu?.node !== node) return;
    activeMenu = null;
    unwatchMiddle(node);
    node.remove();
    document.removeEventListener('mousedown', outside, true);
    document.removeEventListener('keydown', onKey, true);
    if (isTrigger) anchor.setAttribute('aria-expanded', 'false');
    if (restoreFocus) (isTrigger ? anchor : prevFocus)?.focus?.();
  };
  // Include the anchor's children (icons, labels): a click on the arrow still
  // belongs to the trigger, whose click handler toggles the menu.
  const outside = (e: MouseEvent) => { if (!node.contains(e.target as Node) && !anchor.contains(e.target as Node)) close(); };
  const onKey = (e: KeyboardEvent) => {
    if (!node.isConnected) return;
    if (e.key === 'Escape') { e.stopPropagation(); close(true); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const items = [...node.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled)')];
    if (!items.length) return;
    e.preventDefault();
    e.stopPropagation();
    const idx = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1
      : e.key === 'ArrowDown' ? (idx + 1) % items.length
        : (idx - 1 + items.length) % items.length;
    items[next].focus();
  };
  activeMenu = { anchor, node, close };
  if (isTrigger) anchor.setAttribute('aria-expanded', 'true');
  document.addEventListener('mousedown', outside, true);
  document.addEventListener('keydown', onKey, true);
  node.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('button')) close(true); });
  return close;
}

/** Toggle a dropdown from its trigger button: a second click closes it. */
export function toggleMenu(anchor: HTMLElement, items: Node[]): void {
  if (activeMenu?.anchor === anchor) closeMenu();
  else menu(anchor, items);
}

export function menuAt(x: number, y: number, items: Node[]): void {
  const anchor = h('div', { style: `position:fixed;left:${x}px;top:${y}px;width:0;height:0` });
  document.body.append(anchor);
  menu(anchor, items);
  setTimeout(() => anchor.remove());
}

export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const scratch = h('textarea', { style: 'position:fixed;opacity:0' });
  scratch.value = text;
  document.body.append(scratch);
  scratch.select();
  document.execCommand('copy');
  scratch.remove();
}

export function timeAgo(ts: number): string {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)} d ago`;
  return new Date(ts).toLocaleDateString();
}

export function formatTime(ts: number): string {
  const d = new Date(ts);
  const today = new Date();
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return `today ${time}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' })} ${time}`;
}

export function initials(name: string): string {
  const parts = name.replace(/ · agent$/, '').split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase();
}
