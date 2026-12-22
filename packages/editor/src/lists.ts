import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown';
import { ensureSyntaxTree, getIndentUnit, syntaxTree } from '@codemirror/language';
import { Annotation, ChangeSet, countColumn, EditorSelection, EditorState, Facet, Prec, Transaction, type ChangeSpec, type Extension, type Text } from '@codemirror/state';
import { EditorView, keymap, type Command } from '@codemirror/view';
import type { SyntaxNode, Tree } from '@lezer/common';
import { formatMarker, parseMarker, type Marker } from './listMarkers';
import { divLinesOf } from './divs';

/**
 * Lists that look after themselves.
 *
 *  - Tab / Shift-Tab move a list item to the next or the previous nesting level; the items nested under it stay where they are. A
 *    nested item has to start under the text of the item above it, which is 2 columns for "- " but 3 for "1. " (4 for
 *    "10. "), so the step depends on the item above. Indenting and outdenting move by the same amount, and what
 *    is typed is always read as a nested item, in this editor and in any other Markdown program.
 *  - Alt-Up / Alt-Down move a list item, with its sub-items, past its neighbour.
 *  - Numbered lists are renumbered when an edit changes their structure: items added, removed, moved,
 *    indented or outdented.
 */

/** Marks a transaction made by one of the list commands, which always renumber. */
export const listOp = Annotation.define<boolean>();
/** Marks a transaction that sets list styles itself, which the hierarchy must not put back. */
const styled = Annotation.define<boolean>();

export const parsed = (state: EditorState): Tree => ensureSyntaxTree(state, state.doc.length, 50) ?? syntaxTree(state);

interface ItemInfo {
  /** column of the marker (a tab reaches the next multiple of 4, as Markdown counts it) */
  markCol: number;
  /** column where the item's text starts (what a nested item has to line up with) */
  contentCol: number;
}

function infoOf(state: EditorState, item: SyntaxNode): ItemInfo {
  const doc = state.doc;
  const mark = item.getChild('ListMark')!;
  const line = doc.lineAt(mark.from);
  let end = mark.to;
  while (end < line.to && doc.sliceString(end, end + 1) === ' ') end++;
  // columns, not characters: an item indented with a tab stands as far in as one indented with 4 spaces (and the two can be mixed)
  const markCol = countColumn(line.text.slice(0, mark.from - line.from), 4);
  // an empty item ("1. " with nothing after it) still has its text start one space after the marker
  const contentCol = end === mark.to ? markCol + (mark.to - mark.from) + 1 : Math.min(markCol + (end - mark.from), markCol + (mark.to - mark.from) + 4);
  return { markCol, contentCol };
}

/** The innermost list item the text of `lineNumber` belongs to. */
export function itemOnLine(state: EditorState, tree: Tree, lineNumber: number): SyntaxNode | null {
  const line = state.doc.line(lineNumber);
  if (line.text.trim() === '') return null;
  const q = quotePrefix(line.text);
  const lead = q + /^[ \t]*/.exec(line.text.slice(q))![0].length;
  let node: SyntaxNode | null = tree.resolveInner(line.from + lead, 1);
  while (node && node.name !== 'ListItem') node = node.parent;
  return node;
}

// ---------------------------------------------------------------- blocks inside list items

/**
 * The column a block (a fenced code block, a diagram, a view) has to start at to belong to the list item the line
 * `lineNumber` is in: the column of the item's text. Null when the line is not in a list (or is in a blockquote, left alone).
 *
 * A blank line belongs to the item above it when it is indented (to the deepest item its indent reaches), or when the list goes
 * on below it; a blank line after the end of a list is not in it.
 */
export function listBlockIndent(state: EditorState, lineNumber: number): number | null {
  const tree = parsed(state);
  const doc = state.doc;
  const line = doc.line(lineNumber);
  const ok = (item: SyntaxNode | null): item is SyntaxNode => !!item && quotePrefix(doc.lineAt(item.from).text) === 0 && !!item.getChild('ListMark');
  if (line.text.trim() !== '') {
    const item = itemOnLine(state, tree, lineNumber);
    return ok(item) ? infoOf(state, item).contentCol : null;
  }
  let above: SyntaxNode | null = null;
  for (let n = lineNumber - 1; n >= 1 && !above; n--) {
    if (doc.line(n).text.trim() === '') continue;
    above = itemOnLine(state, tree, n);
    if (!above) return null;
  }
  if (!ok(above)) return null;
  const ws = line.text.replace(/\t/g, '    ').length;
  if (ws > 0) {
    // the deepest of the items above whose text the indent reaches
    for (let it: SyntaxNode | null = above; it; it = it.parent) {
      if (it.name !== 'ListItem' || !ok(it)) continue;
      const col = infoOf(state, it).contentCol;
      if (col <= ws) return col;
    }
    return null;
  }
  for (let n = lineNumber + 1; n <= doc.lines; n++) {
    const text = doc.line(n).text;
    if (text.trim() === '') continue;
    return itemOnLine(state, tree, n) ? infoOf(state, above).contentCol : null;
  }
  return null;
}

/**
 * Put a block (`text`: its lines, unindented, without a final line break) where the cursor is, as a block of its own. In a list
 * item it is indented to the item's text, so the list goes on around it: on an empty item it becomes the item's first block, on
 * a blank line it takes that line, after a line of text it goes on the next line (no blank line between, so a tight list stays
 * tight). Elsewhere it takes a blank line, or goes after the line with a blank line between. `cursor` is where the cursor goes,
 * as an offset in `text` (default: the start of the line after the block).
 */
export function insertBlock(view: EditorView, text: string, cursor?: number): boolean {
  const { state } = view;
  const line = state.doc.lineAt(state.selection.main.head);
  const col = listBlockIndent(state, line.number);
  const lines = text.split('\n');
  const indented = (pad: string): { insert: string; at: (offset: number) => number } => {
    const insert = lines.map((l, i) => (i === 0 || l === '' ? l : pad + l)).join('\n');
    // an offset in `text` to one in `insert`: every line before it got the pad
    const at = (offset: number): number => {
      let before = 0;
      for (let i = 0, p = 0; i < lines.length; i++) {
        if (offset <= p + lines[i]!.length) return offset + before;
        p += lines[i]!.length + 1;
        if (i + 1 < lines.length && lines[i + 1] !== '') before += pad.length;
      }
      return offset + before;
    };
    return { insert, at };
  };
  // the cursor goes, unless told otherwise, to the start of the line after the block (a line break is added when there is none)
  const last = line.number === state.doc.lines;
  const go = (from: number, to: number, lead: string, pad: string, tail = last ? '\n' : ''): boolean => {
    const b = indented(pad);
    const insert = lead + b.insert + tail;
    const after = from + insert.length + (tail.endsWith('\n') ? 0 : 1);
    const anchor = cursor === undefined ? after : from + lead.length + b.at(cursor);
    view.dispatch({ changes: { from, to, insert }, selection: { anchor }, userEvent: 'input', scrollIntoView: true });
    return true;
  };
  if (col === null) {
    if (line.text.trim() === '') return go(line.from, line.to, '', '', '\n');
    return go(line.to, line.to, '\n\n', '', '\n');
  }
  const pad = ' '.repeat(col);
  const item = itemOnLine(state, parsed(state), line.number);
  // an item with nothing written yet ("2. "): the block is its first one, on the marker's line
  if (item && state.doc.lineAt(item.from).number === line.number && line.text.slice(col).trim() === '' && line.text.length <= col + 1) {
    const start = line.from + Math.min(col, line.length);
    return go(start, line.to, ' '.repeat(Math.max(0, col - line.length)), pad);
  }
  if (line.text.trim() === '') return go(line.from, line.to, pad, pad);
  return go(line.to, line.to, '\n' + pad, pad);
}

/** The list items touched by the selection. */
function selectedItems(state: EditorState): SyntaxNode[] {
  const tree = parsed(state);
  const found = new Map<number, SyntaxNode>();
  for (const r of state.selection.ranges) {
    const first = state.doc.lineAt(r.from).number;
    let last = state.doc.lineAt(r.to).number;
    if (r.to > r.from && state.doc.lineAt(r.to).from === r.to) last--; // a selection that ends at the start of a line leaves that line out
    for (let n = first; n <= Math.max(first, last); n++) {
      const item = itemOnLine(state, tree, n);
      if (item) found.set(item.from, item);
    }
  }
  return [...found.values()];
}

