import { syntaxTree } from '@codemirror/language';
import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown';
import { EditorSelection, type EditorState, type Extension, Prec } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';
import { EditorView, keymap } from '@codemirror/view';
import { startCompletion } from '@codemirror/autocomplete';
import { continueLetteredItem, insertBlock } from './lists';

/**
 * The cursor sits just inside the end of a span written with `marker` (`*italic|*`): the position after the closing marker, or null.
 * (A word processor's Ctrl+I there moves on past the end of the italics; this does the same.)
 */
function closingMarkerEnd(view: EditorView, marker: string): number | null {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty || state.selection.ranges.length !== 1) return null;
  const pos = sel.head;
  const doc = state.doc;
  const len = marker.length;
  if (doc.sliceString(pos, pos + len) !== marker) return null;
  // the marker that ends the span, not the first half of a longer one (`**bold|**` is not the end of an italic `*`)
  if (marker.length === 1 && doc.sliceString(pos + len, pos + len + 1) === marker) return null;
  const tree = syntaxTree(state);
  for (const side of [-1, 1] as const) {
    for (let n: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, side); n; n = n.parent) {
      if (/^(Emphasis|StrongEmphasis|Strikethrough|InlineCode)$/.test(n.name) && n.to === pos + len && n.from < pos && doc.sliceString(n.to - len, n.to) === marker) return pos + len;
    }
  }
  return null;
}

/**
 * Wrap the selection in `marker` (e.g. "**"), or unwrap it if already wrapped. No selection: insert a pair, except at the
 * end of a span written with that marker, where the cursor just moves past the closing marker.
 */
export function toggleWrap(marker: string): (view: EditorView) => boolean {
  return (view) => {
    const { state } = view;
    const past = closingMarkerEnd(view, marker);
    if (past !== null) {
      view.dispatch({ selection: EditorSelection.cursor(past), scrollIntoView: true, userEvent: 'select' });
      return true;
    }
    const tr = state.changeByRange((range) => {
      const doc = state.doc;
      const len = marker.length;
      const before = doc.sliceString(Math.max(0, range.from - len), range.from);
      const after = doc.sliceString(range.to, Math.min(doc.length, range.to + len));
      if (before === marker && after === marker) {
        return {
          changes: [
            { from: range.from - len, to: range.from },
            { from: range.to, to: range.to + len },
          ],
          range: EditorSelection.range(range.from - len, range.to - len),
        };
      }
      const inner = doc.sliceString(range.from, range.to);
      if (inner.length >= len * 2 && inner.startsWith(marker) && inner.endsWith(marker)) {
        return {
          changes: { from: range.from, to: range.to, insert: inner.slice(len, inner.length - len) },
          range: EditorSelection.range(range.from, range.to - len * 2),
        };
      }
      if (range.empty) {
        return { changes: { from: range.from, insert: marker + marker }, range: EditorSelection.cursor(range.from + len) };
      }
      return {
        changes: [
          { from: range.from, insert: marker },
          { from: range.to, insert: marker },
        ],
        range: EditorSelection.range(range.from + len, range.to + len),
      };
    });
    view.dispatch(state.update(tr, { scrollIntoView: true, userEvent: 'input.format' }));
    return true;
  };
}

/** Turn the selection into a Markdown link and put the cursor in the destination. */
export function insertLink(view: EditorView): boolean {
  const { state } = view;
  const tr = state.changeByRange((range) => {
    const text = state.doc.sliceString(range.from, range.to);
    const insert = `[${text}]()`;
    const cursor = range.from + insert.length - 1;
    return { changes: { from: range.from, to: range.to, insert }, range: EditorSelection.cursor(cursor) };
  });
  view.dispatch(state.update(tr, { scrollIntoView: true, userEvent: 'input.format' }));
  return true;
}

const VIEW_TEMPLATE = 'type: table\nquery: under:$this\n';

/** Insert an empty database view block after the current line (or on it, when it is blank); in a list item, inside the item. */
export const insertViewBlock = (view: import('@codemirror/view').EditorView, template: string = VIEW_TEMPLATE): boolean =>
  insertBlock(view, '```view\n' + template + '```');

/** Insert a view of a data file, with the cursor where its name goes and the workspace's data files offered. */
export function insertDataViewBlock(view: import('@codemirror/view').EditorView): boolean {
  const head = '```view\ntype: table\nsource: ';
  const done = insertBlock(view, `${head}\n\`\`\``, head.length);
  startCompletion(view);
  return done;
}

const CHART_TEMPLATE = `data:
  values:
    - { month: Jan, hours: 12 }
    - { month: Feb, hours: 19 }
    - { month: Mar, hours: 8 }
mark: bar
encoding:
  x: { field: month, type: ordinal, sort: null }
  y: { field: hours, type: quantitative }`;

/** Insert a small bar chart to start from, with the cursor in its text. */
export const insertChartBlock = (view: import('@codemirror/view').EditorView): boolean =>
  insertBlock(view, '```vega-lite\n' + CHART_TEMPLATE + '\n```', '```vega-lite\n'.length + CHART_TEMPLATE.length);

