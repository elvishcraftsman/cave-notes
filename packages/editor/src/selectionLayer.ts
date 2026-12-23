import type { Extension } from '@codemirror/state';
import { BlockType, EditorView, RectangleMarker, type ViewUpdate, layer } from '@codemirror/view';
import { refreshPreview } from './livePreview';

/**
 * The selection, drawn with each line's own left edge.
 *
 * CodeMirror's selection layer takes the left edge of the text from the first line drawn on screen (its padding) and uses it for
 * every row of the selection that starts at the edge. Lines here have indents of their own (list items, quotes, code in an
 * item), so with an indented line at the top of the screen the highlight of a plain paragraph started that far in from its
 * words. This layer draws what CodeMirror would, but each piece that starts at that borrowed edge is split at the lines it
 * covers and starts where each line's text does. It is also drawn again when the editor gains or loses focus, which shows or
 * hides markup (`**` …) and so moves the words. CodeMirror's own selection layer is hidden.
 */

/** Where the scroller's content starts, as CodeMirror measures markers from it. */
function base(view: EditorView): { left: number; top: number } {
  const rect = view.scrollDOM.getBoundingClientRect();
  return { left: rect.left - view.scrollDOM.scrollLeft * view.scaleX, top: rect.top - view.scrollDOM.scrollTop * view.scaleY };
}

const px = (v: string): number => parseFloat(v) || 0;

/** The left edge CodeMirror assumes for every line: the first line on screen's. */
function borrowedLeft(view: EditorView): number {
  const content = view.contentDOM.getBoundingClientRect();
  const line = view.contentDOM.querySelector('.cm-line');
  const st = line ? window.getComputedStyle(line) : null;
  return content.left + (st ? parseInt(st.paddingLeft) + Math.min(0, parseInt(st.textIndent)) : 0);
}

/** Where the text of the line at `pos` starts, on screen (null: it cannot be told). */
function ownLeft(view: EditorView, pos: number): number | null {
  let node: Node | null;
  try {
    node = view.domAtPos(pos).node;
  } catch {
    return null;
  }
  const el = (node.nodeType === 1 ? (node as Element) : node.parentElement)?.closest('.cm-line');
  if (!el) return null;
  const st = window.getComputedStyle(el);
  return el.getBoundingClientRect().left + px(st.borderLeftWidth) + px(st.paddingLeft) + Math.min(0, px(st.textIndent));
}

/** The selection's rectangles, the pieces at the borrowed edge put at each line's own. */
export function selectionMarkers(view: EditorView): RectangleMarker[] {
  const out: RectangleMarker[] = [];
  const b = base(view);
  const wrong = borrowedLeft(view) - b.left;
  for (const r of view.state.selection.ranges) {
    if (r.empty) continue;
    for (const m of RectangleMarker.forRange(view, 'cm-selectionBackground', r)) {
      if (Math.abs(m.left - wrong) > 0.5) {
        out.push(m);
        continue;
      }
      const right = m.width === null ? null : m.left + m.width;
      const end = m.top + m.height;
      // one piece for each line it covers (a block of several lines: each may have its own indent)
      for (let y = m.top, guard = 0; y < end - 0.5 && guard < 2000; guard++) {
        const blk = view.lineBlockAtHeight(y + b.top - view.documentTop + 0.5);
        // each piece starts where the last ended, so that none of the highlight is lost between lines
        const bottom = Math.min(end, blk.bottom + view.documentTop - b.top);
        if (bottom <= y) break;
        const own = blk.type === BlockType.Text ? ownLeft(view, blk.from) : null;
        const left = own === null ? m.left : own - b.left;
        out.push(new RectangleMarker('cm-selectionBackground', left, y, right === null ? null : Math.max(0, right - left), bottom - y));
        y = bottom;
      }
    }
  }
  return out;
}

export function fixedSelection(): Extension {
  return [
    layer({
      above: false,
      class: 'cm-selectionLayer',
      mount: (dom) => dom.classList.add('cm-ownSelection'),
      markers: selectionMarkers,
      update: (u: ViewUpdate) =>
        u.docChanged || u.selectionSet || u.viewportChanged || u.focusChanged || u.transactions.some((t) => t.effects.some((e) => e.is(refreshPreview))),
    }),
    // CodeMirror's own layer, which this one stands in for
    EditorView.theme({ '.cm-selectionLayer:not(.cm-ownSelection)': { display: 'none' } }),
  ];
}
