import { syntaxTree } from '@codemirror/language';
import type { EditorState, Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { formatMarker, parseMarker } from './listMarkers';
import { listBlockIndent } from './lists';

/**
 * Pasting into a list takes on the list. Text copied with its Markdown marker (`- item`, `1. item`, `> quote`,
 * `# Heading`, `- [ ] task`) and pasted into a bulleted, numbered or task list item loses that first marker, so it becomes
 * the item's text instead of a second marker after the item's own. When several list lines are pasted, the others take
 * the kind of list they land in (bullets, numbers or tasks), keeping their nesting. Anywhere else (a paragraph, a block
 * quote, a heading, code) text is pasted as it is, so a list pasted into a block quote stays a list.
 */

/** a list item's line, up to where its text starts: indent, marker, and checkbox */
const ITEM_LINE = /^(\s*)((?:[-*+]|\d+[.)]|[A-Za-z]{1,8}[.)]))\s+(\[[ xX]\]\s+)?/;
/** the same for pasted text, where only bullets and numbers count as list markers (`A. Smith` is a sentence) */
const PASTED_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/;
/** a pasted line that is an item of any kind: bullets, numbers, letters and Roman numerals (these only in a pasted list, see below) */
const ANY_ITEM = /^(\s*)([-*+]|\d+[.)]|[A-Za-z]{1,8}[.)])\s+(\[[ xX]\]\s+)?/;
/** the marker of other blocks at the start of pasted text: a block quote or a heading */
const PASTED_BLOCK = /^(\s*)(?:>+\s?|#{1,6}\s+)/;

const inCode = (state: EditorState, pos: number): boolean => {
  for (let n = syntaxTree(state).resolveInner(pos, -1); n; n = n.parent as typeof n) {
    if (n.name === 'FencedCode' || n.name === 'CodeBlock') return true;
    if (!n.parent) break;
  }
  return false;
};

/** The pasted text as it should go into the list item at the cursor; the text itself when it should not change. */
export function listPasteText(state: EditorState, text: string): string {
  if (state.selection.ranges.length !== 1) return text;
  const sel = state.selection.main;
  const line = state.doc.lineAt(sel.from);
  const target = ITEM_LINE.exec(line.text);
  // the cursor has to be in the item's text (after its marker)
  if (!target || sel.from < line.from + target[0].length || inCode(state, sel.from)) return text;
  const lines = text.split('\n');
  const first = lines[0] ?? '';
  // `A. Smith went home` is a sentence; but a first line with a lettered or Roman marker that has list lines after it is a list
  const firstAny = ANY_ITEM.exec(first);
  const listy = !!firstAny && /^[A-Za-z]/.test(firstAny[2]!) && lines.slice(1).some((l) => ANY_ITEM.test(l));
  const asItem = PASTED_ITEM.exec(first) ?? (listy ? firstAny : null);
  const asBlock = asItem ? null : PASTED_BLOCK.exec(first);
  if (!asItem && !asBlock) return text;
  const out = [first.slice((asItem ?? asBlock)![0].length)];

  // the kind of list it lands in: what the other pasted items should become
  const targetIndent = target[1]!;
  const marker = target[2]!;
  const task = target[3] !== undefined;
  const ordered = /^[\dA-Za-z]/.test(marker);
  const delim = ordered ? marker.slice(-1) : '';
  const tmk = ordered ? parseMarker(marker) : null;
  let n = tmk ? tmk.value : 0;
  const baseIndent = (asItem ? asItem[1]! : '').length;
  // a numbered item pasted into a numbered item: what is under it keeps its markers and its levels, and moves by the difference
  // in the width of the two first markers (the text of "II. " starts further in than that of "I. ")
  const srcOrdered = !!asItem && /^[\dA-Za-z]/.test(asItem[2]!);
  const shift = ordered && srcOrdered ? marker.length + 1 - (asItem![0].length - asItem![1]!.length - (asItem![3]?.length ?? 0)) : 0;
  for (const l of lines.slice(1)) {
    const m = (asItem && (srcOrdered || listy) ? ANY_ITEM : PASTED_ITEM).exec(l);
    if (!m) {
      // a continuation line of an item moves with the items
      out.push(shift !== 0 && /^\s+\S/.test(l) ? ' '.repeat(Math.max(0, /^\s*/.exec(l)![0].length + shift)) + l.trimStart() : l);
      continue;
    }
    const rel = Math.max(0, m[1]!.length - baseIndent);
    const own = /^[\dA-Za-z]/.test(m[2]!);
    if (ordered && own && srcOrdered && rel > 0) {
      // a lower level of a pasted numbered list keeps its own marker
      out.push(`${' '.repeat(Math.max(0, targetIndent.length + rel + shift))}${m[2]} ${task ? '[ ] ' : ''}${l.slice(m[0].length)}`);
      continue;
    }
    const indent = targetIndent + ' '.repeat(rel);
    // only items of the same level as the one pasted get numbered along; deeper ones are bulleted or numbered from 1
    const mark = ordered ? (tmk && rel === 0 ? formatMarker(tmk.kind, tmk.upper, ++n, tmk.delim) : `1${delim}`) : marker.length === 1 ? marker : '-';
    out.push(`${indent}${mark} ${task ? '[ ] ' : ''}${l.slice(m[0].length)}`);
  }
  return out.join('\n');
}

const FENCE = /^(\s*)(`{3,}|~{3,})/;

/**
 * The lines of a pasted text lined up the way they relate: the indent they all share taken off, and each fenced block's fences
 * brought back to the indent of its least indented line (copied from somewhere else, a fence is often further in than its text).
 */
function alignBlocks(lines: string[]): string[] {
  const indent = (l: string): number => /^\s*/.exec(l)![0].length;
  const filled = lines.filter((l) => l.trim() !== '');
  const common = filled.length ? Math.min(...filled.map(indent)) : 0;
  const out = lines.map((l) => (l.trim() === '' ? '' : l.slice(common)));
  for (let i = 0; i < out.length; i++) {
    const open = FENCE.exec(out[i]!);
    if (!open) continue;
    const mark = open[2]!;
    let close = out.length;
    for (let j = i + 1; j < out.length; j++) {
      const m = FENCE.exec(out[j]!);
      if (m && m[2]![0] === mark[0] && m[2]!.length >= mark.length && out[j]!.trim() === m[2]) {
        close = j;
        break;
      }
    }
    const body = out.slice(i, Math.min(close + 1, out.length)).filter((l) => l.trim() !== '');
    const least = Math.min(...body.map(indent));
    for (const k of [i, close]) if (k < out.length && indent(out[k]!) > least) out[k] = ' '.repeat(least) + out[k]!.trimStart();
    i = close;
  }
  return out;
}

/**
 * A code block or diagram pasted into a list item goes in the item: its lines are indented to the item's text (and lined up with
 * each other, see alignBlocks), so the list goes on after it. Pasted after the item's text, it starts on a line of its own.
 * The text itself when it is not a block pasted into a list.
 */
export function blockPasteText(state: EditorState, text: string): string {
  if (state.selection.ranges.length !== 1) return text;
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const firstFilled = lines.findIndex((l) => l.trim() !== '');
  if (firstFilled < 0 || !FENCE.test(lines[firstFilled]!)) return text;
  const sel = state.selection.main;
  if (inCode(state, sel.from)) return text;
  const line = state.doc.lineAt(sel.from);
  const col = listBlockIndent(state, line.number);
  if (col === null) return text;
  const pad = ' '.repeat(col);
  const aligned = alignBlocks(lines.slice(firstFilled));
  // a trailing line break stays one
  while (aligned.length > 1 && aligned[aligned.length - 1] === '' ) aligned.pop();
  const ending = /\n\s*$/.test(text) ? '\n' : '';
  const body = aligned.map((l, i) => (i === 0 || l === '' ? l : pad + l)).join('\n');
  const before = state.doc.sliceString(line.from, sel.from);
  const after = state.doc.sliceString(sel.to, line.to);
  const item = ITEM_LINE.exec(line.text);
  const onEmptyItem = !!item && before.length >= item[0].length && before.slice(item[0].length).trim() === '' && line.text.slice(item[0].length).trim() === '';
  // where the first line goes: at the cursor on a blank line (filled up to the item's text) or on an empty item; else on a new line
  const lead = before.trim() === '' ? ' '.repeat(Math.max(0, col - before.length)) : onEmptyItem ? '' : '\n' + pad;
  // text after the cursor goes on a line of its own after the block
  const tail = after.trim() !== '' && !ending ? '\n' + pad : ending;
  return lead + body + tail;
}

export function listPaste(): Extension {
  return EditorView.clipboardInputFilter.of((text, state) => {
    const block = blockPasteText(state, text);
    return block !== text ? block : listPasteText(state, text);
  });
}