/**
 * First and last line of an item's own text, without the lists nested under it: Tab and Shift-Tab move only these lines,
 * so the children keep their place.
 */
export function ownSpan(state: EditorState, item: SyntaxNode): [number, number] {
  const [a, b] = lineSpan(state, item);
  const child = item.getChildren('BulletList').concat(item.getChildren('OrderedList'))[0];
  if (!child) return [a, b];
  return [a, Math.max(a, Math.min(b, state.doc.lineAt(child.from).number - 1))];
}

/** First and last line number of an item, with everything under it. */
export function lineSpan(state: EditorState, item: SyntaxNode): [number, number] {
  return [state.doc.lineAt(item.from).number, state.doc.lineAt(item.to).number];
}

const sibling = (item: SyntaxNode, dir: -1 | 1): SyntaxNode | null => {
  // in a blockquote the \"> \" marks of the lines between two items are nodes of their own between them
  let s = dir < 0 ? item.prevSibling : item.nextSibling;
  while (s?.name === 'QuoteMark') s = dir < 0 ? s.prevSibling : s.nextSibling;
  return s?.name === 'ListItem' ? s : null;
};

/**
 * Length of the blockquote marks ("> ", "> > ") a line starts with. The indentation of a list item inside a quote comes after
 * them, so a change of indent has to be made there, not at the start of the line (where it would turn the line into code).
 */
export const quotePrefix = (text: string): number => /^(?:[ ]{0,3}>[ ]?)*/.exec(text)![0].length;

/** Change the leading space of `line` by `delta` columns (spaces added, or taken away as far as there are any). */
function pushShift(changes: ChangeSpec[], line: { from: number; text: string }, delta: number): void {
  if (delta === 0 || line.text.trim() === '') return;
  const q = quotePrefix(line.text);
  if (delta > 0) changes.push({ from: line.from + q, insert: ' '.repeat(delta) });
  else {
    const k = Math.min(-delta, /^ */.exec(line.text.slice(q))![0].length);
    if (k > 0) changes.push({ from: line.from + q, to: line.from + q + k });
  }
}

/**
 * Whether the list `lineNumber` is in is indented with tabs rather than spaces: its own line starts with a tab, or (when it
 * sits at the left edge) the nearest indented list line of the document does.
 */
function usesTabs(state: EditorState, lineNumber: number): boolean {
  const doc = state.doc;
  const lead = (n: number): string => {
    const t = doc.line(n).text;
    return /^[ \t]*/.exec(t.slice(quotePrefix(t)))![0];
  };
  const own = lead(lineNumber);
  if (own.includes('\t')) return true;
  if (own.length > 0) return false;
  const marker = /^(?:[ ]{0,3}>[ ]?)*[ \t]+(?:[-*+]|\d{1,9}[.)]|[A-Za-z]{1,8}[.)])[ \t]/;
  for (let n = lineNumber + 1; n <= doc.lines; n++) {
    const text = doc.line(n).text;
    if (text.trim() === '') break;
    if (marker.test(text)) return text.slice(quotePrefix(text)).startsWith('\t');
    if (!/^[ \t]/.test(text.slice(quotePrefix(text)))) break;
  }
  return false;
}

// ---------------------------------------------------------------- indent and outdent

/** An item the selection moves: with the lists under it too when some of those are selected as well. */
interface Mover {
  item: SyntaxNode;
  whole: boolean;
}

/**
 * The items Tab and Shift-Tab move: those the selection touches, except the ones that are under another selected item (they
 * go along with it, as a block, so the levels inside keep their order).
 */
function movers(state: EditorState): Mover[] {
  const items = selectedItems(state);
  const chosen = new Set(items.map((i) => i.from));
  const under = (it: SyntaxNode): boolean => {
    for (let p = it.parent; p; p = p.parent) if (p.name === 'ListItem' && chosen.has(p.from)) return true;
    return false;
  };
  return items
    .filter((i) => !under(i))
    .map((item) => ({ item, whole: items.some((o) => o !== item && o.from >= item.from && o.to <= item.to) }));
}

const spanOf = (state: EditorState, m: Mover): [number, number] => (m.whole ? lineSpan(state, m.item) : ownSpan(state, m.item));

/** Selected items that are neighbours in the same list move together: one group. */
function groupsOf(ms: Mover[]): Mover[][] {
  const groups: Mover[][] = [];
  for (const m of ms) {
    const g = groups[groups.length - 1];
    if (g && sibling(g[g.length - 1]!.item, 1)?.from === m.item.from) g.push(m);
    else groups.push([m]);
  }
  return groups;
}

/** Columns a top-level list item is indented by (not counting the marks of a blockquote it is in). */
function topIndent(state: EditorState, item: SyntaxNode): number {
  const mark = item.getChild('ListMark')!;
  const line = state.doc.lineAt(mark.from);
  return mark.from - line.from - quotePrefix(line.text);
}

/** How far Shift-Tab moves a top-level first item back: to the previous multiple of its marker's width. */
function topOutdentStep(state: EditorState, item: SyntaxNode): number {
  const rel = topIndent(state, item);
  const info = infoOf(state, item);
  const width = Math.max(1, info.contentCol - info.markCol);
  return rel - Math.floor((rel - 1) / width) * width;
}

/**
 * How far a group is moved by Tab: under the item above it, or, when it has none (the first item of a list), one step further
 * in by the width of its own marker. Null when it cannot move (it would be as deep as a code block).
 */
function indentStep(state: EditorState, group: Mover[]): { delta: number; under: SyntaxNode | null } | null {
  const first = group[0]!.item;
  const prev = sibling(first, -1);
  const mine = infoOf(state, first);
  if (prev) {
    const delta = infoOf(state, prev).contentCol - mine.markCol;
    return delta > 0 ? { delta, under: prev } : null;
  }
  const parent = first.parent?.parent;
  if (parent?.name !== 'ListItem') {
    // the first item of a list at the top level moves in too, up to the 3 columns Markdown allows before it would be code;
    // the items after it follow (they are lined up with it)
    const rel = topIndent(state, first);
    const width = mine.contentCol - mine.markCol;
    return rel < 3 && width > 0 ? { delta: Math.min(width, 3 - rel), under: null } : null;
  }
  const limit = infoOf(state, parent).contentCol + 3;
  const delta = mine.contentCol - mine.markCol;
  return mine.markCol + delta <= limit ? { delta, under: null } : null;
}

/**
 * Tab: move the items one level in, under the item above them. Items selected together move as one group, with what is
 * selected under them. The first item of a list has nothing above it: it, and the items selected with it, move in by the
 * width of a marker instead.
 */
