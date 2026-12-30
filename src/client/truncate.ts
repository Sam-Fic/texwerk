
/**
 * Middle truncation for names.
 *
 * A name that does not fit is cut in the middle, not at the end, so that both
 * ends stay readable: "附录_公式推导…参数表.tex" instead of
 * "附录_公式推导与参数…". The whole name stays in the element's title.
 *
 * One line is measured with a canvas (fast, no layout). Several lines are
 * measured in the DOM, because where the text wraps depends on the layout.
 *
 * This is the rule for names everywhere in the app: file names, paths, project
 * names and tab titles all cut in the middle, so the extension and the tail
 * of a name are never the first thing to go.
 */

/** The full text of an element, kept so a resize can restore it. */
const FULL = 'midFull';

let ctx: CanvasRenderingContext2D | null = null;

/** A canvas context with the element's font, to measure text without layout. */
function measureContext(cs: CSSStyleDeclaration): CanvasRenderingContext2D | null {
  if (!ctx) ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return null;
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  return ctx;
}

/** Set the text of an element that holds nothing but text. */
function setText(el: HTMLElement, text: string): void {
  if (el.children.length) return;
  if (el.textContent !== text) el.textContent = text;
}

/** The longest end of the text that fits in `budget` pixels. */
function longestTail(ctx: CanvasRenderingContext2D, full: string, budget: number): string {
  let lo = 1;
  let hi = full.length - 1;
  let best = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ctx.measureText(full.slice(full.length - mid)).width <= budget) { best = mid; lo = mid + 1; }
    else hi = mid - 1;
  }
  return best ? full.slice(full.length - best) : '';
}

/** The longest start of the text that fits next to the ellipsis and the tail. */
function longestHead(ctx: CanvasRenderingContext2D, full: string, tail: string, avail: number): string {
  let lo = 1;
  let hi = full.length - tail.length;
  let best = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ctx.measureText(`${full.slice(0, mid)}…${tail}`).width <= avail) { best = mid; lo = mid + 1; }
    else hi = mid - 1;
  }
  return best ? full.slice(0, best) : '';
}

/** Fit one line: cut the middle when the text is too wide. */
function fitOneLine(el: HTMLElement, full: string, avail: number, cs: CSSStyleDeclaration): void {
  const measure = measureContext(cs);
  if (!measure) return;
  // Leave a small safety margin so CSS ellipsis never cuts the tail a second time.
  const budget = Math.max(8, avail - 6);
  if (measure.measureText(full).width <= budget) { setText(el, full); return; }
  const tail = longestTail(measure, full, budget * 0.34);
  if (!tail) return;
  const head = longestHead(measure, full, tail, budget);
  if (!head) return;
  setText(el, `${head}…${tail}`);
}

/** Fit several lines: cut the middle when the text needs more than `lines` lines. */
function fitLines(el: HTMLElement, full: string, lines: number, cs: CSSStyleDeclaration): void {
  const lineH = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.25;
  const maxH = lineH * lines;
  const prevMaxH = el.style.maxHeight;
  el.style.maxHeight = `${maxH}px`;
  setText(el, full);
  if (el.scrollHeight <= maxH + 1) { el.style.maxHeight = prevMaxH; return; }
  const measure = measureContext(cs);
  const availW = el.clientWidth * lines * 0.92;
  // Binary search on the retained character count so head + tail wrap within `lines`.
  let lo = 2;
  let hi = full.length - 1;
  let bestText = `${full.slice(0, 1)}…${full.slice(-1)}`;
  if (measure) {
    // Fast canvas pre-estimate, then verify in the DOM below.
    let budget = availW;
    let headLen = Math.floor((budget * 0.62) / Math.max(1, measure.measureText('m').width));
    headLen = Math.min(headLen, full.length - 1);
    bestText = `${full.slice(0, Math.max(1, headLen))}…${full.slice(-Math.max(1, Math.min(full.length - 1 - headLen, 40)))}`;
  }
  while (lo <= hi) {
    const keep = (lo + hi) >> 1;
    const head = Math.max(1, Math.floor(keep * 0.62));
    const candidate = `${full.slice(0, head)}…${full.slice(full.length - Math.max(1, keep - head))}`;
    setText(el, candidate);
    if (el.scrollHeight <= maxH + 1) { bestText = candidate; lo = keep + 1; }
    else hi = keep - 1;
  }
  setText(el, bestText);
  el.style.maxHeight = prevMaxH;
}

