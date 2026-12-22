import { type Extension, Prec, type Range, StateField, type EditorState, type Text } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { Decoration, type DecorationSet, EditorView, keymap, type Command, WidgetType } from '@codemirror/view';

/**
 * Styled blocks, written as fenced divs (the notation Pandoc, Quarto and MyST use):
 *
 *   ::: hanging
 *   A paragraph with a hanging indent.
 *   :::
 *
 * `::: {.poem .wide}` and `::: {custom-style="Name"}` also work. The lines in between get the CSS classes `cm-div`
 * and `cm-div-<name>` (and `cm-div-cont` on the lines that continue a paragraph), so a style is just CSS.
 *
 * Every block has a thin frame around it, its fences inside, so it can be told where one begins and ends (a block in a block
 * gets a frame of its own, inside the first). A fence may be indented to the text of a list item: the block is then the item's.
 */
export interface DivLine {
  line: number;
  kind: 'open' | 'close' | 'body';
  classes: string[];
  /** the line goes on with the paragraph of the line above */
  cont: boolean;
  /** how many blocks the line is in (a fence counts the block it opens or closes) */
  depth: number;
  /** on a closing fence: how many blocks it closes (`::: :::` closes two) */
  closes?: number;
  /** on an opening fence: the classes of the block it opens */
  opens?: string[];
  /** the column of the opening fence of the outermost block the line is in */
  fence: number;
  /** the column the text of the list item the outermost block follows starts at, null when it follows none */
  item: number | null;
  /** the column of that item's marker */
  marker: number;
  /** that item's line */
  itemLine: number;
  /**
   * whether the outermost block is that item's: its fence is indented past the item's marker (the block's lines then belong
   * to the item, whatever their indent); a fence that is not breaks the list
   */
  owned: boolean;
}

/**
 * The `::: slide` blocks of a document (`::: slide`, `::: {.slide}`): the lines of their fences (`close` is one past the last
 * line when one is never closed). One inside another is part of that one. The exports find the same (core-export's slideBlocks).
 */
export function slideBlockLines(doc: Text): Array<{ open: number; close: number }> {
  const out: Array<{ open: number; close: number }> = [];
  const stack: Array<{ slide: boolean; line: number }> = [];
  const pop = (close: number): void => {
    const top = stack.pop();
    if (top?.slide && !stack.some((x) => x.slide)) out.push({ open: top.line, close });
  };
  for (const d of divLinesOf(doc)) {
    if (d.kind === 'open') stack.push({ slide: !!d.opens?.includes('slide'), line: d.line });
    else if (d.kind === 'close') for (let k = 0; k < (d.closes ?? 1); k++) pop(d.line);
  }
  while (stack.length) pop(doc.lines + 1);
  return out.sort((x, y) => x.open - y.open);
}