export function indentListItems(view: EditorView): boolean {
  const { state } = view;
  const ms = movers(state);
  if (ms.length === 0) return false;
  const doc = state.doc;
  const changes: ChangeSpec[] = [];
  for (const group of groupsOf(ms)) {
    const step = indentStep(state, group);
    if (!step) continue;
    // indented with spaces among items indented with tabs (an item typed or pasted in): it takes tabs as it moves, like them
    const prevLead = step.under ? /^[ \t]*/.exec(doc.lineAt(step.under.from).text.slice(quotePrefix(doc.lineAt(step.under.from).text)))![0] : '';
    group.forEach((m, k) => {
      const [a, b] = spanOf(state, m);
      const tabs = usesTabs(state, a) || prevLead.includes('\t');
      const unit = tabs ? '\t' : ' '.repeat(step.delta);
      for (let n = a; n <= b; n++) {
        const ln = doc.line(n);
        if (ln.text.trim() === '') continue;
        const q = quotePrefix(ln.text);
        const lead = /^[ \t]*/.exec(ln.text.slice(q))![0];
        if (tabs && lead.length > 0 && !lead.includes('\t')) {
          const w = countColumn(lead, 4) + 4;
          changes.push({ from: ln.from + q, to: ln.from + q + lead.length, insert: '\t'.repeat(Math.floor(w / 4)) + ' '.repeat(w % 4) });
        } else changes.push({ from: ln.from + q, insert: unit });
      }
      // an item that starts a new nested numbered list starts it at 1 (or a, or i)
      const subList = step.under?.lastChild?.name === 'OrderedList' || step.under?.lastChild?.name === 'BulletList';
      if (k === 0 && step.under && m.item.parent?.name === 'OrderedList' && !subList) {
        const mark = m.item.getChild('ListMark')!;
        const text = doc.sliceString(mark.from, mark.to);
        const mk = parseMarker(text);
        if (mk && mk.value !== 1) {
          const first = formatMarker(mk.kind, mk.upper, 1, mk.delim);
          changes.push({ from: mark.from, to: mark.to, insert: first });
          // the rest of the item's own text keeps up with its (now narrower) marker
          for (let n = a + 1; n <= b; n++) pushShift(changes, doc.line(n), first.length - text.length);
        }
      }
      // under an item that has sub-items already: it joins their list, so it takes their kind of marker and goes on from their
      // last number ("ii." moved under an item whose sub-items are "1)" becomes "2)"; a marker of another kind would start a list
      // of its own, numbered from the start again)
      const join = step.under?.lastChild;
      if (join && (join.name === 'OrderedList' || join.name === 'BulletList')) {
        const mark = m.item.getChild('ListMark')!;
        const text = doc.sliceString(mark.from, mark.to);
        const lastMark = join.lastChild?.getChild('ListMark');
        const firstMark = join.firstChild?.getChild('ListMark');
        if (lastMark) {
          const lastText = doc.sliceString(lastMark.from, lastMark.to);
          let want = lastText;
          if (join.name === 'OrderedList') {
            const hint = firstMark ? parseMarker(doc.sliceString(firstMark.from, firstMark.to))?.kind : undefined;
            const last = parseMarker(lastText, hint);
            want = last ? formatMarker(last.kind, last.upper, last.value + 1 + k, last.delim) : lastText;
          }
          if (want !== text) {
            changes.push({ from: mark.from, to: mark.to, insert: want });
            for (let n = a + 1; n <= b; n++) pushShift(changes, doc.line(n), want.length - text.length);
          }
        }
      }
    });
  }
  if (changes.length > 0) view.dispatch({ changes, scrollIntoView: true, userEvent: 'input.indent', annotations: listOp.of(true) });
  return true;
}

/** Whether Tab would move anything. */
export function canIndentListItems(state: EditorState): boolean {
  return groupsOf(movers(state)).some((g) => indentStep(state, g) !== null);
}

/** Whether Shift-Tab would move anything: some selected item is nested under another. */
export function canOutdentListItems(state: EditorState): boolean {
  return movers(state).some(({ item }) => {
    const parent = item.parent?.parent;
    if (parent?.name !== 'ListItem') return !sibling(item, -1) && topIndent(state, item) > 0;
    return infoOf(state, item).markCol - infoOf(state, parent).markCol > 0;
  });
}

/** Shift-Tab: move the items one level out, to line up with the item they are under. False when none is nested. */
export function outdentListItems(view: EditorView): boolean {
  const { state } = view;
  const doc = state.doc;
  const changes: ChangeSpec[] = [];
  let any = false;
  for (const m of movers(state)) {
    const parent = m.item.parent?.parent;
    let delta: number;
    if (parent?.name !== 'ListItem') {
      if (sibling(m.item, -1) || topIndent(state, m.item) <= 0) continue; // only the first item of a top-level list moves back
      delta = topOutdentStep(state, m.item);
    } else delta = infoOf(state, m.item).markCol - infoOf(state, parent).markCol;
    if (delta <= 0) continue;
    any = true;
    const [a, b0] = spanOf(state, m);
    let b = b0;
    if (parent?.name !== 'ListItem') {
      // the whole list moves back with its first item: the others would otherwise be left nested under it
      for (let next = sibling(m.item, 1); next; next = sibling(next, 1)) b = lineSpan(state, next)[1];
    }
    // back beside the item it was under, it is one of that item's list: it takes that list's kind of marker and the number after
    // that item's ("2)" moved out from under "i." becomes "ii."; a marker of another kind would start a list of its own)
    let widen = 0;
    if (parent?.name === 'ListItem') {
      const mark = m.item.getChild('ListMark')!;
      const pm = parent.getChild('ListMark');
      const text = doc.sliceString(mark.from, mark.to);
      let want = text;
      if (pm) {
        const pText = doc.sliceString(pm.from, pm.to);
        if (parent.parent?.name === 'OrderedList') {
          const fm = parent.parent.firstChild?.getChild('ListMark');
          const p = parseMarker(pText, fm ? parseMarker(doc.sliceString(fm.from, fm.to))?.kind : undefined);
          if (p) want = formatMarker(p.kind, p.upper, p.value + 1, p.delim);
        } else want = pText;
      }
      if (want !== text) {
        changes.push({ from: mark.from, to: mark.to, insert: want });
        widen = want.length - text.length;
      }
    }
    for (let n = a; n <= b; n++) {
      const ln = doc.line(n);
      // a tab-indented line gives up one tab; a space-indented one gives up as many spaces as the item is nested by (less what a
      // wider marker needs, below its first line)
      const q = quotePrefix(ln.text);
      const rest = ln.text.slice(q);
      if (rest.startsWith('\t')) {
        changes.push({ from: ln.from + q, to: ln.from + q + 1 });
        continue;
      }
      if (ln.text.trim() === '') continue;
      const want = delta - (n > a ? widen : 0);
      const k = Math.min(want, /^ */.exec(rest)![0].length);
      if (k > 0) changes.push({ from: ln.from + q, to: ln.from + q + k });
      else if (want < 0) changes.push({ from: ln.from + q, insert: ' '.repeat(-want) });
    }
  }
  if (!any) return false;
  view.dispatch({ changes, scrollIntoView: true, userEvent: 'delete.dedent', annotations: listOp.of(true) });
  return true;
}

// ---------------------------------------------------------------- moving items

/**
 * Whether lines `a`..`b` are one list item, exactly: line `a` starts an item of its own (it is not glued onto the item above it,
 * or read as code) and the item ends at line `b` (it has not taken the lines after it in as its sub-items).
 */
function isWholeItem(state: EditorState, a: number, b: number): boolean {
  const item = itemOnLine(state, parsed(state), a);
  if (!item) return false;
  const [ia, ib] = lineSpan(state, item);
  return ia === a && ib === b;
}

/**
 * The item on lines `a`..`b` was just moved. Markdown decides its level by its indent: an item more than 3 columns further in than
 * the text of the item above it is glued onto that text, and an item with less indent than the line below it takes that line in
 * as a sub-item. When either happened, find the indent nearest to its own at which it is exactly itself again: at a level of the
 * item above it (under it, or beside it or one of the items it is under). The change of indent in columns; 0 when none is needed,
 * or none works.
 */
function fitDelta(state: EditorState, a: number, b: number): number {
  if (isWholeItem(state, a, b)) return 0;
  const doc = state.doc;
  const text = doc.line(a).text;
  const q = quotePrefix(text);
  const lead = /^[ \t]*/.exec(text.slice(q))![0];
  if (lead.includes('\t')) return 0; // tab-indented lists are left as they are
  const col = q + lead.length;
  let above = a - 1;
  while (above >= 1 && doc.line(above).text.trim() === '') above--;
  const cols = new Set<number>([q]);
  if (above >= 1) {
    for (let it = itemOnLine(state, parsed(state), above); it; it = it.parent) {
      if (it.name !== 'ListItem' || !it.getChild('ListMark')) continue;
      const info = infoOf(state, it);
      cols.add(info.contentCol);
      cols.add(info.markCol);
    }
  }
  // nearest first; of two as near, the shallower
  const order = [...cols].filter((c) => c !== col && c >= q).sort((x, y) => Math.abs(x - col) - Math.abs(y - col) || x - y);
  for (const c of order) {
    const changes: ChangeSpec[] = [];
    for (let n = a; n <= b; n++) pushShift(changes, doc.line(n), c - col);
    if (isWholeItem(state.update({ changes }).state, a, b)) return c - col;
  }
  return 0;
}

/**
 * Alt-Up / Alt-Down: swap the item under the cursor, with its sub-items, with the one above or below it; at the edge of its level
 * it moves past the next line instead. An item that would end up too deep for its new place (so that it would be glued onto the
 * item above it) moves back to the deepest level it can have there.
 */
