import { type Extension, type Range, StateField, type EditorState, type Text } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView } from '@codemirror/view';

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

const cache = new WeakMap<Text, DivLine[]>();

/** Every line that belongs to a div, outside fenced code. */
export function divLines(state: EditorState): DivLine[] {
  return divLinesOf(state.doc);
}

/** The same, for a document. */
export function divLinesOf(doc: Text): DivLine[] {
  let out = cache.get(doc);
  if (!out) cache.set(doc, (out = scan(doc)));
  return out;
}

function scan(doc: Text): DivLine[] {
  const out: DivLine[] = [];
  const stack: Array<{ len: number; classes: string[] }> = [];
  let code: string | null = null;
  // the column the text of the last list item starts at (null: not in a list): a fence indented that far is the item's
  let itemCol: number | null = null;
  const body = (n: number, cont = false): void => {
    out.push({ line: n, kind: 'body', classes: stack.flatMap((s) => s.classes), cont, depth: stack.length });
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
    if (item) itemCol = item[1]!.replace(/\t/g, '    ').length + item[2]!.length + Math.min(item[3]!.length, 4);
    else if (text.trim() !== '' && lead === 0) itemCol = null;
    const fenceOk = lead <= 3 || (itemCol !== null && lead <= itemCol + 3);
    // `::: :::` closes two blocks on one line (the inner one, then the one around it)
    const many = fenceOk ? /^[ \t]*(:{3,}(?:[ \t]+:{3,})+)[ \t]*$/.exec(text) : null;
    if (many && stack.length) {
      const k = Math.min(stack.length, many[1]!.split(/[ \t]+/).length);
      out.push({ line: n, kind: 'close', classes: [], cont: false, depth: stack.length, closes: k });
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
          out.push({ line: n, kind: 'close', classes: [], cont: false, depth: stack.length, closes: stack.length - at });
          stack.length = at;
          continue;
        }
      } else {
        stack.push({ len, classes: divClasses(spec) });
        out.push({ line: n, kind: 'open', classes: [], cont: false, depth: stack.length, opens: stack[stack.length - 1]!.classes });
        continue;
      }
    }
    if (stack.length) {
      const prev = out[out.length - 1];
      const above = n > 1 ? doc.line(n - 1).text : '';
      body(n, text.trim() !== '' && !!prev && prev.line === n - 1 && prev.kind === 'body' && above.trim() !== '');
    }
  }
  return out;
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

function build(state: EditorState): DecorationSet {
  const ranges: Range<Decoration>[] = [];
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
  '.cm-line.cm-div-hanging': { paddingLeft: 'calc(var(--div-pad, 0px) + 2.5em) !important', textIndent: '-2.5em' },
  '.cm-line.cm-div-hanging.cm-div-cont': { textIndent: '0' },
  '.cm-line.cm-div-center': { textAlign: 'center' },
  '.cm-line.cm-div-right': { textAlign: 'right' },
});

export function divs(): Extension {
  return [
    StateField.define<DecorationSet>({
      create: (s) => build(s),
      update: (v, tr) => (tr.docChanged ? build(tr.state) : v),
      provide: (f) => EditorView.decorations.from(f),
    }),
    divsTheme,
  ];
}