const MERMAID_TEMPLATE = 'flowchart TD\n  A[Start] --> B[Finish]';

/** Insert a Mermaid diagram to start from, with the cursor in its text (in a list item, inside the item). */
export const insertMermaidBlock = (view: import('@codemirror/view').EditorView): boolean =>
  insertBlock(view, '```mermaid\n' + MERMAID_TEMPLATE + '\n```', '```mermaid\n'.length + MERMAID_TEMPLATE.length);

/** A line that starts a list item: `- `, `* `, `+ `, `1. `, `1) ` (after any indent). */
const LIST_ITEM_LINE = /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;

/** Whether `pos` is inside a list item, so an indented fence there belongs to the item (not an indented code block). */
function inListItem(state: EditorState, pos: number): boolean {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1); n; n = n.parent) if (n.name === 'ListItem') return true;
  // a line of its own between two items, not yet seen as part of either: the last line above with text says
  for (let ln = state.doc.lineAt(pos).number - 1; ln >= 1; ln--) {
    const text = state.doc.line(ln).text;
    if (text.trim() === '') continue;
    if (LIST_ITEM_LINE.test(text)) return true;
    for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(state.doc.line(ln).from, 1); n; n = n.parent) if (n.name === 'ListItem') return true;
    return false;
  }
  return false;
}

/**
 * Typing the third backtick of an opening code fence (alone on its line) adds the closing fence on the next line, at the same
 * indent, and leaves the cursor after the opening one, ready for a language name. Each backtick more on the opening fence adds
 * one to its closing fence too. In a list item the fence may be indented as
 * deep as the item's text (it is part of the item), and the line after may be the next item.
 */
export function fenceAutoClose(): Extension {
  return Prec.highest(
    EditorView.inputHandler.of((view, from, to, text) => {
      if (text !== '`' || from !== to) return false;
      const { state } = view;
      const line = state.doc.lineAt(from);
      if (from !== line.to) return false;
      // another backtick on an opening fence that has its closing one (```` for code that holds ```): the closing fence grows too
      const grow = /^[ \t]*(?:(?:[-*+]|\d{1,9}[.)]|[a-zA-Z][.)]|[ivxlcdmIVXLCDM]{1,8}[.)])[ \t]+)?(`{3,})$/.exec(line.text);
      if (grow) {
        for (let n = syntaxTree(state).resolveInner(from - 1, -1); n; n = n.parent as typeof n) {
          if (n.name === 'FencedCode') {
            const close = n.lastChild;
            const opens = state.doc.lineAt(n.from).number === line.number;
            if (opens && close && close.name === 'CodeMark' && close.from > line.to && state.doc.sliceString(close.from, close.to) === grow[1]) {
              view.dispatch({
                changes: [{ from, insert: '`' }, { from: close.to, insert: '`' }],
                selection: { anchor: from + 1 },
                scrollIntoView: true,
                userEvent: 'input.type',
              });
              return true;
            }
            break;
          }
          if (!n.parent) break;
        }
      }
      // alone on its line, or right after a list item's marker ("3. ```"), where the block is the item's first
      const m = /^([ \t]*(?:(?:[-*+]|\d{1,9}[.)]|[a-zA-Z][.)]|[ivxlcdmIVXLCDM]{1,8}[.)])[ \t]+)?)``$/.exec(line.text);
      if (!m) return false;
      const afterMarker = m[1]!.trim() !== '';
      const listed = afterMarker || inListItem(state, line.from);
      // four spaces or more outside a list make an indented code block, where backticks are just text
      if (!listed && m[1]!.replace(/\t/g, '    ').length > 3) return false;
      // the closing fence lines up with the opening one: under the item's text when it follows a marker
      const pad = afterMarker ? ' '.repeat(m[1]!.length) : m[1]!;
      // already inside a fenced block (typing a closing fence), or a fence follows: leave it alone
      for (let n = syntaxTree(state).resolveInner(line.from, 1); n; n = n.parent as typeof n) {
        if (n.name === 'FencedCode') return false;
        if (!n.parent) break;
      }
      if (line.number < state.doc.lines && /^\s*(```|~~~)/.test(state.doc.line(line.number + 1).text)) return false;
      // text on the very next line (nothing but one line break between): the fence is going around it, so do not add a closing one
      // (the next item of the list is not that: the fence goes in the item above it)
      const next = line.number < state.doc.lines ? state.doc.line(line.number + 1).text : '';
      if (next.trim() !== '' && !(listed && LIST_ITEM_LINE.test(next))) return false;
      view.dispatch({
        changes: { from, to, insert: `\`\n${pad}\`\`\`` },
        selection: { anchor: from + 1 },
        scrollIntoView: true,
        userEvent: 'input.type',
      });
      return true;
    }),
  );
}

/**
 * Typing the second hyphen of `<!--` writes ` -->` after the cursor, so a comment is closed the way a bracket is. The cursor stays
 * after `<!--`: type the space and the comment, and the closing is already there.
 */