export const moveListItem =
  (dir: -1 | 1) =>
  (view: EditorView): boolean => {
    const { state } = view;
    const doc = state.doc;
    const sel = state.selection.main;
    const item = itemOnLine(state, parsed(state), doc.lineAt(sel.head).number);
    if (!item) return false; // not in a list: the ordinary line move
    const other = sibling(item, dir);
    const [xa, xb] = lineSpan(state, item);
    // With a neighbour at its own level the item swaps with that one (and its sub-items). At the first or last place of its
    // level it keeps going: it moves past the one line next to it, whatever that line is, and keeps its indent.
    const [ya, yb] = other ? lineSpan(state, other) : dir < 0 ? [xa - 1, xa - 1] : [xb + 1, xb + 1];
    if (ya < 1 || yb > doc.lines) return true; // the top or the bottom of the document
    const x0 = doc.line(xa).from;
    const x1 = doc.line(xb).to;
    const y0 = doc.line(ya).from;
    const y1 = doc.line(yb).to;
    const xText = doc.sliceString(x0, x1);
    const yText = doc.sliceString(y0, y1);
    const newX0 = dir < 0 ? y0 : x0 + yText.length + (y0 - x1);
    const place = (p: number): number => newX0 + Math.max(0, Math.min(xText.length, p - x0));
    const swap = {
      changes: [
        { from: x0, to: x1, insert: yText },
        { from: y0, to: y1, insert: xText },
      ],
      selection: { anchor: place(sel.anchor), head: place(sel.head) },
    };
    const moved = state.update(swap).state;
    const a = moved.doc.lineAt(newX0).number;
    const b = a + (xb - xa);
    const delta = fitDelta(moved, a, b);
    const fit: ChangeSpec[] = [];
    for (let n = a; delta !== 0 && n <= b; n++) pushShift(fit, moved.doc.line(n), delta);
    view.dispatch(
      state.update(swap, {
        changes: fit,
        sequential: true,
        scrollIntoView: true,
        userEvent: 'move.line',
        annotations: listOp.of(true),
      }),
    );
    return true;
  };

// ---------------------------------------------------------------- renumbering

// ---------------------------------------------------------------- hierarchical lists

export interface ListConfig {
  /** Marker style of each nesting level of a hierarchical numbered list, e.g. ["1.", "a.", "i."]; levels beyond repeat. */
  orderedStyles: string[];
  /** The bullet drawn at each level of a hierarchical bulleted list; levels beyond repeat. */
  bulletGlyphs: string[];
  /** Nested lists take the style of their level without asking (otherwise only lists made hierarchical do). */
  hierarchicalDefault: boolean;
}

export const DEFAULT_LIST_CONFIG: ListConfig = { orderedStyles: ['1.', 'a.', 'i.'], bulletGlyphs: ['\u2022', '\u25E6', '\u25AA'], hierarchicalDefault: false };

export const listConfig = Facet.define<Partial<ListConfig>, ListConfig>({
  combine: (values) => {
    const out: ListConfig = { ...DEFAULT_LIST_CONFIG };
    for (const v of values) {
      if (v.orderedStyles?.length) out.orderedStyles = v.orderedStyles;
      if (v.bulletGlyphs?.length) out.bulletGlyphs = v.bulletGlyphs;
      if (v.hierarchicalDefault !== undefined) out.hierarchicalDefault = v.hierarchicalDefault;
    }
    return out;
  },
});

/** The Markdown characters a hierarchical bulleted list cycles through, one per level. */
export const BULLET_CYCLE = ['-', '*', '+'];

/** Number of list items a list sits inside. */
export const listDepth = (list: SyntaxNode): number => {
  let d = 0;
  for (let p = list.parent; p; p = p.parent) if (p.name === 'ListItem') d++;
  return d;
};

/** The outermost list around a node. */
export function rootListOf(node: SyntaxNode): SyntaxNode | null {
  let root: SyntaxNode | null = null;
  for (let p: SyntaxNode | null = node; p; p = p.parent) if (p.name === 'OrderedList' || p.name === 'BulletList') root = p;
  return root;
}

/** Do two markers have the same style (kind, case and the dot or bracket)? */
const sameStyle = (a: Marker, b: Marker): boolean => a.kind === b.kind && a.upper === b.upper && a.delim === b.delim;

/**
 * The style of the numbered list `list` in a hierarchy: the chain of styles (I. A. 1. a. i. 1) a) i) by default) is followed
 * down from the style the outermost numbered list began with, so a list that starts with "1." has "a." under it, and one that
 * starts with "I." has "A.". The outermost list keeps its own style (null: leave it alone); one that is not in the chain
 * starts the chain from its beginning. Bulleted lists in between are not counted.
 */
function orderedStyleOf(state: EditorState, cfg: ListConfig, list: SyntaxNode): Marker | null {
  let level = 0;
  let top: SyntaxNode = list;
  for (let p = list.parent; p; p = p.parent) {
    if (p.name === 'OrderedList') {
      level++;
      top = p;
    }
  }
  const mark = top.getChild('ListItem')?.getChild('ListMark');
  const own = mark ? parseMarker(state.doc.sliceString(mark.from, mark.to)) : null;
  const styles = cfg.orderedStyles.map((s) => parseMarker(s)).filter((m): m is Marker => !!m);
  if (styles.length === 0) return own;
  const at = own ? styles.findIndex((m) => sameStyle(m, own)) : -1;
  if (level === 0) return styles[Math.max(0, at)]!;
  return styles[((at >= 0 ? at : 0) + level) % styles.length]!;
}

/** The outermost numbered list around (or being) `list`. */
function rootOrdered(list: SyntaxNode): SyntaxNode {
  let top = list;
  for (let p = list.parent; p; p = p.parent) if (p.name === 'OrderedList') top = p;
  return top;
}

/** Every list in the tree under (and including) `list`, with its depth. */
function listsIn(list: SyntaxNode): SyntaxNode[] {
  const out: SyntaxNode[] = [list];
  for (const item of list.getChildren('ListItem')) for (const name of ['BulletList', 'OrderedList']) for (const l of item.getChildren(name)) out.push(...listsIn(l));
  return out;
}

/**
 * Does this list tree follow the hierarchy, with at least one nested list that shows it (so that "1." alone, which
 * is both a plain and a hierarchical top level, is not called hierarchical)?
 */
export function isHierarchical(state: EditorState, root: SyntaxNode): boolean {
  const cfg = state.facet(listConfig);
  const lists = listsIn(root);
  let nested = false;
  for (const l of lists) {
    const d = listDepth(l);
    const first = l.getChild('ListItem')?.getChild('ListMark');
    if (!first) return false;
    const text = state.doc.sliceString(first.from, first.to);
    if (l.name === 'BulletList') {
      if (text !== BULLET_CYCLE[d % BULLET_CYCLE.length]) return false;
      if (d > 0 && text !== '-') nested = true;
    } else {
      const mk = parseMarker(text);
      const want = orderedStyleOf(state, cfg, l);
      if (!mk || !want || !sameStyle(mk, want)) return false;
      if (d > 0) {
        const top = orderedStyleOf(state, cfg, rootOrdered(l));
        if (!top || top.kind !== want.kind || top.upper !== want.upper) nested = true;
      }
    }
  }
  return nested;
}

/** Changes that give every list under `root` the marker style of its level. `state` is the document they apply to. */
export function restyleChanges(state: EditorState, root: SyntaxNode, plain = false): ChangeSpec[] {
  const cfg: ListConfig = plain ? { ...state.facet(listConfig), orderedStyles: ['1.'] } : state.facet(listConfig);
  const doc = state.doc;
  const changes: ChangeSpec[] = [];
  const shift = new Map<number, number>();
  const walk = (list: SyntaxNode): void => {
    const depth = listDepth(list);
    const items = list.getChildren('ListItem');
    const firstMark = items[0]?.getChild('ListMark');
    if (list.name === 'OrderedList' && firstMark) {
      const style = orderedStyleOf(state, cfg, list);
      const current = parseMarker(doc.sliceString(firstMark.from, firstMark.to));
      const start = rootOrdered(list) === list && current ? current.value : 1;
      if (style) {
        items.forEach((item, k) => {
          const mark = item.getChild('ListMark');
          if (!mark) return;
          const text = doc.sliceString(mark.from, mark.to);
          const want = formatMarker(style.kind, style.upper, start + k, style.delim);
          if (want === text) return;
          changes.push({ from: mark.from, to: mark.to, insert: want });
          const [a, b] = lineSpan(state, item);
          for (let n = a + 1; n <= b; n++) shift.set(n, (shift.get(n) ?? 0) + want.length - text.length);
        });
      }
    } else if (list.name === 'BulletList') {
      const want = plain ? '-' : BULLET_CYCLE[depth % BULLET_CYCLE.length]!;
      for (const item of items) {
        const mark = item.getChild('ListMark');
        if (mark && doc.sliceString(mark.from, mark.to) !== want) changes.push({ from: mark.from, to: mark.to, insert: want });
      }
    }
    for (const item of items) for (const name of ['BulletList', 'OrderedList']) for (const l of item.getChildren(name)) walk(l);
  };
  walk(root);
  for (const [n, d] of shift) pushShift(changes, doc.line(n), d);
  return changes;
}