/**
 * Cut the text of an element in the middle when it does not fit. The full text
 * is kept in the title, so nothing is lost.
 */
export function fitMiddle(el: HTMLElement, lines = 1): void {
  const full = el.dataset[FULL] ?? el.textContent ?? '';
  if (!full) return;
  el.dataset[FULL] = full;
  if (!el.title) el.title = full;
  if (el.getClientRects().length === 0) return;
  setText(el, full);
  const cs = getComputedStyle(el);
  // Flex items that never shrink (e.g. horizontal breadcrumb trails) only cut
  // when they exceed an explicit CSS box width, never for a mere safety margin.
  if (cs.flexShrink === '0' && el.scrollWidth <= el.clientWidth + 1) return;
  const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
  // For a flex item with `flex: 0 1 auto` (e.g. breadcrumb buttons), clientWidth
  // after truncation is smaller than what the parent can actually give it.
  // Measure the space the flex container can offer this item (its share of
  // leftover room after inflexible siblings), so the width never ratchets down.
  let avail = el.clientWidth - pad;
  const parent = el.parentElement;
  if (parent && cs.flexGrow === '0' && cs.flexShrink !== '0') {
    const pcs = getComputedStyle(parent);
    if (pcs.display.includes('flex') && pcs.flexWrap !== 'nowrap') { /* wrapping groups size to content */ }
    else if (pcs.display.includes('flex')) {
      const pPad = (parseFloat(pcs.paddingLeft) || 0) + (parseFloat(pcs.paddingRight) || 0);
      const gap = parseFloat(pcs.columnGap || pcs.gap || '0') || 0;
      let used = pPad + gap * Math.max(0, parent.children.length - 1);
      for (const sib of parent.children) {
        if (sib === el) continue;
        const scs = getComputedStyle(sib);
        if (scs.display === 'none') continue;
        const isFixed = scs.flexShrink === '0' || scs.position === 'absolute';
        if (isFixed) used += sib.getBoundingClientRect().width;
        else if (parseFloat(scs.flexGrow || '0') > 0) used += Math.max(sib.getBoundingClientRect().width, 80);
        else used += sib.getBoundingClientRect().width;
      }
      // Never exceed the element's own unconstrained width.
      avail = Math.min(avail, Math.max(40, parent.clientWidth - used));
    }
  }
  if (avail <= 1) return;
  // In a max-content row (phone file tree) the row expands to fit the name, so
  // per spec the name never truncates on phones — never cut it to fit itself.
  if (el.parentElement && getComputedStyle(el.parentElement).width === 'fit-content') return;
  if (lines <= 1) fitOneLine(el, full, avail, cs);
  else fitLines(el, full, lines, cs);
}

const watchers = new Map<HTMLElement, { selector: string; lines: number }>();
let observer: ResizeObserver | null = null;

/**
 * Fit every match inside a container, and fit them again whenever the
 * container is resized (a window that turns, a panel that opens).
 */
export function fitMiddleAll(container: HTMLElement, selector: string, lines = 1): void {
  watchers.set(container, { selector, lines });
  if (!observer && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const watch = watchers.get(entry.target as HTMLElement);
        if (!watch) continue;
        for (const el of entry.target.querySelectorAll<HTMLElement>(watch.selector)) fitMiddle(el, watch.lines);
      }
    });
  }
  observer?.observe(container);
  // Editor pane head may keep the same size while its children change; also
  // re-fit on window resize so breakpoint switches always settle cleanly.
  const onWinResize = () => {
    if (!container.isConnected) { window.removeEventListener('resize', onWinResize); return; }
    for (const el of container.querySelectorAll<HTMLElement>(selector)) fitMiddle(el, lines);
  };
  window.addEventListener('resize', onWinResize);
  for (const el of container.querySelectorAll<HTMLElement>(selector)) fitMiddle(el, lines);
}

/** Stop watching a container that is going away. */
export function unwatchMiddle(container: HTMLElement): void {
  watchers.delete(container);
  observer?.unobserve(container);
}