export function commentAutoClose(): Extension {
  return Prec.highest(
    EditorView.inputHandler.of((view, from, to, text) => {
      if (text !== '-' || from !== to || view.composing) return false;
      const { state } = view;
      if (state.selection.ranges.length !== 1 || !state.selection.main.empty || state.selection.main.from !== from) return false;
      if (state.doc.sliceString(Math.max(0, from - 3), from) !== '<!-') return false;
      // a comment that is already closed after the cursor is left as it is
      if (/^\s*-->/.test(state.doc.lineAt(from).text.slice(from - state.doc.lineAt(from).from))) return false;
      view.dispatch({ changes: { from, insert: '- -->' }, selection: { anchor: from + 1 }, userEvent: 'input.type', scrollIntoView: true });
      return true;
    }),
  );
}

/**
 * CriticMarkup closes the way `<!--` does: typing `{>>` writes `<<}` after the cursor (a comment) and `{==` writes `==}` (a
 * highlight). The cursor stays inside, ready for the text.
 */
export function criticAutoClose(): Extension {
  const CLOSE: Record<string, string> = { '>': '<<}', '=': '==}' };
  return Prec.highest(
    EditorView.inputHandler.of((view, from, to, text) => {
      if (!(text in CLOSE) || from !== to || view.composing) return false;
      const { state } = view;
      if (state.selection.ranges.length !== 1 || !state.selection.main.empty || state.selection.main.from !== from) return false;
      if (state.doc.sliceString(Math.max(0, from - 2), from) !== '{' + text) return false;
      if (state.doc.sliceString(Math.max(0, from - 3), from - 2) === '{') return false; // `{{=`: not markup
      const line = state.doc.lineAt(from);
      const after = line.text.slice(from - line.from);
      const close = CLOSE[text]!;
      // the bracket handler may have closed the `{` already: that `}` becomes the end of the markup
      const lone = after.startsWith('}');
      if (!lone && after.startsWith(close)) return false;
      view.dispatch({ changes: { from, to: lone ? from + 1 : from, insert: text + close }, selection: { anchor: from + 1 }, userEvent: 'input.type', scrollIntoView: true });
      return true;
    }),
  );
}

/**
 * Typing an opening character ( [ { ` ' " writes its closing partner only where the text around the cursor is white space (or
 * the start or end of the text). Next to other text just the typed character is written: `(` typed before a word is a lone `(`.
 */
export function pairOnlyBesideSpace(): Extension {
  return Prec.high(
    EditorView.inputHandler.of((view, from, to, text) => {
      if (!/^[([{`'"]$/.test(text) || from !== to || view.composing) return false;
      const { state } = view;
      if (state.selection.ranges.length !== 1 || state.selection.main.from !== from || !state.selection.main.empty) return false;
      const next = state.doc.sliceString(from, from + 1);
      const prev = from > 0 ? state.doc.sliceString(from - 1, from) : '';
      // stepping over a closing character that is already there is the bracket handler's job
      if (next === text && /[`'"]/.test(text)) return false;
      const spaceNext = next === '' || /\s/.test(next);
      // the characters that open and close with themselves need space before them too (a lone ` after a word ends a code span)
      const spacePrev = prev === '' || /\s/.test(prev);
      if (spaceNext && (spacePrev || /[([{]/.test(text))) return false;
      // the second `[` of a wikilink closes too: `[|]` becomes `[[|]]`
      if (text === '[' && prev === '[' && next === ']') return false;
      view.dispatch({ changes: { from, insert: text }, selection: { anchor: from + 1 }, scrollIntoView: true, userEvent: 'input.type' });
      return true;
    }),
  );
}

const BARE_MARKER = /^\s*(?:[-*+]|\d+[.)])(?:\s+\[[ xX]\])?\s*$/;

/**
 * Enter at the very start of a list item's text pushes the item down and leaves a new empty item above it.
 * The stock Markdown command trims the new item to a bare marker ("-" with nothing after it), which is no
 * longer a list item you can type into. This keeps the space after the marker.
 */
export function listEnterKeepsSpace(): Extension {
  return Prec.highest(
    keymap.of([
      {
        key: 'Enter',
        run: (view) => {
          const { state } = view;
          const sel = state.selection.main;
          const line = state.doc.lineAt(sel.head);
          const atItemStart = sel.empty && BARE_MARKER.test(line.text.slice(0, sel.head - line.from)) && sel.head < line.to && line.text.slice(sel.head - line.from).trim() !== '';
          if (!atItemStart || line.text.slice(0, sel.head - line.from).trim() === '') return false;
          // under a lettered or Roman item the stock command counts the wrong level (a split item went on as "II." at the left edge):
          // the lettered-list command knows the levels, and keeps the marker and its space on the line that is left behind
          if (continueLetteredItem(view)) return true;
          if (!insertNewlineContinueMarkup(view)) return false;
          // the line that was just left behind: put back the space after its marker
          const now = view.state;
          const prev = now.doc.lineAt(now.selection.main.head).number - 1;
          if (prev >= 1) {
            const pl = now.doc.line(prev);
            if (BARE_MARKER.test(pl.text) && !/\s$/.test(pl.text)) view.dispatch({ changes: { from: pl.to, insert: ' ' } });
          }
          return true;
        },
      },
    ]),
  );
}