/** Give the list tree around the cursor the hierarchy's styles, whatever it is now. */
export function makeHierarchical(view: EditorView, plain = false): boolean {
  const { state } = view;
  const item = itemOnLine(state, parsed(state), state.doc.lineAt(state.selection.main.head).number);
  const root = item ? rootListOf(item) : null;
  if (!root) return false;
  const changes = restyleChanges(state, root, plain);
  if (changes.length > 0) view.dispatch({ changes, userEvent: 'input.format', annotations: [listOp.of(true), styled.of(true)] });
  return true;
}

const depthOf = (list: SyntaxNode): number => {
  let d = 0;
  for (let p = list.parent; p; p = p.parent) if (p.name === 'ListItem') d++;
  return d;
};

/** Did the edit touch the structure of a list (lines added or removed, or the indent or marker at the start of a line)? */
function touchesStructure(tr: Transaction): boolean {
  const old = tr.startState.doc;
  let hit = false;
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    if (hit) return;
    if (inserted.lines > 1 || old.sliceString(fromA, toA).includes('\n')) {
      hit = true;
      return;
    }
    const line = old.lineAt(fromA);
    const prefix = /^\s*(?:[-*+]|\d{1,9}[.)]|[A-Za-z]{1,8}[.)])?\s*/.exec(line.text)![0].length;
    if (fromA - line.from <= prefix) hit = true;
  });
  return hit;
}

/**
 * The Markdown extension's own Enter and Backspace renumber a list but leave what is under an item where it was, so
 * when a number gains or loses a digit (9 to 10) the sub-items fall out of their item. This moves them along.
 * The changes are for the document the transaction produced.
 */
function widthFixes(tr: Transaction): ChangeSpec[] {
  const old = tr.startState;
  const oldTree = parsed(old);
  const doc = tr.state.doc;
  const plain = (text: string): string => text.replace(/^\s*(?:(?:\d{1,9}|[A-Za-z]{1,8})([.)])|[-*+])?\s*/, '$1 ');
  const shift = new Map<number, number>();
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    const line = old.doc.lineAt(fromA);
    const m = /^([ \t]*)(\d{1,9}|[A-Za-z]{1,8})[.)]/.exec(line.text);
    if (!m) return;
    const d0 = line.from + m[1]!.length;
    let delta: number;
    if (inserted.lines > 1) {
      // Enter at the start of an item's text: its text moves to a new line under a new marker, which may be wider (\"I.\" to \"II.\"),
      // and what is under the item has to move with the text
      const prefix = /^[ \t]*(?:\d{1,9}|[A-Za-z]{1,8})[.)][ \t]*/.exec(line.text)![0].length;
      if (fromA !== toA || fromA - line.from > prefix || fromA - line.from < m[0].length) return;
      const text0 = tr.changes.mapPos(line.from + prefix, 1);
      const nowLine = doc.lineAt(text0);
      delta = text0 - nowLine.from - prefix;
    } else {
      if (fromA < d0 || toA > d0 + m[2]!.length) return; // not a change of the number itself
      delta = inserted.length - (toA - fromA);
    }
    if (delta === 0) return;
    let item: SyntaxNode | null = oldTree.resolveInner(d0, 1);
    while (item && item.name !== 'ListItem') item = item.parent;
    if (!item || item.from !== d0) return;
    const [a, b] = lineSpan(old, item);
    for (let n = a + 1; n <= b; n++) {
      const was = old.doc.line(n);
      if (was.text.trim() === '') continue;
      const now = doc.lineAt(tr.changes.mapPos(was.from, 1));
      if (plain(now.text) !== plain(was.text)) continue; // the line itself was edited: leave it
      shift.set(now.number, (shift.get(now.number) ?? 0) + delta);
    }
  });
  const out: ChangeSpec[] = [];
  for (const [n, d] of shift) pushShift(out, doc.line(n), d);
  return out;
}

/** The changes that put the numbered lists around an edit in order. `state` is the document after `changes`. */
function renumberChanges(oldState: EditorState, state: EditorState, changes_: ChangeSet, command: boolean): ChangeSpec[] {
  const doc: Text = state.doc;
  let lo = doc.length;
  let hi = 0;
  changes_.iterChangedRanges((_a, _b, fromB, toB) => {
    lo = Math.min(lo, fromB);
    hi = Math.max(hi, toB);
  });
  if (lo > hi) return [];
  // the changed lines and one more on each side (an item that left a list leaves its neighbours to be numbered again)
  const from = doc.line(Math.max(1, doc.lineAt(lo).number - 1)).from;
  const to = doc.line(Math.min(doc.lines, doc.lineAt(hi).number + 1)).to;

  const tree = parsed(state);
  const oldTree = parsed(oldState);
  const back = changes_.invertedDesc;

  const lists: SyntaxNode[] = [];
  tree.iterate({
    from,
    to,
    enter: (n) => {
      if (n.name === 'OrderedList' || n.name === 'BulletList') lists.push(n.node);
    },
  });

  const markerOf = (st: EditorState, item: SyntaxNode, hint?: Marker['kind']): Marker | null => {
    const mark = item.getChild('ListMark');
    return mark ? parseMarker(st.doc.sliceString(mark.from, mark.to), hint) : null;
  };
  const numberOf = (st: EditorState, item: SyntaxNode, hint?: Marker['kind']): number => markerOf(st, item, hint)?.value ?? NaN;

  /** What number a list starts at: the one it had, unless a person typed a new one. */
  const startOf = (list: SyntaxNode, first: SyntaxNode): number => {
    const own = numberOf(state, first);
    const oldPos = back.mapPos(first.from, 1);
    let oldList: SyntaxNode | null = oldTree.resolveInner(oldPos, 1);
    while (oldList && oldList.name !== 'OrderedList') oldList = oldList.parent;
    if (!oldList) return own; // a new list: as typed
    if (depthOf(oldList) !== depthOf(list)) return 1; // moved to another level: a new list there
    const oldFirst = oldList.getChild('ListItem')!;
    const oldMark = oldFirst.getChild('ListMark')!;
    if (!command && oldFirst.from === oldPos && changes_.touchesRange(oldMark.from, oldMark.to)) return own; // the number was edited
    const was = numberOf(oldState, oldFirst);
    return Number.isFinite(was) ? was : own;
  };

  const changes: ChangeSpec[] = [];
  const shift = new Map<number, number>(); // line number -> columns its leading space has to change by
  const seen = new Set<number>();
  for (const list of lists) {
    if (seen.has(list.from)) continue;
    seen.add(list.from);
    const items = list.getChildren('ListItem');
    if (items.length === 0) continue;
    if (list.name === 'BulletList') {
      alignSiblings(state, items, shift);
      continue;
    }
    const start = startOf(list, items[0]!);
    if (!Number.isFinite(start)) continue;
    const firstMarker = markerOf(state, items[0]!);
    if (!firstMarker) continue;
    items.forEach((item, k) => {
      const mark = item.getChild('ListMark');
      if (!mark) return;
      const text = doc.sliceString(mark.from, mark.to);
      const want = formatMarker(firstMarker.kind, firstMarker.upper, start + k, text.slice(-1) as '.' | ')');
      if (want === text) return;
      changes.push({ from: mark.from, to: mark.to, insert: want });
      const delta = want.length - text.length;
      // the text of the item moves with its marker, so what is under it has to keep up with it
      const [a, b] = lineSpan(state, item);
      for (let n = a + 1; n <= b; n++) shift.set(n, (shift.get(n) ?? 0) + delta);
    });
    alignSiblings(state, items, shift);
  }
  for (const [n, d] of shift) pushShift(changes, doc.line(n), d);
  return changes;
}