const FENCE = /^([ \t]*)(:{3,})[ \t]*(.*?)[ \t]*:*[ \t]*$/;
const CODE = /^[ \t]*(`{3,}|~{3,})/;
const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)]|[A-Za-z]{1,8}[.)])([ \t]+)\S/;
const NAME = /^[A-Za-z][\w-]*$/;

/** The class names a div's opening line asks for. */
export function divClasses(spec: string): string[] {
  const t = spec.trim();
  if (t === '') return [];
  const out: string[] = [];
  if (t.startsWith('{')) {
    for (const m of t.matchAll(/\.([A-Za-z][\w-]*)|custom-style\s*=\s*"([^"]+)"/g)) {
      const n = (m[1] ?? m[2] ?? '').trim().replace(/\s+/g, '-');
      if (NAME.test(n)) out.push(n);
    }
  } else {
    for (const w of t.split(/\s+/)) if (NAME.test(w)) out.push(w);
  }
  return out;
}

const cache = new WeakMap<Text, { lines: DivLine[]; unclosed: ReadonlySet<number> }>();

/** Every line that belongs to a div, outside fenced code. */
export function divLines(state: EditorState): DivLine[] {
  return divLinesOf(state.doc);
}

/** The same, for a document. */
export function divLinesOf(doc: Text): DivLine[] {
  return scanned(doc).lines;
}

/** The lines (1-based) of the opening fences that nothing closes: text, not blocks. */
export function unclosedFencesOf(doc: Text): ReadonlySet<number> {
  return scanned(doc).unclosed;
}

function scanned(doc: Text): { lines: DivLine[]; unclosed: ReadonlySet<number> } {
  let out = cache.get(doc);
  if (!out) cache.set(doc, (out = scan(doc)));
  return out;
}

/**
 * The lines of the page's `::: name` blocks. An opening fence that nothing closes is not a block (it is text, as in Pandoc):
 * otherwise it would take in the rest of the page, lists and all, and the list commands would read those lists wrongly.
 */
function scan(doc: Text): { lines: DivLine[]; unclosed: ReadonlySet<number> } {
  const unclosed = new Set<number>();
  for (;;) {
    const { lines, open } = scanOnce(doc, unclosed);
    if (open.length === 0) return { lines, unclosed };
    for (const n of open) unclosed.add(n);
  }
}

function scanOnce(doc: Text, unclosed: ReadonlySet<number>): { lines: DivLine[]; open: number[] } {
  const out: DivLine[] = [];
  const stack: Array<{ len: number; classes: string[]; line: number }> = [];
  let code: string | null = null;
  // the column the text of the last list item starts at (null: not in a list): a fence indented that far is the item's
  let itemCol: number | null = null;
  let markerCol = 0;
  let itemLine = 0;
  // the outermost block that is open: the column of its fence, and the item it follows
  let outer = { fence: 0, item: null as number | null, marker: 0, itemLine: 0, owned: false };
  const body = (n: number, cont = false): void => {
    out.push({ line: n, kind: 'body', classes: stack.flatMap((s) => s.classes), cont, depth: stack.length, ...outer });
  };
  for (let n = 1; n <= doc.lines; n++) {
    const text = doc.line(n).text;
    const c = CODE.exec(text);
    if (c) {
      code = code === null ? c[1]![0]! : code === c[1]![0] ? null : code;
      if (stack.length) body(n);
      continue;
    }
    if (code !== null) {
      if (stack.length) body(n);
      continue;
    }
    const lead = /^[ \t]*/.exec(text)![0].replace(/\t/g, '    ').length;
    const item = ITEM.exec(text);
    if (item) {
      markerCol = item[1]!.replace(/\t/g, '    ').length;
      itemCol = markerCol + item[2]!.length + Math.min(item[3]!.length, 4);
      itemLine = n;
    }
    else if (text.trim() !== '' && lead === 0 && !stack.length && !FENCE.test(text)) itemCol = null;
    const fenceOk = lead <= 3 || (itemCol !== null && lead <= itemCol + 3);
    // `::: :::` closes two blocks on one line (the inner one, then the one around it)
    const many = fenceOk ? /^[ \t]*(:{3,}(?:[ \t]+:{3,})+)[ \t]*$/.exec(text) : null;
    if (many && stack.length) {
      const k = Math.min(stack.length, many[1]!.split(/[ \t]+/).length);
      out.push({ line: n, kind: 'close', classes: [], cont: false, depth: stack.length, closes: k, ...outer });
      stack.length -= k;
      continue;
    }
    const f = fenceOk ? FENCE.exec(text) : null;
    if (f) {
      const len = f[2]!.length;
      const spec = f[3]!;
      if (spec === '') {
        // a closing fence ends the innermost div it can
        const at = stack.map((s) => s.len).lastIndexOf(len);
        if (at >= 0) {
          out.push({ line: n, kind: 'close', classes: [], cont: false, depth: stack.length, closes: stack.length - at, ...outer });
          stack.length = at;
          continue;
        }
      } else if (!unclosed.has(n)) {
        if (!stack.length) outer = { fence: lead, item: itemCol, marker: markerCol, itemLine, owned: itemCol !== null && lead > markerCol };
        stack.push({ len, classes: divClasses(spec), line: n });
        out.push({ ...outer,  line: n, kind: 'open', classes: [], cont: false, depth: stack.length, opens: stack[stack.length - 1]!.classes });
        continue;
      }
    }
    if (stack.length) {
      const prev = out[out.length - 1];
      const above = n > 1 ? doc.line(n - 1).text : '';
      body(n, text.trim() !== '' && !!prev && prev.line === n - 1 && prev.kind === 'body' && above.trim() !== '');
    }
  }
  return { lines: out, open: stack.map((s) => s.line) };
}

/** The step between the frames of blocks in blocks, and the room between a frame and the text, in the text's font size. */
const STEP = 0.6;
const ROOM = 0.75;
const textEm = (n: number): string => `calc(${n} * var(--cm-text-em, 1em))`;

/**
 * How a line of a block is framed: the outer frame is the line's `::before`, the frame of a block inside it its `::after`
 * (deeper blocks are indented, without a frame of their own). The open fence draws a frame's top, the close fence its bottom.
 */
function frame(d: DivLine): { cls: string; style: string } {
  const depth = d.depth;
  const cls: string[] = ['cm-div-framed'];
  for (let k = 1; k <= Math.min(depth, 2); k++) {
    cls.push(`cm-div-f${k}`);
    if (d.kind === 'open' && k === depth) cls.push(`cm-div-f${k}-top`);
    if (d.kind === 'close' && k > depth - (d.closes ?? 1)) cls.push(`cm-div-f${k}-bottom`);
  }
  // the text sits inside the innermost frame of the line (for a fence: of its own block)
  const pad = textEm((depth - 1) * STEP + ROOM);
  return { cls: cls.join(' '), style: `--div-pad:${pad}` };
}

/**
 * The button at the end of a `::: slide` block's opening fence that previews its slide: the app is told the fence's line
 * (`data-slide-preview`, 1-based) when it is clicked (the editor's `onPreviewSlide`).
 */
class SlidePreviewWidget extends WidgetType {
  constructor(readonly line: number) {
    super();
  }
  override eq(other: SlidePreviewWidget): boolean {
    return other.line === this.line;
  }
  toDOM(): HTMLElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cm-slide-preview';
    b.dataset.slidePreview = String(this.line);
    b.title = 'Preview this slide';
    b.setAttribute('aria-label', 'Preview this slide');
    // the eye of Lucide's icons, as the app's other buttons use
    b.innerHTML =
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg><span>Preview</span>';
    return b;
  }
  override ignoreEvent(): boolean {
    return false;
  }
}

function build(state: EditorState, previews: boolean): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  if (previews) for (const b of slideBlockLines(state.doc)) {
    if (b.open > state.doc.lines) continue;
    ranges.push(Decoration.widget({ widget: new SlidePreviewWidget(b.open), side: 1 }).range(state.doc.line(b.open).to));
  }
  for (const d of divLines(state)) {
    const from = state.doc.line(d.line).from;
    const f = frame(d);
    const cls = d.kind !== 'body' ? 'cm-div-fence' : `cm-div ${d.cont ? 'cm-div-cont ' : ''}${d.classes.map((c) => `cm-div-${c}`).join(' ')}`.trim();
    ranges.push(Decoration.line({ class: `${cls} ${f.cls}`, attributes: { style: f.style } }).range(from));
  }
  return Decoration.set(ranges, true);
}

const LINE = '1px solid var(--div-frame, color-mix(in srgb, var(--view-fg, currentColor) 22%, transparent))';
const RADIUS = '6px';

export const divsTheme = EditorView.baseTheme({
  // the fences are dimmed by their colour, not their opacity, which would dim their part of the frame as well
  '.cm-div-fence': { color: 'color-mix(in srgb, var(--view-fg, currentColor) 45%, transparent)', fontSize: '0.85em' },
  '.cm-line.cm-div-framed': { position: 'relative', paddingLeft: 'var(--div-pad)', paddingRight: 'var(--div-pad)' },
  '.cm-line.cm-div-f1::before, .cm-line.cm-div-f2::after': { content: '""', position: 'absolute', top: '0', bottom: '0', pointerEvents: 'none', borderLeft: LINE, borderRight: LINE, boxSizing: 'border-box' },
  '.cm-line.cm-div-f1::before': { left: '0', right: '0' },
  '.cm-line.cm-div-f2::after': { left: textEm(STEP), right: textEm(STEP) },
  '.cm-line.cm-div-f1-top::before, .cm-line.cm-div-f2-top::after': { borderTop: LINE, borderTopLeftRadius: RADIUS, borderTopRightRadius: RADIUS, top: '0.15em' },
  '.cm-line.cm-div-f1-bottom::before, .cm-line.cm-div-f2-bottom::after': { borderBottom: LINE, borderBottomLeftRadius: RADIUS, borderBottomRightRadius: RADIUS, bottom: '0.15em' },
  '.cm-slide-preview': {
    display: 'inline-flex', alignItems: 'center', gap: '4px', marginLeft: '10px', padding: '1px 8px', verticalAlign: 'middle',
    font: 'inherit', fontSize: '0.78em', lineHeight: '1.6', cursor: 'pointer', borderRadius: '999px',
    border: '1px solid color-mix(in srgb, var(--view-fg, currentColor) 22%, transparent)', color: 'inherit',
    background: 'color-mix(in srgb, var(--view-fg, currentColor) 6%, transparent)', opacity: '0.8',
  },
  '.cm-slide-preview:hover': { opacity: '1', background: 'color-mix(in srgb, var(--view-fg, currentColor) 12%, transparent)' },
  '.cm-line.cm-div-hanging': { paddingLeft: 'calc(var(--div-pad, 0px) + 2.5em) !important', textIndent: '-2.5em' },
  '.cm-line.cm-div-hanging.cm-div-cont': { textIndent: '0' },
  '.cm-line.cm-div-center': { textAlign: 'center' },
  '.cm-line.cm-div-right': { textAlign: 'right' },
});

/**
 * Enter in a `::: name` block that is in a list item: a new line of the block, at the indent of the line (on a blank line or
 * the opening fence: of the block's fence), not a new item, which would end the block. A list inside the block goes on as a
 * list, and Enter on a closing fence does what it does anywhere in a list.
 */
export const divEnter: Command = (view) => {
  const { state } = view;
  if (state.selection.ranges.length !== 1) return false;
  const line = state.doc.lineAt(state.selection.main.head);
  const all = divLinesOf(state.doc);
  const at = all.findIndex((x) => x.line === line.number);
  const d = all[at];
  if (!d || d.kind === 'close' || ITEM.test(line.text)) return false;
  const lead = (t: string): number => /^[ \t]*/.exec(t)![0].replace(/\t/g, '    ').length;
  let inItem = false;
  for (let n = syntaxTree(state).resolveInner(line.from + lead(line.text), 1) as { name: string; parent: unknown } | null; n; n = n.parent as typeof n) if (n.name === 'ListItem') inItem = true;
  if (!inItem && d.item === null) return false;
  // the fence of the innermost block the line is in
  let fence = line.text;
  if (d.kind !== 'open') {
    for (let k = at - 1; k >= 0; k--) {
      if (all[k]!.kind === 'open' && all[k]!.depth === d.depth) {
        fence = state.doc.line(all[k]!.line).text;
        break;
      }
    }
  }
  const indent = line.text.trim() === '' || d.kind === 'open' ? lead(fence) : lead(line.text);
  const pad = ' '.repeat(indent);
  if (line.text.trim() === '' && state.selection.main.empty) {
    // a line of only spaces is left empty, as Enter leaves one anywhere
    view.dispatch({ changes: { from: line.from, to: line.to, insert: `\n${pad}` }, selection: { anchor: line.from + 1 + pad.length }, scrollIntoView: true, userEvent: 'input' });
  } else view.dispatch(state.replaceSelection(`\n${pad}`), { scrollIntoView: true, userEvent: 'input' });
  return true;
};

/**
 * Enter at the end of a `::: name` line that nothing closes yet: the block's closing `:::` goes in under it, with an empty
 * line between for the cursor, at the fence's indent (so a block typed under a list item is that item's, whole).
 */
export const divOpenEnter: Command = (view) => {
  const { state } = view;
  if (state.selection.ranges.length !== 1 || !state.selection.main.empty) return false;
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  if (head !== line.to) return false;
  const f = FENCE.exec(line.text);
  if (!f || f[3] === '' || !/^:{3,}[ \t]*\S/.test(line.text.trimStart())) return false;
  if (!unclosedFencesOf(state.doc).has(line.number)) return false;
  // not in a code block
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(line.from + f[1]!.length, 1); n; n = n.parent) {
    if (n.name === 'FencedCode' || n.name === 'CodeBlock') return false;
  }
  const pad = f[1]!;
  view.dispatch({ changes: { from: head, insert: `\n${pad}\n${pad}${f[2]}` }, selection: { anchor: head + 1 + pad.length }, scrollIntoView: true, userEvent: 'input' });
  return true;
};

/** The fenced blocks: their frames, styles and Enter; with `slidePreview`, a button on each `::: slide` block that previews it. */
export function divs(opts: { slidePreview?: boolean } = {}): Extension {
  const previews = !!opts.slidePreview;
  return [
    Prec.highest(keymap.of([{ key: 'Enter', run: divOpenEnter }, { key: 'Enter', run: divEnter }])),
    StateField.define<DecorationSet>({
      create: (s) => build(s, previews),
      update: (v, tr) => (tr.docChanged ? build(tr.state, previews) : v),
      provide: (f) => EditorView.decorations.from(f),
    }),
    divsTheme,
  ];
}
