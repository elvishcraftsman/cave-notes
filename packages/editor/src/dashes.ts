import { isolateHistory } from '@codemirror/commands';
import { syntaxTree } from '@codemirror/language';
import { type ChangeSpec, EditorSelection, EditorState, type Extension, Facet, Prec, Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { plainContext } from './smartQuotes';

/**
 * Dashes: typing "--" writes an en dash (–) and a third hyphen turns that into an em dash (—).
 * Undo straight afterwards gives the hyphens back, the same way smart quotes do.
 *
 * Left alone: code, frontmatter, HTML, link destinations (see plainContext), table rows, and a dash that starts
 * a line (a "---" there is a horizontal rule or the frontmatter fence, and "--" can underline a heading).
 */

export const EN_DASH = '\u2013';
export const EM_DASH = '\u2014';

const inTable = (state: EditorState, pos: number, lineText: string): boolean => {
  if (/^\s*\|/.test(lineText)) return true;
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1); n; n = n.parent) if (n.name === 'Table') return true;
  return false;
};

/**
 * What typing "-" at `pos` (cursor, nothing selected) should do: 'en' replaces the hyphen before the cursor and the
 * new one with an en dash, 'em' replaces the en dash before the cursor and the new hyphen with an em dash, null
 * leaves the key alone.
 */
export function dashAction(state: EditorState, pos: number): 'en' | 'em' | null {
  const line = state.doc.lineAt(pos);
  const before = state.doc.sliceString(line.from, pos);
  if (before.length === 0) return null;
  const prev = before.slice(-1);
  if (prev !== '-' && prev !== EN_DASH) return null;
  // a line made of dashes so far (rule, setext underline, list marker plus dash) is Markdown, not typography
  const lead = before.replace(/^[ \t>]*/, '');
  if (/^[-–]+$/.test(lead)) return null;
  if (inTable(state, pos, line.text)) return null;
  if (plainContext(state, pos, before)) return null;
  if (prev === EN_DASH) return 'em';
  // "--": make sure the hyphen before the cursor is not the end of a longer run we should leave alone (e.g. "----")
  if (before.length >= 2 && before.slice(-2, -1) === '-') return null;
  return 'en';
}

export function dashes(): Extension {
  return Prec.high(
    EditorView.inputHandler.of((view, from, to, text) => {
      if (text !== '-' || view.composing) return false;
      const main = view.state.selection.main;
      if (from !== main.from || to !== main.to || !main.empty) return false;
      if (view.state.selection.ranges.length !== 1) return false;
      const action = dashAction(view.state, main.from);
      if (!action) return false;
      const p = main.from;
      const at = EditorSelection.single(p + 1);
      // the plain hyphen goes in first, then a step of its own swaps it (and the one before) for the dash
      view.dispatch({ changes: { from: p, insert: '-' }, selection: at, userEvent: 'input.type', scrollIntoView: true });
      const dash = action === 'en' ? EN_DASH : EM_DASH;
      view.dispatch({
        changes: { from: p - 1, to: p + 1, insert: dash },
        selection: EditorSelection.single(p),
        userEvent: 'input.type',
        scrollIntoView: true,
        annotations: isolateHistory.of('full'),
      });
      return true;
    }),
  );
}

// ---------------------------------------------------------------- spaced ellipsis

const NBSP = '\u00A0';
/** A spaced ellipsis, ` . . .`, with any of its spaces plain (it also matches the four dots of `end. . . .`). */
const SPACED_ELLIPSIS = /[ \u00A0]\.[ \u00A0]\.[ \u00A0]\./g;

/**
 * The spaces of every spaced ellipsis (` . . .`) in a text made non-breaking, so that the dots never part from each other
 * or from the word before them at the end of a line. The text itself when there is none to change.
 */
export function nbspEllipses(text: string): string {
  return text.includes('. .') ? text.replace(SPACED_ELLIPSIS, (m) => m.replace(/ /g, NBSP)) : text;
}

/**
 * Spaced ellipses get non-breaking spaces as they appear in the text: typed (on the last dot), pasted, or put in by a
 * keyboard's autocorrect. Left alone: code, front matter, HTML and link destinations (see plainContext), and table rows (a
 * table's cells change their own text when they are left, see tables.ts).
 */
/** Whether dashes and spaced ellipses are made as text is typed: for table cells, which are typed in outside the editor. */
export const typographyOn = Facet.define<boolean, boolean>({ combine: (v) => v.some(Boolean) });

export function spacedEllipsis(): Extension {
  return [typographyOn.of(true), EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged) return tr;
    const ev = tr.annotation(Transaction.userEvent) ?? '';
    if (!/^(input|paste|drop)/.test(ev) || ev === 'input.table') return tr;
    const doc = tr.newDoc;
    const lines = new Set<number>();
    tr.changes.iterChangedRanges((_fa, _ta, from, to) => {
      for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) lines.add(n);
    });
    if (lines.size > 200) return tr; // a large paste: left as it is
    const state = tr.state;
    const changes: ChangeSpec[] = [];
    for (const n of lines) {
      const line = doc.line(n);
      if (!line.text.includes('. .') || /^\s*\|/.test(line.text)) continue;
      for (const m of line.text.matchAll(SPACED_ELLIPSIS)) {
        if (!m[0].includes(' ')) continue;
        const at = line.from + m.index;
        if (inTable(state, at, line.text) || plainContext(state, at, line.text.slice(0, m.index))) continue;
        for (let i = 0; i < m[0].length; i++) if (m[0][i] === ' ') changes.push({ from: at + i, to: at + i + 1, insert: NBSP });
      }
    }
    if (changes.length === 0) return tr;
    return [tr, { changes, sequential: true, userEvent: ev }];
  })];
}