/**
 * The items of one list start in the same column. Moving an item that has sub-items leaves those where they were, and when
 * the item's marker gets narrower or wider (\"III.\" to \"B.\") they no longer line up under it: they are now its neighbours,
 * but a few columns further in, which is what made the saved file look wrong. Lines are moved (with what is under them) to
 * the column of the first item. Tab-indented lists are left alone.
 */
function alignSiblings(state: EditorState, items: SyntaxNode[], shift: Map<number, number>): void {
  if (items.length < 2) return;
  const doc = state.doc;
  const colOf = (item: SyntaxNode): number | null => {
    const line = doc.lineAt(item.from);
    const own = /^[ \t]*/.exec(line.text.slice(quotePrefix(line.text)))![0];
    return own.includes('\t') ? null : infoOf(state, item).markCol;
  };
  const want = colOf(items[0]!);
  if (want === null) return;
  for (const item of items.slice(1)) {
    const col = colOf(item);
    if (col === null || col === want) continue;
    const [a, b] = lineSpan(state, item);
    for (let n = a; n <= b; n++) shift.set(n, (shift.get(n) ?? 0) + want - col);
  }
}

const renumbering: Extension = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged) return tr;
  const event = tr.annotation(Transaction.userEvent);
  // only what a person does (typing, deleting, the list commands): never undo and redo, nor changes that arrive from disk
  if (!event || /^(undo|redo)/.test(event)) return tr;
  const command = tr.annotation(listOp) === true;
  if (!command && !touchesStructure(tr)) return tr;
  // first put right what the Markdown extension's own renumbering left behind, then number the lists
  const fixes = command ? [] : widthFixes(tr);
  let state = tr.state;
  let changes = tr.changes;
  if (fixes.length > 0) {
    const set = ChangeSet.of(fixes, state.doc.length);
    state = state.update({ changes: set, filter: false }).state;
    changes = changes.compose(set);
  }
  const numbers = renumberChanges(tr.startState, state, changes, command);
  // a hierarchical list keeps the style of each level when items move between levels
  let styles: ChangeSpec[] = [];
  const cfg = tr.startState.facet(listConfig);
  const headOld = tr.startState.selection.main.head;
  const itemOld = itemOnLine(tr.startState, parsed(tr.startState), tr.startState.doc.lineAt(headOld).number);
  const rootOld = itemOld ? rootListOf(itemOld) : null;
  if (command && tr.annotation(styled) !== true && (cfg.hierarchicalDefault || (rootOld && isHierarchical(tr.startState, rootOld)))) {
    let after = state;
    if (numbers.length > 0) after = state.update({ changes: ChangeSet.of(numbers, state.doc.length), filter: false }).state;
    const head = after.selection.main.head;
    const itemNew = itemOnLine(after, parsed(after), after.doc.lineAt(head).number);
    const rootNew = itemNew ? rootListOf(itemNew) : null;
    if (rootNew) styles = restyleChanges(after, rootNew);
  }
  if (fixes.length === 0 && numbers.length === 0 && styles.length === 0) return tr;
  return [tr, ...(fixes.length > 0 ? [{ changes: fixes, sequential: true }] : []), ...(numbers.length > 0 ? [{ changes: numbers, sequential: true }] : []), ...(styles.length > 0 ? [{ changes: styles, sequential: true }] : [])];
});

/**
 * Enter in a lettered or Roman list: the stock command only counts numbers, so this one continues "a." with "b."
 * and "iv." with "v.". An empty item ends the list. Numbered and bulleted lists are left to the stock command.
 */
export function continueLetteredItem(view: EditorView): boolean {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty) return false;
  const line = state.doc.lineAt(sel.head);
  const m = /^([ \t]*)((?:[A-Za-z]{1,8}|\d{1,9})[.)])([ \t]+)(.*)$/.exec(line.text);
  if (!m) return false;
  const item = itemOnLine(state, parsed(state), line.number);
  if (!item || item.parent?.name !== 'OrderedList') return false;
  const first = item.parent.getChild('ListItem')!.getChild('ListMark')!;
  const hint = parseMarker(state.doc.sliceString(first.from, first.to))?.kind;
  const mk = parseMarker(m[2]!, hint);
  if (!mk) return false;
  // a numbered item is left to the stock command, unless an item it is under has a lettered or Roman marker (the stock command
  // copies the markers of all the levels and counts the wrong one: an "I." list went on with "II." at the left edge)
  if (mk.kind === 'num') {
    let lettered = false;
    for (let p = item.parent.parent; p && !lettered; p = p.parent) {
      const pm = p.name === 'ListItem' ? p.getChild('ListMark') : null;
      if (pm && p.parent?.name === 'OrderedList') {
        const first2 = p.parent.getChild('ListItem')?.getChild('ListMark');
        const k = parseMarker(state.doc.sliceString(pm.from, pm.to), first2 ? parseMarker(state.doc.sliceString(first2.from, first2.to))?.kind : undefined);
        if (k && k.kind !== 'num') lettered = true;
      }
    }
    if (!lettered) return false;
  }
  const textStart = line.from + m[1]!.length + m[2]!.length + m[3]!.length;
  if (sel.head < textStart) return false;
  if (m[4]!.trim() === '') {
    // empty item: take the marker away and leave the list
    view.dispatch({ changes: { from: line.from, to: line.to, insert: m[1]! }, selection: { anchor: line.from + m[1]!.length }, userEvent: 'delete.dedent', annotations: listOp.of(true) });
    return true;
  }
  const next = `${m[1]}${formatMarker(mk.kind, mk.upper, mk.value + 1, mk.delim)}${m[3]}`;
  view.dispatch({
    changes: { from: sel.head, insert: `\n${next}` },
    selection: { anchor: sel.head + 1 + next.length },
    scrollIntoView: true,
    userEvent: 'input',
  });
  return true;
}

/**
 * Backspace at the start of an item's text (right after its marker, and its task box if it has one) takes the marker away but
 * leaves spaces as wide, so the cursor and the text stay where they are: the line is more of the item above (a paragraph, a
 * block, a list of its own under it). Backspace in the spaces in front of a line's text in a list then takes them back one
 * step at a time, to the text of the item further out, its marker, and so on to the left edge.
 */
const backspaceOutOfItem: Command = (view) => {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty) return false;
  const line = state.doc.lineAt(sel.head);
  const at = sel.head - line.from;
  const tree = parsed(state);
  const textAt = itemTextStart(state, line.number);
  if (textAt !== null) {
    const item = itemOnLine(state, tree, line.number)!;
    const mark = item.getChild('ListMark')!;
    const markAt = mark.from - line.from;
    // at the start of the item's text (or in the spaces between the marker and it)
    if (at > markAt && at <= textAt && at >= mark.to - line.from) {
      const lead = line.text.slice(0, markAt);
      const col = countColumn(line.text.slice(0, textAt), 4);
      const keep = countColumn(lead, 4);
      const insert = ' '.repeat(col - keep);
      view.dispatch({
        changes: { from: mark.from, to: line.from + textAt, insert },
        selection: { anchor: mark.from + insert.length }, // where the text starts, as before
        userEvent: 'delete.backward',
      });
      return true;
    }
    return false;
  }
  // in the spaces in front of a line's text (or of nothing)
  const before = line.text.slice(0, at);
  if (at === 0 || !/^[ \t]+$/.test(before)) return false;
  const col = countColumn(before, 4);
  // the places to step back to: where the items this line is under have their text and their markers
  let above: { from: number; text: string } | null = null;
  for (let k = line.number - 1; k >= Math.max(1, line.number - 200) && !above; k--) {
    const l = state.doc.line(k);
    if (l.text.trim() !== '') above = l;
  }
  if (!above) return false;
  const stops: number[] = [];
  const lead = /^[ \t]*/.exec(above.text)![0].length;
  for (let x: SyntaxNode | null = tree.resolveInner(above.from + lead, 1); x; x = x.parent) {
    if (x.name !== 'ListItem') continue;
    const m = x.getChild('ListMark');
    if (!m) continue;
    const ml = state.doc.lineAt(m.from);
    const markCol = countColumn(ml.text.slice(0, m.from - ml.from), 4);
    let e = m.to;
    while (e < ml.to && state.doc.sliceString(e, e + 1) === ' ') e++;
    const textCol = e === m.to ? markCol + (m.to - m.from) + 1 : Math.min(markCol + (e - m.from), markCol + (m.to - m.from) + 4);
    stops.push(textCol, markCol);
  }
  if (stops.length === 0) return false;
  const to = Math.max(0, ...stops.filter((c) => c < col));
  // keep the spaces and tabs up to that column, and spaces for what a tab would overshoot
  let k = 0;
  let c = 0;
  while (k < before.length) {
    const w = before[k] === '\t' ? 4 - (c % 4) : 1;
    if (c + w > to) break;
    c += w;
    k++;
  }
  const insert = ' '.repeat(to - c);
  view.dispatch({ changes: { from: line.from + k, to: sel.head, insert }, selection: { anchor: line.from + k + insert.length }, userEvent: 'delete.backward' });
  return true;
};

