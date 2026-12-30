/**
 * Self-drawn press feedback for touch and pen.
 *
 * Why this exists: mobile browsers paint their own translucent blue square
 * over whatever the finger touches (`-webkit-tap-highlight-color`) and leave
 * the element focused afterwards. That square is off-brand for this chrome,
 * so style.css switches it off and this module draws the press state
 * instead: a short `.is-pressed` flash in the accent palette, matching the
 * selected/active states of the surrounding UI.
 *
 * The class is added on pointer down and removed shortly after pointer up,
 * so a quick tap is still perceivable. Mouse input keeps the plain CSS
 * `:hover` / `:active` behaviour.
 */

/**
 * Everything that can be pressed. Native controls come first, then the rows
 * and cards of this app that behave like buttons but are plain elements.
 * The list is explicit on purpose: a generic "has a click handler" test
 * cannot be done from the DOM, and a cursor-based heuristic misfires on
 * containers (the file list carries tabindex="0", so a tap inside a row
 * would resolve to the list instead of the row).
 */
const PRESSABLE = [
  'button',
  'a[href]',
  'summary',
  'input',
  'select',
  'textarea',
  '[role="button"]',
  '.toolbar .title.editable',
  '.presence .person',
  '.tree-row',
  '.history-item',
  '.history-label',
  '.issue',
  '.thread-card',
  '.thread-where',
  '.comments-toggle',
  '.thread-check',
  '.thread-select',
  '.chat-choice',
  '.picker-row',
  '.cm-comment-marker',
  '.cm-ai-marker',
  '.pdf-pin',
  '.menu label.item',
  '.actions .dont-ask',
].join(', ');

/** How long the press state lingers after the finger lifts, in ms. */
const LINGER = 140;

let pressed: HTMLElement | null = null;
let releaseTimer = 0;

function release(): void {
  if (!pressed) return;
  const el = pressed;
  pressed = null;
  window.clearTimeout(releaseTimer);
  releaseTimer = window.setTimeout(() => el.classList.remove('is-pressed'), LINGER);
}

/** Install the touch press feedback. Call once, on app start. */
export function installPressFeedback(): void {
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
    const hit = e.target instanceof Element ? e.target.closest(PRESSABLE) : null;
    const el = hit instanceof HTMLElement ? hit : null;
    if (!el) return;
    window.clearTimeout(releaseTimer);
    pressed?.classList.remove('is-pressed');
    pressed = el;
    el.classList.add('is-pressed');
  }, { passive: true, capture: true });

  // pointercancel fires when a drag or scroll takes over the gesture, so the
  // press state never sticks to a row the user only meant to scroll past.
  document.addEventListener('pointerup', release, { passive: true, capture: true });
  document.addEventListener('pointercancel', release, { passive: true, capture: true });
  window.addEventListener('blur', release);
}
