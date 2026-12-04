import { frameObserver } from './frameObserver';

/**
 * The last measured height of block widgets (the attribute card, tables, view blocks), so a widget drawn again after its text
 * changes can tell CodeMirror its real height in advance.
 *
 * Why it matters: a changed widget is a new widget, and until it is measured CodeMirror estimates its height from the text. When
 * the estimate is off (the attribute card is ~9px shorter than its text would be), anything that records the scroll position
 * in that moment records it against the wrong heights, and CodeMirror then "corrects" the scroll by the difference once the
 * widget is measured: the page jumps. Typing into a field and pressing Tab (which saves into the attributes) did exactly that.
 *
 * The key says which widget it is in a way that survives an edit of its contents (the frontmatter of the page; a table by its
 * header and size). A wrong key only costs an estimate, never a wrong layout: CodeMirror measures the real widget anyway.
 */
const heights = new Map<string, number>();
const MAX = 500;

/** The height last measured for `key`, or `fallback` when none was. */
export function knownHeight(key: string, fallback: number): number {
  return heights.get(key) ?? fallback;
}

/** Keep `key`'s height up to date while `el` is on the page. */
export function rememberHeight(el: HTMLElement, key: string): void {
  if (typeof ResizeObserver === 'undefined') return;
  const measure = (): void => {
    if (!el.isConnected) return ro.disconnect();
    const s = getComputedStyle(el);
    const h = el.getBoundingClientRect().height + (Number.parseFloat(s.marginTop) || 0) + (Number.parseFloat(s.marginBottom) || 0);
    if (h <= 0) return; // not drawn (a hidden window): keep what was known
    heights.delete(key);
    heights.set(key, h);
    if (heights.size > MAX) heights.delete(heights.keys().next().value!);
  };
  const ro = frameObserver(measure);
  ro.observe(el);
}