/** Offset of the text of a list item's first line (after the marker and the task box), or null if `lineNumber` does not start an item. */
function itemTextStart(state: EditorState, lineNumber: number): number | null {
  const item = itemOnLine(state, parsed(state), lineNumber);
  const line = state.doc.line(lineNumber);
  const mark = item?.getChild('ListMark');
  if (!item || !mark || state.doc.lineAt(mark.from).number !== lineNumber) return null;
  const skip = (pos: number): number => {
    let e = pos;
    while (e < line.to && /[ \t]/.test(state.doc.sliceString(e, e + 1))) e++;
    return e;
  };
  let end = skip(mark.to);
  const task = item.getChild('Task')?.getChild('TaskMarker');
  if (task && task.from >= mark.to && task.to <= line.to) end = skip(task.to);
  return end - line.from;
}

/**
 * Up and Down from the very start of an item's text go to the start of the text of the item above or below, not to
 * the nearest screen position (which, with the marker drawn as a bullet, is in front of that item's marker).
 */
const verticalFromItemStart = (dir: -1 | 1, extend: boolean): Command => (view) => {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty && !extend) return false;
  const line = state.doc.lineAt(sel.head);
  const mine = itemTextStart(state, line.number);
  if (mine === null || sel.head - line.from !== mine) return false;
  const n = line.number + dir;
  if (n < 1 || n > state.doc.lines) return false;
  const theirs = itemTextStart(state, n);
  if (theirs === null) return false;
  const pos = state.doc.line(n).from + theirs;
  view.dispatch({ selection: extend ? EditorSelection.range(sel.anchor, pos) : EditorSelection.cursor(pos), scrollIntoView: true, userEvent: 'select' });
  return true;
};

// ---------------------------------------------------------------- Tab in a code block of a list item

/**
 * The fenced block whose text (the lines after its opening fence, the closing one included) holds every line of the selection,
 * or null. The opening fence line belongs to the item: Tab there moves the item, block and all.
 */
function fenceHolding(state: EditorState): SyntaxNode | null {
  const tree = parsed(state);
  const doc = state.doc;
  let found: SyntaxNode | null = null;
  for (const r of state.selection.ranges) {
    const a = doc.lineAt(r.from).number;
    let b = doc.lineAt(r.to).number;
    if (r.to > r.from && doc.lineAt(r.to).from === r.to && b > a) b--;
    // the fence around the first line with something on it
    let fence: SyntaxNode | null = null;
    for (let n = a; n <= b && !fence; n++) {
      const ln = doc.line(n);
      const lead = /^\s*/.exec(ln.text)![0].length;
      if (lead === ln.length) continue;
      for (let x: SyntaxNode | null = tree.resolveInner(ln.from + lead, 1); x; x = x.parent) if (x.name === 'FencedCode') { fence = x; break; }
      if (!fence) return null;
    }
    if (!fence) return null;
    const open = doc.lineAt(fence.from).number;
    const close = doc.lineAt(Math.max(fence.from, fence.to - 1)).number;
    if (a <= open || b > close) return null;
    if (found && found.from !== fence.from) return null;
    found = fence;
  }
  return found;
}

/**
 * Tab / Shift-Tab with the cursor in the text of a fenced block inside a list item: the selected lines of the block move by one
 * indent step, and the item stays where it is. Shift-Tab stops at the block's own indent, so no line leaves the item.
 * False (the list's Tab goes on) anywhere else.
 */
const codeBlockTab =
  (dir: 1 | -1): Command =>
  (view) => {
    const { state } = view;
    const fence = fenceHolding(state);
    if (!fence || listBlockIndent(state, state.doc.lineAt(fence.from).number) === null) return false;
    const doc = state.doc;
    const unit = Math.max(1, getIndentUnit(state));
    const floor = fence.from - doc.lineAt(fence.from).from; // the column of the fence: the block's own indent in the item
    const lines = new Set<number>();
    for (const r of state.selection.ranges) {
      const a = doc.lineAt(r.from).number;
      let b = doc.lineAt(r.to).number;
      if (r.to > r.from && doc.lineAt(r.to).from === r.to && b > a) b--;
      for (let n = a; n <= b; n++) lines.add(n);
    }
    const changes: ChangeSpec[] = [];
    for (const n of lines) {
      const ln = doc.line(n);
      const lead = /^ */.exec(ln.text)![0].length;
      if (dir > 0) {
        if (ln.text.trim() !== '') changes.push({ from: ln.from, insert: ' '.repeat(unit) });
      } else {
        const take = Math.max(0, Math.min(unit, lead - floor));
        if (take > 0) changes.push({ from: ln.from + lead - take, to: ln.from + lead });
      }
    }
    if (changes.length) view.dispatch({ changes, userEvent: dir > 0 ? 'input.indent' : 'delete.dedent', scrollIntoView: true });
    // nothing to move (Shift-Tab at the block's indent): the key is still taken, so the item does not move instead
    return true;
  };

/**
 * Tab with the cursor on the opening fence of a code block or diagram that comes right after a list item but is not in it (its
 * fence is not indented as far as the item's text, as happens when one is pasted): the whole block moves into the item, every
 * line indented to the item's text and keeping its place relative to the others. False anywhere else.
 */
export const fenceIntoItem: Command = (view) => {
  const { state } = view;
  if (state.selection.ranges.length !== 1) return false;
  const doc = state.doc;
  const line = doc.lineAt(state.selection.main.head);
  if (state.selection.main.from < line.from) return false;
  const lead = /^\s*/.exec(line.text)![0].length;
  if (!/^(`{3,}|~{3,})/.test(line.text.slice(lead))) return false;
  let fence: SyntaxNode | null = null;
  for (let n: SyntaxNode | null = parsed(state).resolveInner(line.from + lead, 1); n; n = n.parent) if (n.name === 'FencedCode') { fence = n; break; }
  if (!fence || doc.lineAt(fence.from).number !== line.number) return false;
  // already in a list item: Tab moves the item as usual
  for (let n = fence.parent; n; n = n.parent) if (n.name === 'ListItem') return false;
  // the item right above it, with nothing but blank lines between
  let above: SyntaxNode | null = null;
  for (let n = line.number - 1; n >= 1; n--) {
    if (doc.line(n).text.trim() === '') continue;
    above = itemOnLine(state, parsed(state), n);
    break;
  }
  if (!above || quotePrefix(doc.lineAt(above.from).text) !== 0 || !above.getChild('ListMark')) return false;
  const col = infoOf(state, above).contentCol;
  const last = doc.lineAt(Math.max(fence.from, fence.to - 1)).number;
  const indentOf = (t: string): number => /^\s*/.exec(t.replace(/\t/g, '    '))![0].length;
  let least = Infinity;
  for (let n = line.number; n <= last; n++) if (doc.line(n).text.trim() !== '') least = Math.min(least, indentOf(doc.line(n).text));
  const delta = col - least;
  const changes: ChangeSpec[] = [];
  for (let n = line.number; n <= last; n++) {
    const ln = doc.line(n);
    if (ln.text.trim() === '') continue;
    const own = /^\s*/.exec(ln.text)![0];
    const isFence = n === line.number || (n === last && /^(`{3,}|~{3,})\s*$/.test(ln.text.trim()));
    // the fences line up with the item's text; the lines between keep their place relative to each other
    const want = isFence ? col : Math.max(col, indentOf(ln.text) + delta);
    if (want !== own.length || own.includes('\t')) changes.push({ from: ln.from, to: ln.from + own.length, insert: ' '.repeat(want) });
  }
  changes.push(...followingListInto(state, last, above, col));
  if (changes.length) view.dispatch({ changes, userEvent: 'input.indent', scrollIntoView: true, annotations: listOp.of(true) });
  return true;
};

