import { EditorState } from '@codemirror/state';
import { EditorView, RectangleMarker } from '@codemirror/view';
import { afterEach, expect, it, vi } from 'vitest';
import { fixedSelection, selectionMarkers } from '../src/selectionLayer';

afterEach(() => vi.restoreAllMocks());

it('starts each row of the selection at its own line’s text, not at the indent of the first line on screen', () => {
  const view = new EditorView({
    parent: document.body.appendChild(document.createElement('div')),
    state: EditorState.create({ doc: '    indented first line\nTraditions are just teachings\nhanded down.', extensions: [fixedSelection()] }),
  });
  const lines = [...view.contentDOM.querySelectorAll('.cm-line')] as HTMLElement[];
  // the first line on screen is indented 100px; the others are not
  const real = window.getComputedStyle;
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => {
    const st = real(el);
    return new Proxy(st, { get: (t, k) => (k === 'paddingLeft' ? (el === lines[0] ? '100px' : '0px') : k === 'textIndent' ? '0px' : k === 'borderLeftWidth' ? '0px' : (t as never)[k]) });
  });
  const h = view.defaultLineHeight;
  // CodeMirror's pieces: the start of line 2 to the edge, then a block from the borrowed edge (100) over line 3
  vi.spyOn(RectangleMarker, 'forRange').mockReturnValue([new RectangleMarker('cm-selectionBackground', 40, h, null, h), new RectangleMarker('cm-selectionBackground', 100, 2 * h, 60, h)]);
  view.dispatch({ selection: { anchor: 30, head: 40 } });
  const out = selectionMarkers(view);
  // not at the borrowed edge: as CodeMirror drew it
  expect([out[0]!.left, out[0]!.top, out[0]!.width, out[0]!.height]).toEqual([40, h, null, h]);
  // the block: at the lines' own edge (0), reaching as far right as before, and covering all it did, with no gap
  const rest = out.slice(1);
  expect(rest.every((m) => m.left === 0 && m.width === 160)).toBe(true);
  expect(rest[0]!.top).toBe(2 * h);
  for (let i = 1; i < rest.length; i++) expect(rest[i]!.top).toBe(rest[i - 1]!.top + rest[i - 1]!.height);
  const last = rest[rest.length - 1]!;
  expect(last.top + last.height).toBe(3 * h);
  // CodeMirror's own layer is hidden; this one is shown
  const layers = [...view.dom.querySelectorAll('.cm-selectionLayer')];
  expect(layers.filter((l) => l.classList.contains('cm-ownSelection'))).toHaveLength(1);
  view.destroy();
});