/**
 * Tab with the cursor on the opening fence of a `::: name` block that comes right after a list item but whose fence is not
 * indented past the item's marker, so that it breaks the list (even when its text is indented): the block moves into the item,
 * its fences at the item's text and its lines at least that far in, keeping their places relative to each other.
 */
export const divFenceIntoItem: Command = (view) => {
  const { state } = view;
  if (state.selection.ranges.length !== 1) return false;
  const doc = state.doc;
  const line = doc.lineAt(state.selection.main.head);
  const all = divLinesOf(doc);
  const at = all.findIndex((d) => d.line === line.number);
  const open = all[at];
  if (!open || open.kind !== 'open' || open.depth !== 1 || open.item === null || open.owned) return false;
  // its closing fence: where the block's depth ends
  let last = doc.lines;
  for (let k = at + 1; k < all.length; k++) {
    const d = all[k]!;
    if (d.kind === 'close' && d.depth - (d.closes ?? 1) < 1) {
      last = d.line;
      break;
    }
  }
  let above: SyntaxNode | null = null;
  for (let n = line.number - 1; n >= 1; n--) {
    if (doc.line(n).text.trim() === '') continue;
    above = itemOnLine(state, parsed(state), n);
    break;
  }
  if (!above || quotePrefix(doc.lineAt(above.from).text) !== 0 || !above.getChild('ListMark')) return false;
  const col = infoOf(state, above).contentCol;
  const indentOf = (t: string): number => /^\s*/.exec(t.replace(/\t/g, '    '))![0].length;
  let least = Infinity;
  for (let n = line.number + 1; n < last; n++) if (doc.line(n).text.trim() !== '') least = Math.min(least, indentOf(doc.line(n).text));
  const delta = least === Infinity ? 0 : Math.max(0, col - least);
  const changes: ChangeSpec[] = [];
  for (let n = line.number; n <= last; n++) {
    const ln = doc.line(n);
    if (ln.text.trim() === '') continue;
    const own = /^\s*/.exec(ln.text)![0];
    const want = n === line.number || (n === last && /^:{3,}(?:[ \t]+:{3,})*\s*$/.test(ln.text.trim())) ? col : indentOf(ln.text) + delta;
    if (want !== own.length || own.includes('\t')) changes.push({ from: ln.from, to: ln.from + own.length, insert: ' '.repeat(want) });
  }
  changes.push(...followingListInto(state, last, above, col));
  if (changes.length) view.dispatch({ changes, userEvent: 'input.indent', scrollIntoView: true, annotations: listOp.of(true) });
  return true;
};

/** What kind of marker an item has: the bullet, or the kind of numbering (`1.`, `a)`, `IV.` are each their own). */
function markerStyle(text: string): string {
  if (/^[-*+]$/.test(text)) return text;
  const mk = parseMarker(text);
  return mk ? `${mk.kind}${mk.upper ? 'U' : ''}${mk.delim}` : text;
}

/**
 * A list right after a block that is moving into the item above it (`item`), with another kind of marker than the item's
 * (`a.` after `8.`): it was under the item too, and goes in with the block. Left where it is, it would join the item's own list
 * once the block is in, and be numbered along with it (`a.` becoming `9.`). Nothing for a list of the item's own kind (the
 * next item, `9.`), or when no list follows.
 */
function followingListInto(state: EditorState, lastLine: number, item: SyntaxNode, col: number): ChangeSpec[] {
  const doc = state.doc;
  let n = lastLine + 1;
  while (n <= doc.lines && doc.line(n).text.trim() === '') n++;
  if (n > doc.lines) return [];
  const ln = doc.line(n);
  const lead = /^ */.exec(ln.text)![0].length;
  if (lead >= col) return [];
  const own = item.getChild('ListMark');
  let list: SyntaxNode | null = null;
  for (let x: SyntaxNode | null = parsed(state).resolveInner(ln.from + lead, 1); x; x = x.parent) {
    if ((x.name === 'OrderedList' || x.name === 'BulletList') && doc.lineAt(x.from).number === n) list = x;
  }
  const mark = list?.firstChild?.getChild('ListMark');
  if (!list || !mark || !own) return [];
  if (markerStyle(doc.sliceString(mark.from, mark.to)) === markerStyle(doc.sliceString(own.from, own.to))) return [];
  // lettered and Roman markers reach the parser as numbers, so `a. b. c. 9. 10.` is one list to it: only the items with the
  // first one's kind of marker move, up to the first that has another (`9.` is the item's own list going on)
  const style = markerStyle(doc.sliceString(mark.from, mark.to));
  let end = list.from;
  for (let it = list.firstChild; it; it = it.nextSibling) {
    if (it.name !== 'ListItem') continue;
    const m = it.getChild('ListMark');
    if (!m || markerStyle(doc.sliceString(m.from, m.to)) !== style) break;
    end = it.to;
  }
  const shift = ' '.repeat(col - lead);
  const out: ChangeSpec[] = [];
  for (let k = n; k <= doc.lineAt(Math.max(list.from, end - 1)).number; k++) {
    const l = doc.line(k);
    if (l.text.trim() !== '') out.push({ from: l.from, insert: shift });
  }
  return out;
}

/**
 * Enter in an item indented with tabs: the stock command goes on with spaces (as wide), which mixes the two in one list. This
 * runs it and gives the new line the tabs back.
 */
const continueTabbedItem: Command = (view) => {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty || state.selection.ranges.length > 1) return false;
  const line = state.doc.lineAt(sel.head);
  const q = quotePrefix(line.text);
  if (!/^[ \t]*\t/.test(line.text.slice(q)) || !itemOnLine(state, parsed(state), line.number)) return false;
  if (!insertNewlineContinueMarkup(view)) return false;
  const now = view.state;
  const nl = now.doc.lineAt(now.selection.main.head);
  if (nl.number === line.number) return true;
  const nq = quotePrefix(nl.text);
  const lead = /^[ \t]*/.exec(nl.text.slice(nq))![0];
  if (lead.includes('\t') || lead.length < 4) return true;
  const w = countColumn(lead, 4);
  const tabs = '\t'.repeat(Math.floor(w / 4)) + ' '.repeat(w % 4);
  view.dispatch({ changes: { from: nl.from + nq, to: nl.from + nq + lead.length, insert: tabs }, selection: { anchor: now.selection.main.head - lead.length + tabs.length }, annotations: Transaction.addToHistory.of(true) });
  return true;
};

/** The list keys and the renumbering; goes in front of the default keymap. */
export function listSupport(): Extension {
  return [
    renumbering,
    Prec.high(
      keymap.of([
        { key: 'Backspace', run: backspaceOutOfItem },
        { key: 'Enter', run: continueLetteredItem },
        { key: 'Enter', run: continueTabbedItem },
        // in the text of a code block or diagram inside an item, Tab indents its lines; elsewhere it moves the item
        { key: 'Tab', run: codeBlockTab(1), shift: codeBlockTab(-1) },
        // on the opening fence of a block just under an item but not in it, Tab moves the block into the item
        { key: 'Tab', run: fenceIntoItem },
        { key: 'Tab', run: divFenceIntoItem },
        { key: 'Tab', run: indentListItems, shift: outdentListItems },
        { key: 'ArrowUp', run: verticalFromItemStart(-1, false), shift: verticalFromItemStart(-1, true) },
        { key: 'ArrowDown', run: verticalFromItemStart(1, false), shift: verticalFromItemStart(1, true) },
        { key: 'Alt-ArrowUp', run: moveListItem(-1) },
        { key: 'Alt-ArrowDown', run: moveListItem(1) },
      ]),
    ),
  ];
}
