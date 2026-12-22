import { type AbbreviationMatcher, abbreviationMatcher, abbreviationsOf, splitAbbreviations } from '@cave-notes/core-md/abbr';
import { hasTocLine, isTocLine, tocEntries, tocLevels } from '@cave-notes/core-md/toc';
import { criticize } from './critic';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { type ImageAttrs, parseImageAttrs } from './slideImages';
import { resolveJoins } from './tableJoins';

/** What an export is made of, independent of the output format. */

export interface Inline {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  /** raised or lowered (`<sup>…</sup>`, `<sub>…</sub>` in the page) */
  sup?: boolean;
  sub?: boolean;
  code?: boolean;
  link?: string;
  /** a line break after this piece */
  br?: boolean;
  /** a reference to footnote number `note` (1-based, by order of first reference) */
  note?: number;
  /** the label of that footnote (`[^note]` has `note`) */
  noteId?: string;
  /** an abbreviation the page gives a meaning for (`*[HTML]: …`): the meaning, '' when it was left empty */
  abbr?: string;
  /** inside a CriticMarkup highlight `{==…==}`: the number of that annotation (see critic.ts) */
  hl?: number;
  /** an empty piece where a CriticMarkup comment `{>>…<<}` is anchored: its id (the `hl` of the highlight it belongs to) and text */
  cmt?: { id: number; text: string };
}

export type ListKind = 'decimal' | 'alpha' | 'ALPHA' | 'roman' | 'ROMAN';

export interface ListItem {
  blocks: Block[];
  /** a task item: true when ticked */
  checked: boolean | null;
}

export type Block =
  /** `id`: what the entries of a table of contents link to; only in a page that has one */
  | { t: 'heading'; level: number; inlines: Inline[]; id?: string }
  /** a line of `${toc()}`: the page's headings (see `tocEntries` for which); `levels`: only that many levels of it */
  | { t: 'toc'; entries: TocEntry[]; levels?: number }
  /** `cont`: the text goes on after a block quote that cut the paragraph in two (no blank line between them), so it is not a new paragraph */
  | { t: 'para'; inlines: Inline[]; cont?: boolean }
  | { t: 'quote'; blocks: Block[] }
  /** a `::: name` block: its paragraphs take the named styles */
  | { t: 'div'; classes: string[]; blocks: Block[]; /** `{key=value}` pairs of the opening line (a slide's `layout=`) */ attrs?: Record<string, string> }
  | { t: 'code'; text: string; lang: string }
  /** a diagram written as text (```mermaid), drawn beforehand by the app (see `parseDoc`'s `diagrams`) */
  | { t: 'diagram'; lang: string; source: string; image: DiagramImage }
  | { t: 'hr' }
  /** a line of `+++`: the text after it starts on a new page */
  | { t: 'pagebreak' }
  | { t: 'list'; ordered: boolean; kind: ListKind; start: number; items: ListItem[] }
  | {
      t: 'table';
      head: Inline[][];
      rows: Inline[][][];
      align: Array<'left' | 'right' | 'center' | null>;
      /**
       * joined cells (a table in a `::: table` block): for every place, the header row first, [rows, columns] where a cell
       * starts and null where the place is part of a cell before it or above it (and is left out). Absent: no joined cells.
       */
      spans?: Array<Array<[number, number] | null>>;
      /**
       * the content of every place as blocks (a list table: a `::: table` block holding a list of rows, each a list of cells,
       * whose cells can hold any Markdown), the header row first. `head` and `rows` then hold the same text as one line of
       * inlines (line breaks between the blocks), for whatever only reads text.
       */
      cells?: Block[][][];
      /** rows (the header row first) and columns whose text runs upwards, from `vertical=` in the table's `<!-- cave-table -->` line */
      vrows?: boolean[];
      vcols?: boolean[];
    }
  /** `side` and `orient` come from `{.left}`, `{.right}`, `{.portrait}`, `{.landscape}` after the image */
  | { t: 'image'; alt: string; url: string; side?: 'left' | 'right'; orient?: 'portrait' | 'landscape'; /** the rest of what follows the picture in `{…}` (crop, size, background: see slideImages.ts) */ attrs?: ImageAttrs }
  /** the footnotes of the document, in the order they are referred to; always the last block */
  | { t: 'notes'; items: Block[][]; /** the label of each footnote */ ids?: string[]; /** which footnotes were written inside a `::: count` block, and so are counted in the word count */ counted?: boolean[] };

/** One line of a table of contents. */
export interface TocEntry {
  /** how far in it stands, from 0 */
  depth: number;
  /** the level of its heading (1 to 6) */
  level: number;
  text: string;
  /** the `id` of its heading */
  id: string;
}

/**
 * A diagram as a picture. Only the app can draw one (Mermaid needs a browser page), so it draws every diagram of a page
 * before exporting it, and hands the pictures to `parseDoc`, by the diagram's text.
 */
export interface DiagramImage {
  /** the picture as SVG (for HTML, PDF and slides) */
  svg: string;
  /** the picture as PNG, base64 without a `data:` prefix (for Word and OpenDocument); missing when it could not be made */
  png?: string;
  /** the natural size, in CSS pixels */
  width: number;
  height: number;
}

/** The fence languages drawn as diagrams. */
export const DIAGRAM_LANGS: readonly string[] = ['mermaid', 'vega-lite', 'vegalite'];

/** How a diagram's text is looked up in the pictures: without the blank space at its end. */
export const diagramKey = (source: string): string => source.replace(/\s+$/, '');

/** Every diagram and chart in a page (```mermaid, ```vega-lite …, at any depth), each text once: what the app draws before an export. */
export function diagramBlocks(markdown: string): Array<{ lang: string; source: string }> {
  const out = new Map<string, string>();
  const walk = (bs: readonly Block[]): void => {
    for (const b of bs) {
      if (b.t === 'code' && DIAGRAM_LANGS.includes(b.lang.toLowerCase())) {
        const key = diagramKey(b.text);
        if (!out.has(key)) out.set(key, b.lang.toLowerCase());
      } else if (b.t === 'quote' || b.t === 'div') walk(b.blocks);
      else if (b.t === 'list') for (const it of b.items) walk(it.blocks);
      else if (b.t === 'notes') for (const it of b.items) walk(it);
    }
  };
  walk(parseDoc(markdown));
  return [...out].map(([source, lang]) => ({ lang, source }));
}

/** The text of each of them. */
export const diagramSources = (markdown: string): string[] => diagramBlocks(markdown).map((d) => d.source);

// ---------------------------------------------------------------- lettered and Roman markers
// remark only knows "1."; such a marker is shown to it as a number of the same width, and its real text is kept by line.

const ROMAN: Array<[number, string]> = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
const toRoman = (n: number): string => ROMAN.reduce((acc, [v, s]) => { while (n >= v) { acc += s; n -= v; } return acc; }, '');
function fromRoman(s: string): number | null {
  const t = s.toLowerCase();
  if (!/^[ivxlc]+$/.test(t) || t.length > 8) return null;
  let n = 0;
  for (let i = 0; i < t.length; i++) {
    const cur = ROMAN.find(([, r]) => r === t[i])![0];
    const nxt = i + 1 < t.length ? ROMAN.find(([, r]) => r === t[i + 1])![0] : 0;
    n += cur < nxt ? -cur : cur;
  }
  return n > 0 && n < 400 && toRoman(n) === t ? n : null;
}
const fromAlpha = (s: string): number => [...s.toLowerCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 96, 0);

interface Marker { kind: ListKind; value: number }
function markerOf(text: string): Marker | null {
  const m = /^([A-Za-z]{1,8})[.)]$/.exec(text);
  if (!m) return null;
  const body = m[1]!;
  const upper = body === body.toUpperCase();
  if (body !== body.toLowerCase() && !upper) return null;
  const roman = fromRoman(body);
  if (body.length === 1) return body.toLowerCase() === 'i' && roman !== null ? { kind: upper ? 'ROMAN' : 'roman', value: 1 } : { kind: upper ? 'ALPHA' : 'alpha', value: fromAlpha(body) };
  return roman !== null ? { kind: upper ? 'ROMAN' : 'roman', value: roman } : null;
}

/** Swap lettered markers for numbers, outside fenced code. Returns the text and the real marker of each line. */
function shadow(text: string): { text: string; markers: Map<number, Marker> } {
  const markers = new Map<number, Marker>();
  let fence: string | null = null;
  // the column the text of the last list item starts at (null: not in a list): a `::: name` fence indented that far is the
  // item's, as a code fence would be
  let itemCol: number | null = null;
  let markerCol = 0;
  // A block after a list item whose fence is indented past the item's marker is the item's, whatever the indent of its lines:
  // they are moved in to the item's text, so the parser puts them in the item. One whose fence is not breaks the list, and its
  // lines lose the indent they have up to the item's text (the block looking as if it were in the item), so they are not code.
  let divDepth = 0;
  // for each open block, whether it is a `::: table` block (whose table's cells of only `<` or `^` join others)
  const tableDivs: boolean[] = [];
  let move: ((line: string) => string) | null = null;
  const unclosed = unclosedDivs(text);
  const lines = text.split('\n').map((raw, i) => {
    const line = move !== null && divDepth > 0 ? move(raw) : raw;
    const f = /^[ \t]*(`{3,}|~{3,})/.exec(line);
    if (f) fence = fence === null ? f[1]![0]! : fence === f[1]![0] ? null : fence;
    if (fence !== null) return line;
    const lead = /^[ \t]*/.exec(line)![0];
    const col = lead.replace(/\t/g, '    ').length;
    const item = /^([ \t]*)([-*+]|\d{1,9}[.)]|[A-Za-z]{1,8}[.)])([ \t]+)\S/.exec(line);
    if (item) {
      markerCol = item[1]!.replace(/\t/g, '    ').length;
      itemCol = markerCol + item[2]!.length + Math.min(item[3]!.length, 4);
    } else if (line.trim() !== '' && col === 0 && divDepth === 0 && !/^:{3,}/.test(line)) itemCol = null;
    // a fence in a list item keeps its indent, so the parser puts the block in the item
    const fenceOk = col <= 3 || (itemCol !== null && col <= itemCol + 3);
    // `::: name` opens a styled block and `:::` closes it; both are shown to the parser as comments (read back in `blocks`)
    // a line of only colons closes blocks: `:::` one, and `::: :::` (or `::: ::: :::`) that many, so a block that holds another
    // can be closed on one line
    const closers = fenceOk ? /^[ \t]*(:{3,}(?:[ \t]+:{3,})*)[ \t]*$/.exec(line) : null;
    if (closers) {
      const n = closers[1]!.split(/[ \t]+/).length;
      divDepth = Math.max(0, divDepth - n);
      tableDivs.length = Math.max(0, tableDivs.length - n);
      if (divDepth === 0) move = null;
      return `${lead}${n === 1 ? '<!--cn-end-->' : `<!--cn-end ${n}-->`}`;
    }
    // `+++` on a line of its own is a page break (shown to the parser as a comment, read back in `blocks`), in a list item too
    if (fenceOk && /^[ \t]*\+\+\+[ \t]*$/.test(line)) return `${lead}<!--cn-pagebreak-->`;
    if (isTocLine(line)) {
      const levels = tocLevels(line);
      return `${lead}${levels ? `<!--cn-toc ${levels}-->` : '<!--cn-toc-->'}`;
    }
    const d = fenceOk && !unclosed.has(i) ? /^[ \t]*(:{3,})[ \t]*(.*?)[ \t]*:*[ \t]*$/.exec(line) : null;
    if (d) {
      if (d[2] === '') return `${lead}<!--cn-end-->`;
      let lead2 = lead;
      if (divDepth === 0) {
        const fenceCol = col;
        const into = itemCol;
        move = null;
        if (into !== null && fenceCol > markerCol) {
          lead2 = ' '.repeat(Math.max(fenceCol, into));
          move = fenceCol < into
            ? (l) => (l.trim() === '' ? l : reindent(l, indentOf(l) >= fenceCol ? indentOf(l) + into - fenceCol : into))
            : (l) => (l.trim() === '' || indentOf(l) >= into ? l : reindent(l, into));
        } else if (into !== null) {
          move = (l) => (l.trim() === '' ? l : stripCols(l, Math.max(0, Math.min(into - fenceCol, indentOf(l) - fenceCol))));
        }
      }
      divDepth++;
      const { classes, attrs } = divSpec(d[2]!);
      tableDivs.push(classes.includes('table'));
      const q = new URLSearchParams(attrs).toString();
      return `${lead2}<!--cn-div ${classes.join(' ')}${q ? ` ::${q}` : ''}-->`;
    }
    if (tableDivs[tableDivs.length - 1] && line.includes('|')) return markJoins(line);
    // a cell of a list table (`- - text` or `  - text`) holding only `<` or `^` joins too
    if (tableDivs[tableDivs.length - 1]) {
      const j = /^([ \t]*(?:[-*+][ \t]+)?[-*+][ \t]+)([<^])[ \t]*$/.exec(line);
      if (j) return j[1] + (j[2] === '<' ? JOIN_LEFT : JOIN_UP);
    }
    const m = /^((?:[ \t]*>)*[ \t]*)([A-Za-z]{1,8}[.)])(?=[ \t])/.exec(line);
    if (!m) return line;
    const mk = markerOf(m[2]!);
    if (!mk) return line;
    markers.set(i + 1, mk);
    const len = m[2]!.length - 1;
    return m[1]! + String(mk.value === 1 ? 1 : 2).padEnd(len, '1') + m[2]!.slice(-1) + line.slice(m[1]!.length + m[2]!.length);
  });
  return { text: lines.join('\n'), markers };
}

/**
 * The lines (0-based) of the `::: name` lines that nothing closes: text, not blocks (as in Pandoc, and as the editor shows
 * them), so they do not take in the rest of the page. Code blocks are skipped.
 */
function unclosedDivs(text: string): Set<number> {
  const stack: Array<{ len: number; line: number }> = [];
  let fence: string | null = null;
  text.split('\n').forEach((line, i) => {
    const f = /^[ \t]*(`{3,}|~{3,})/.exec(line);
    if (f) fence = fence === null ? f[1]![0]! : fence === f[1]![0] ? null : fence;
    if (fence !== null || f) return;
    const many = /^[ \t]*(:{3,}(?:[ \t]+:{3,})+)[ \t]*$/.exec(line);
    if (many) {
      stack.length = Math.max(0, stack.length - many[1]!.split(/[ \t]+/).length);
      return;
    }
    const d = /^[ \t]*(:{3,})[ \t]*(.*?)[ \t]*:*[ \t]*$/.exec(line);
    if (!d) return;
    if (d[2] === '') {
      const at = stack.map((s) => s.len).lastIndexOf(d[1]!.length);
      if (at >= 0) stack.length = at;
      else if (stack.length) stack.length -= 1;
    } else stack.push({ len: d[1]!.length, line: i });
  });
  return new Set(stack.map((s) => s.line));
}

/** Stand-ins for a table cell of only `<` or `^` in a `::: table` block, which joins the cell before it or above it (see `blocks`). */
const JOIN_LEFT = '\uE000';
const JOIN_UP = '\uE001';

/** A table row of a `::: table` block with its joining cells (`<`, `^`; not `\<`, `\^`) swapped for their stand-ins. */
function markJoins(line: string): string {
  return line
    .split(/(?<!\\)\|/)
    .map((cell) => {
      const t = cell.trim();
      return t === '<' ? cell.replace('<', JOIN_LEFT) : t === '^' ? cell.replace('^', JOIN_UP) : cell;
    })
    .join('|');
}

/** The stand-ins put back as the marks they are, where they are text (a `<` in a line that is not in a table). */
const unmarkJoins = (s: string): string => (s.includes(JOIN_LEFT) || s.includes(JOIN_UP) ? s.replace(/\uE000/g, '<').replace(/\uE001/g, '^') : s);

const indentOf = (line: string): number => /^[ \t]*/.exec(line)![0].replace(/\t/g, '    ').length;
const reindent = (line: string, col: number): string => ' '.repeat(col) + line.replace(/^[ \t]*/, '');

/** A line with up to `n` columns of its indent taken off. */
function stripCols(line: string, n: number): string {
  let col = 0;
  let k = 0;
  while (k < line.length && col < n && (line[k] === ' ' || line[k] === '\t')) {
    col += line[k] === '\t' ? 4 - (col % 4) : 1;
    k++;
  }
  return line.slice(k);
}

/** The classes and `key=value` pairs on the opening line of a `::: …` block: `::: a b`, `::: {.a .b layout=compare}` or `::: {custom-style="A b"}`. */
export function divSpec(spec: string): { classes: string[]; attrs: Record<string, string> } {
  const t = spec.trim();
  const classes: string[] = [];
  const attrs: Record<string, string> = {};
  if (t.startsWith('{')) {
    for (const m of t.matchAll(/\.([A-Za-z][\w-]*)|([A-Za-z][\w-]*)\s*=\s*(?:"([^"]*)"|([^\s}]+))/g)) {
      if (m[1]) classes.push(m[1]);
      else if (m[2] === 'custom-style') {
        const n = (m[3] ?? m[4] ?? '').trim().replace(/\s+/g, '-');
        if (/^[A-Za-z][\w-]*$/.test(n)) classes.push(n);
      } else if (m[2]) attrs[m[2]] = m[3] ?? m[4] ?? '';
    }
  } else for (const w of t.split(/\s+/)) if (/^[A-Za-z][\w-]*$/.test(w)) classes.push(w);
  // `{align=right}` is `align-right`, and `{side=right}` is `column-right` (a slide's right column)
  const align = attrs.align?.toLowerCase();
  if (align === 'left' || align === 'right' || align === 'center' || align === 'justify') classes.push(`align-${align}`);
  const side = attrs.side?.toLowerCase();
  if (side === 'left' || side === 'right') classes.push(`column-${side}`);
  return { classes, attrs };
}

/** Wrap what lies between `<!--cn-div …-->` and `<!--cn-end-->` (same level) in div nodes; a div never closed runs to the end. */
function groupDivs(nodes: Node[]): Node[] {
  const out: Node[] = [];
  const stack: Array<{ node: Node; into: Node[] }> = [];
  let into = out;
  for (const n of nodes) {
    const open = n.type === 'html' ? /^<!--cn-div ?([^>]*?)-->$/.exec((n.value ?? '').trim()) : null;
    if (open) {
      const div: Node = { type: 'cnDiv', value: open[1] ?? '', children: [] };
      into.push(div);
      stack.push({ node: div, into });
      into = div.children!;
    } else if (n.type === 'html' && /^<!--cn-end(?: \d+)?-->$/.test((n.value ?? '').trim())) {
      const count = Number(/\d+/.exec(n.value ?? '')?.[0] ?? 1);
      for (let i = 0; i < count; i++) {
        const top = stack.pop();
        if (top) into = top.into;
      }
    } else into.push(n);
  }
  return out;
}

// ---------------------------------------------------------------- mdast to blocks

type Node = { identifier?: string; type: string; children?: Node[]; value?: string; depth?: number; ordered?: boolean; start?: number | null; checked?: boolean | null; url?: string; alt?: string; lang?: string | null; align?: Array<'left' | 'right' | 'center' | null>; position?: { start: { line: number }; end: { line: number } } };

/** HTML tags that Markdown pages carry; an export shows what is between them, not the tags */
const HTML_TAG = /<\/?(?:div|span|p|b|i|em|strong|u|s|sub|sup|small|mark|center|font|section|article|details|summary|kbd|abbr|cite|code|a|ul|ol|li|table|thead|tbody|tr|td|th|h[1-6]|blockquote|pre|figure|figcaption|header|footer|nav|aside|main|time|var|samp|q|del|ins|br|hr|img)(?:\s[^<>]*)?\/?>/gi;

/** numbering of footnotes while one document is read */
let noteOrder = new Map<string, number>();

/** Annotation numbers while one document is read (see critic.ts). */
let criticSeq = 0;

/** What finds the page's abbreviations while it is read. */
let abbreviations: AbbreviationMatcher | null = null;

/** The runs with the page's abbreviations as runs of their own. */
function abbreviate(runs: Inline[]): Inline[] {
  if (!abbreviations) return runs;
  return runs.flatMap((r) => (r.code || !r.text ? [r] : splitAbbreviations(r.text, abbreviations).map((p): Inline => (p.meaning === undefined ? { ...r, text: p.text } : { ...r, text: p.text, abbr: p.meaning }))));
}

function inlines(nodes: Node[] | undefined, style: Omit<Inline, 'text'> = {}): Inline[] {
  return abbreviate(criticize(inlinesRaw(nodes, style), () => ++criticSeq));
}

function inlinesRaw(nodes: Node[] | undefined, base: Omit<Inline, 'text'> = {}): Inline[] {
  const out: Inline[] = [];
  // `<sup>` and `<sub>` arrive as tags of their own among the pieces of text: what lies between them is raised or lowered
  let script: 'sup' | 'sub' | null = null;
  for (const n of nodes ?? []) {
    const style: Omit<Inline, 'text'> = script ? { ...base, [script]: true } : base;
    const tag = n.type === 'html' ? /^<(\/?)(sup|sub)>$/i.exec((n.value ?? '').trim()) : null;
    if (tag) {
      script = tag[1] ? null : (tag[2]!.toLowerCase() as 'sup' | 'sub');
      continue;
    }
    switch (n.type) {
      case 'footnoteReference': {
        const id = n.identifier ?? '';
        if (!noteOrder.has(id)) noteOrder.set(id, noteOrder.size + 1);
        out.push({ text: '', note: noteOrder.get(id)!, noteId: id });
        break;
      }
      case 'text': {
        // [[Page|shown]] and [[Page]] read as their shown text
        const v = unmarkJoins(n.value ?? '').replace(/ *\n */g, ' ').replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, page: string, shown?: string) => shown ?? page.split('/').pop() ?? page);
        if (v) out.push({ ...style, text: v });
        break;
      }
      case 'strong': out.push(...inlinesRaw(n.children, { ...style, bold: true })); break;
      case 'emphasis': out.push(...inlinesRaw(n.children, { ...style, italic: true })); break;
      case 'delete': out.push(...inlinesRaw(n.children, { ...style, strike: true })); break;
      case 'inlineCode': out.push({ ...style, text: n.value ?? '', code: true }); break;
      case 'link': out.push(...inlinesRaw(n.children, { ...style, link: n.url ?? '' })); break;
      case 'break': out.push({ ...style, text: '', br: true }); break;
      case 'image': if (n.alt) out.push({ ...style, text: n.alt }); break;
      case 'html': {
        const v = n.value ?? '';
        if (/^<br\s*\/?>$/i.test(v)) out.push({ ...style, text: '', br: true });
        else if (!v.startsWith('<!--')) {
          const shown = v.replace(HTML_TAG, '');
          if (shown) out.push({ ...style, text: shown });
        }
        break;
      }
      default: out.push(...inlinesRaw(n.children, style)); if (!n.children && n.value) out.push({ ...style, text: n.value });
    }
  }
  return out;
}

/** The lines of the page being read (to tell whether a blank line separates two blocks). */
let sourceLines: string[] = [];
/** Whether a blank line lies between the end of one block and the start of the next. */
const blankBetween = (endLine: number, startLine: number): boolean => {
  for (let l = endLine + 1; l < startLine; l++) if ((sourceLines[l - 1] ?? '').trim() === '') return true;
  return false;
};

/** While slides are made: a picture written at the end (or the start) of a paragraph of text is a picture beside that text. */
let splitImages = false;
/** The pictures of the diagrams, while `parseDoc` runs. */
let diagrams: Readonly<Record<string, DiagramImage>> | null = null;

const hasWords = (nodes: Node[]): boolean => nodes.some((k) => !((k.type === 'text' && (k.value ?? '').trim() === '') || k.type === 'break'));

/**
 * A paragraph that holds a picture: the picture alone (with the `{…}` after it, if any) is an image block. With
 * `splitImages` (slides), a picture at the end of a paragraph of text becomes text with a picture on its right, and one
 * at the start a picture on the left of the text. A picture in the middle of a sentence stays in the sentence.
 */
function pictureParagraph(kids: Node[]): Block[] | null {
  const at = kids.map((k, i) => (k.type === 'image' ? i : -1)).filter((i) => i >= 0);
  if (at.length !== 1) return null;
  const i = at[0]!;
  const img = kids[i]!;
  let after = kids.slice(i + 1);
  let attrs: ImageAttrs = {};
  const t0 = after[0];
  if (t0 && t0.type === 'text') {
    const m = /^\s*\{([^}]*)\}/.exec(t0.value ?? '');
    if (m) {
      attrs = parseImageAttrs(m[1]!);
      const rest = (t0.value ?? '').slice(m[0].length);
      after = rest.trim() === '' ? after.slice(1) : [{ ...t0, value: rest }, ...after.slice(1)];
    }
  }
  const before = kids.slice(0, i);
  const textBefore = hasWords(before);
  const textAfter = hasWords(after);
  const picture = (side?: 'left' | 'right'): Block => {
    const a: ImageAttrs = { ...attrs };
    if (!a.side && side) a.side = side;
    const b: Block = { t: 'image', alt: img.alt ?? '', url: img.url ?? '' };
    if (a.side) b.side = a.side;
    if (a.orient) b.orient = a.orient;
    const { side: _s, orient: _o, ...more } = a;
    if (Object.keys(more).length) b.attrs = more;
    return b;
  };
  const trimmed = (nodes: Node[]): Inline[] => {
    const list = inlines(nodes);
    while (list.length && list[list.length - 1]!.text.trim() === '' && !list[list.length - 1]!.br && list[list.length - 1]!.note === undefined) list.pop();
    while (list.length && list[0]!.text.trim() === '' && !list[0]!.br && list[0]!.note === undefined) list.shift();
    if (list.length) list[list.length - 1] = { ...list[list.length - 1]!, text: list[list.length - 1]!.text.replace(/\s+$/, '') };
    if (list.length) list[0] = { ...list[0]!, text: list[0]!.text.replace(/^\s+/, '') };
    return list;
  };
  if (!textBefore && !textAfter) return [picture()];
  if (!splitImages) return null;
  if (textBefore && !textAfter) return [{ t: 'para', inlines: trimmed(before) }, picture('right')];
  if (!textBefore && textAfter) return [picture('left'), { t: 'para', inlines: trimmed(after) }];
  return null;
}

type TableBlock = Extract<Block, { t: 'table' }>;
type Align = 'left' | 'right' | 'center' | null;

/**
 * What an export uses of a table's `<!-- cave-table: … -->` line (the editor writes it right under the table): the
 * alignment of a list table's columns (`align=left,,right`) and the rows and columns whose text runs upwards
 * (`vertical=r1,c2`, counted from 1, the header being row 1). Null when the text is not such a line.
 */
export function tableMeta(html: string): { align: Align[]; vrows: boolean[]; vcols: boolean[] } | null {
  const m = /^\s*<!--\s*cave-table:\s*(.*?)\s*-->\s*$/.exec(html);
  if (!m) return null;
  const get = (key: string): string => new RegExp(`(?:^|\\s)${key}=(\\S*)`).exec(m[1]!)?.[1] ?? '';
  const vrows: boolean[] = [];
  const vcols: boolean[] = [];
  for (const part of get('vertical').split(',')) {
    const v = /^([rc])(\d{1,4})$/i.exec(part.trim());
    if (v && Number(v[2]) > 0) (v[1]!.toLowerCase() === 'r' ? vrows : vcols)[Number(v[2]) - 1] = true;
  }
  const align = get('align') === '' ? [] : get('align').split(',').map((a): Align => {
    const t = a.trim().toLowerCase();
    return t === 'left' || t === 'l' ? 'left' : t === 'right' || t === 'r' ? 'right' : t === 'center' || t === 'centre' || t === 'c' ? 'center' : null;
  });
  return { align, vrows: Array.from(vrows, Boolean), vcols: Array.from(vcols, Boolean) };
}

/** The vertical rows and columns of a table's line of settings put on the table. */
function applyVertical(table: TableBlock, meta: ReturnType<typeof tableMeta>): void {
  if (meta?.vrows.some(Boolean)) table.vrows = meta.vrows;
  if (meta?.vcols.some(Boolean)) table.vcols = meta.vcols;
}

/** The text of blocks as one run of inlines, a line break between the blocks (what reads a table cell as text gets). */
export function flatInlines(bs: readonly Block[]): Inline[] {
  const out: Inline[] = [];
  const add = (xs: Inline[]): void => {
    if (xs.length === 0) return;
    if (out.length > 0) out.push({ text: '', br: true });
    out.push(...xs);
  };
  for (const b of bs) {
    if (b.t === 'para' || b.t === 'heading') add(b.inlines);
    else if (b.t === 'quote' || b.t === 'div') add(flatInlines(b.blocks));
    else if (b.t === 'list') for (const it of b.items) add(flatInlines(it.blocks));
    else if (b.t === 'code') add([{ text: b.text, code: true }]);
    else if (b.t === 'table') add(flatInlines([b.head, ...b.rows].flat().map((c): Block => ({ t: 'para', inlines: c }))));
  }
  return out;
}

const isComment = (n: Node): boolean => n.type === 'html' && /^<!--[\s\S]*-->$/.test((n.value ?? '').trim());

/**
 * A list table: what a `::: table` block holds when it is a list of rows, each a list of cells, instead of a pipe table.
 * Each cell is Markdown of its own (paragraphs, headings, lists…); the first row is the header. A cell of only `<` or `^`
 * joins the cell before it or above it, as in a pipe table. Null when the block holds anything else.
 */
function listTable(kids: Node[], markers: Map<number, Marker>): TableBlock | null {
  const content = kids.filter((k) => !isComment(k));
  const list = content[0];
  if (content.length !== 1 || list?.type !== 'list') return null;
  const items = list.children ?? [];
  if (items.length === 0 || !items.every((it) => it.children?.length === 1 && it.children[0]!.type === 'list')) return null;
  const grid = items.map((it) => (it.children![0]!.children ?? []).map((li) => li.children ?? []));
  const width = Math.max(1, ...grid.map((r) => r.length));
  const markOf = (c: Node[] | undefined): string => {
    const p = c?.length === 1 && c[0]!.type === 'paragraph' ? c[0]!.children : undefined;
    const v = p?.length === 1 && p[0]!.type === 'text' ? (p[0]!.value ?? '').trim() : '';
    return v === JOIN_LEFT ? '<' : v === JOIN_UP ? '^' : '';
  };
  const marks = grid.map((r) => Array.from({ length: width }, (_, k) => markOf(r[k])));
  const keep = splitImages;
  splitImages = false; // a picture in a cell stays where it is written
  const cells = grid.map((r) => Array.from({ length: width }, (_, k) => (r[k] ? blocks(r[k], markers) : [])));
  splitImages = keep;
  const j = marks.some((r) => r.some(Boolean)) ? resolveJoins(marks) : null;
  // a place that is part of a cell holds nothing; a mark that joins nothing stays as its text
  if (j?.any) cells.forEach((r, i) => r.forEach((_, k) => {
    if (j.span[i]![k] === null) r[k] = [];
  }));
  const flat = cells.map((r) => r.map(flatInlines));
  const metaNode = kids.find((k) => k.type === 'html' && tableMeta(k.value ?? '') !== null);
  const meta = metaNode ? tableMeta(metaNode.value ?? '') : null;
  const table: TableBlock = {
    t: 'table',
    head: flat[0]!,
    rows: flat.slice(1),
    align: Array.from({ length: width }, (_, k) => meta?.align[k] ?? null),
    cells,
    ...(j?.any ? { spans: j.span } : {}),
  };
  applyVertical(table, meta);
  return table;
}

function blocks(input: Node[] | undefined, markers: Map<number, Marker>): Block[] {
  const nodes = input && input.some((x) => x.type === 'html' && /^<!--cn-(div|end)/.test((x.value ?? '').trim())) ? groupDivs(input) : input;
  const out: Block[] = [];
  // A paragraph that a block quote interrupts goes on after the quote when no blank line comes between: `flow` is true
  // while that could still be the case (after a paragraph, and after a quote that touches it).
  let flow = false;
  // The same after a list or a block quote: a line holding only `<!-- -->` right under it ends it (so the text below is not
  // part of its last item, or of the quote) and prints nothing; a paragraph that touches that line goes on with the paragraph
  // above the list or the quote.
  let listFlow = false; // a list that followed a paragraph (or touches one) and no blank line since
  let bridged = false; // the comment line was met right after such a list
  let prev: Node | null = null;
  const all = nodes ?? [];
  for (let at = 0; at < all.length; at++) {
    const n = all[at]!;
    const touches = !!prev && !!prev.position && !!n.position && !blankBetween(prev.position.end.line, n.position.start.line);
    const isMark = n.type === 'html' && /^<!--\s*-->$/.test((n.value ?? '').trim());
    const continued = (n.type === 'paragraph' && prev?.type === 'blockquote' && flow && touches) || (n.type === 'paragraph' && bridged && touches);
    // (after a block quote that goes on a paragraph: the same, so the text under the comment is not pulled into the quote)
    bridged = isMark && touches && (listFlow || (prev?.type === 'blockquote' && flow));
    listFlow = n.type === 'list' ? flow && touches : isMark ? bridged : false;
    flow = n.type === 'paragraph' ? true : n.type === 'blockquote' ? flow && touches : false;
    prev = n;
    switch (n.type) {
      case 'heading': out.push({ t: 'heading', level: Math.min(6, n.depth ?? 1), inlines: inlines(n.children) }); break;
      case 'paragraph': {
        const pic = pictureParagraph(n.children ?? []);
        if (pic) out.push(...pic);
        else out.push({ t: 'para', inlines: inlines(n.children), ...(continued ? { cont: true } : {}) });
        break;
      }
      case 'blockquote': {
        const keep = splitImages;
        splitImages = false; // a picture inside a quotation or a list item stays where it is written
        out.push({ t: 'quote', blocks: blocks(n.children, markers) });
        splitImages = keep;
        break;
      }
      case 'cnDiv': {
        const [cls = '', q = ''] = (n.value ?? '').split(' ::');
        const attrs = Object.fromEntries(new URLSearchParams(q));
        const classes = cls.split(' ').filter(Boolean);
        const lt = classes.includes('table') ? listTable(n.children ?? [], markers) : null;
        out.push({ t: 'div', classes, blocks: lt ? [lt] : blocks(n.children, markers), ...(Object.keys(attrs).length ? { attrs } : {}) });
        break;
      }
      case 'code':
        if (n.lang === 'view') break; // a database view is drawn live in the app; it has nothing to print
        {
          const lang = (n.lang ?? '').toLowerCase();
          const image = DIAGRAM_LANGS.includes(lang) ? diagrams?.[diagramKey(n.value ?? '')] : undefined;
          if (image) {
            out.push({ t: 'diagram', lang, source: n.value ?? '', image });
            break;
          }
        }
        out.push({ t: 'code', text: n.value ?? '', lang: n.lang ?? '' });
        break;
      case 'thematicBreak': out.push({ t: 'hr' }); break;
      case 'list': {
        const first = n.children?.[0]?.position?.start.line;
        const mk = first !== undefined ? markers.get(first) : undefined;
        const keep = splitImages;
        splitImages = false;
        out.push({
          t: 'list',
          ordered: !!n.ordered,
          kind: n.ordered ? mk?.kind ?? 'decimal' : 'decimal',
          start: n.ordered ? (mk ? mk.value : n.start ?? 1) : 1,
          items: (n.children ?? []).map((li) => ({ blocks: blocks(li.children, markers), checked: li.checked ?? null })),
        });
        splitImages = keep;
        break;
      }
      case 'table': {
        // a cell of only the stand-in of `<` or `^` (see markJoins) joins the cell before it or above it
        const markOf = (c: Node): string => {
          const kids = c.children ?? [];
          const v = kids.length === 1 && kids[0]!.type === 'text' ? (kids[0]!.value ?? '').trim() : '';
          return v === JOIN_LEFT ? '<' : v === JOIN_UP ? '^' : '';
        };
        const marks = (n.children ?? []).map((r) => (r.children ?? []).map(markOf));
        const rows = (n.children ?? []).map((r) => (r.children ?? []).map((c) => inlines(c.children)));
        // as GitHub reads tables: every row has as many cells as the header, short rows padded and extra cells ignored
        const width = Math.max(rows[0]?.length ?? 0, 1);
        const fit = (r: Inline[][]): Inline[][] => Array.from({ length: width }, (_, i) => r[i] ?? []);
        const fitted = rows.map(fit);
        const table: Extract<Block, { t: 'table' }> = { t: 'table', head: fitted[0] ?? fit([]), rows: fitted.slice(1), align: n.align ?? [] };
        if (marks.some((r) => r.some(Boolean))) {
          const j = resolveJoins(fitted.map((r, i) => r.map((_, k) => marks[i]?.[k] ?? '')));
          if (j.any) {
            // a place that is part of a cell holds nothing; a mark that joins nothing stays as its text
            fitted.forEach((r, i) => r.forEach((_, k) => {
              if (j.span[i]![k] === null) r[k] = [];
            }));
            table.spans = j.span;
          }
        }
        // the line of settings right under the table: rows and columns whose text runs upwards
        const next = all[at + 1];
        if (next?.type === 'html' && next.position && n.position && next.position.start.line === n.position.end.line + 1) applyVertical(table, tableMeta(next.value ?? ''));
        out.push(table);
        break;
      }
      case 'html': {
        if ((n.value ?? '').trim() === '<!--cn-pagebreak-->') {
          out.push({ t: 'pagebreak' });
          break;
        }
        const toc = /^<!--cn-toc(?: (\d+))?-->$/.exec((n.value ?? '').trim());
        if (toc) {
          out.push({ t: 'toc', entries: [], ...(toc[1] ? { levels: Number(toc[1]) } : {}) }); // filled in once every heading is known (see fillToc)
          break;
        }
        const v = (n.value ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(HTML_TAG, '').trim();
        if (v) out.push({ t: 'para', inlines: [{ text: v }] });
        break;
      }
      case 'yaml': case 'toml': case 'definition': case 'footnoteDefinition': break;
      default: if (n.children) out.push(...blocks(n.children, markers));
    }
  }
  return out;
}

/**
 * In Markdown only a list that starts at 1 may follow a line of text without a blank line between; "3. next" right under a
 * paragraph is more of the paragraph. The editor shows such a line as a list item, so the export does too: a blank line is put
 * before a numbered line that starts at another number when it comes straight after a line of plain text. Code blocks, the
 * front matter, and lines that continue a list item or a quote are left alone.
 */
export function separateNumberedLists(markdown: string): string {
  const lines = markdown.split('\n');
  const out: string[] = [];
  let fence: string | null = null;
  let front = lines[0] !== undefined && /^---[ \t]*$/.test(lines[0]) && lines.slice(1).some((l) => /^(---|\.\.\.)[ \t]*$/.test(l));
  lines.forEach((line, i) => {
    if (front) {
      if (i > 0 && /^(---|\.\.\.)[ \t]*$/.test(line)) front = false;
      out.push(line);
      return;
    }
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (f) {
      if (fence === null) fence = f[1]![0]!;
      else if (f[1]![0] === fence) fence = null;
      out.push(line);
      return;
    }
    if (fence === null) {
      const m = /^( {0,3})(\d{1,9})[.)][ \t]+\S/.exec(line);
      const prev = out[out.length - 1];
      if (m && Number(m[2]) !== 1 && prev !== undefined && prev.trim() !== '' && !/^(\s*([-*+]|\d{1,9}[.)])[ \t]|\s*>|\s*\||\s*#|\t| {2,}\S)/.test(prev) && !/^\s*(---+|\*\*\*+|<!--)/.test(prev)) out.push('');
    }
    out.push(line);
  });
  return out.join('\n');
}

/**
 * A line indented to an item's text right under a line of an item nested in it is back in the outer item (as the editor shows
 * it), not more of the nested item's paragraph as Markdown's lazy lines would have it: a blank line is put before it.
 */
export function separateReturnedLines(markdown: string): string {
  const lines = markdown.split('\n');
  const out: string[] = [];
  let fence: string | null = null;
  let front = lines[0] !== undefined && /^---[ \t]*$/.test(lines[0]) && lines.slice(1).some((l) => /^(---|\.\.\.)[ \t]*$/.test(l));
  // the items open at this line: the columns of their markers and of their text
  const items: Array<{ mark: number; text: number }> = [];
  const colOf = (lead: string): number => {
    let c = 0;
    for (const ch of lead) c = ch === '\t' ? c + 4 - (c % 4) : c + 1;
    return c;
  };
  lines.forEach((line, i) => {
    if (front) {
      if (i > 0 && /^(---|\.\.\.)[ \t]*$/.test(line)) front = false;
      out.push(line);
      return;
    }
    const f = /^[ \t]*(`{3,}|~{3,})/.exec(line);
    if (f || fence !== null) {
      if (f && fence === null) fence = f[1]![0]!;
      else if (f && f[1]![0] === fence) fence = null;
      out.push(line);
      return;
    }
    if (line.trim() === '') {
      out.push(line);
      return;
    }
    const lead = /^[ \t]*/.exec(line)![0];
    const col = colOf(lead);
    const item = /^([ \t]*)([-*+]|\d{1,9}[.)]|[A-Za-z]{1,8}[.)])([ \t]+)\S/.exec(line);
    if (item) {
      while (items.length > 0 && items[items.length - 1]!.text > col) items.pop();
      const spaces = colOf(item[1]! + item[2]! + item[3]!) - colOf(item[1]! + item[2]!);
      items.push({ mark: col, text: col + item[2]!.length + Math.min(spaces, 4) });
      out.push(line);
      return;
    }
    const inner = items[items.length - 1];
    if (inner && inner.text > col) {
      while (items.length > 0 && items[items.length - 1]!.text > col) items.pop();
      const prev = out[out.length - 1];
      // back at the text of an item further out, right under a line of the nested one
      if (items.length > 0 && prev !== undefined && prev.trim() !== '') out.push('');
    }
    out.push(line);
  });
  return out.join('\n');
}

type HeadingBlock = Extract<Block, { t: 'heading' }>;

/** Every heading of a document, in order, and each table of contents with the heading right above it. */
function headingsOf(bs: Block[]): { headings: HeadingBlock[]; tables: Array<{ toc: Extract<Block, { t: 'toc' }>; own: HeadingBlock | null }> } {
  const headings: HeadingBlock[] = [];
  const tables: Array<{ toc: Extract<Block, { t: 'toc' }>; own: HeadingBlock | null }> = [];
  const walk = (list: Block[]): void => {
    list.forEach((b, i) => {
      const before = list[i - 1];
      if (b.t === 'heading') headings.push(b);
      else if (b.t === 'toc') tables.push({ toc: b, own: before?.t === 'heading' ? before : null });
      else if (b.t === 'quote' || b.t === 'div') walk(b.blocks);
      else if (b.t === 'list') for (const it of b.items) walk(it.blocks);
    });
  };
  walk(bs);
  return { headings, tables };
}

/** The tables of contents of a document filled in, and the headings they list given an `id` to link to. */
function fillToc(bs: Block[], given?: ReadonlyArray<{ level: number; text: string }>): void {
  const { headings, tables } = headingsOf(bs);
  if (tables.length === 0) return;
  headings.forEach((h, i) => (h.id = `h-${i + 1}`));
  const text = (h: HeadingBlock): string => plainText(h.inlines.map((i) => (i.br ? { text: ' ' } : i))).replace(/\s+/g, ' ').trim();
  for (const { toc, own } of tables) {
    toc.entries = given
      ? tocEntries(given, own ? given.find((g) => g.level === own.level && g.text === text(own)) ?? null : null, toc.levels ?? null).map(({ heading, depth }) => ({ depth, level: heading.level, text: heading.text, id: '' }))
      : tocEntries(headings, own, toc.levels ?? null).filter(({ heading }) => text(heading) !== '').map(({ heading, depth }) => ({ depth, level: heading.level, text: text(heading), id: heading.id! }));
  }
}

/** A table of contents as a bulleted list (on a slide), other blocks as they are. */
export function tocAsList(b: Block): Block {
  if (b.t === 'div') return { ...b, blocks: b.blocks.map(tocAsList) };
  if (b.t !== 'toc') return b;
  const at = (i: number, depth: number): { items: ListItem[]; next: number } => {
    const items: ListItem[] = [];
    while (i < b.entries.length && b.entries[i]!.depth >= depth) {
      const item: ListItem = { blocks: [{ t: 'para', inlines: [{ text: b.entries[i]!.text }] }], checked: null };
      const sub = at(i + 1, depth + 1);
      if (sub.items.length > 0) item.blocks.push({ t: 'list', ordered: false, kind: 'decimal', start: 1, items: sub.items });
      items.push(item);
      i = sub.next;
    }
    return { items, next: i };
  };
  return { t: 'list', ordered: false, kind: 'decimal', start: 1, items: at(0, 0).items };
}

/** Whether a page has a table of contents. */
export const hasToc = (markdown: string): boolean => hasTocLine(markdown);

/** The headings of a page as a table of contents on one of its slides needs them. */
export const pageHeadings = (markdown: string): Array<{ level: number; text: string }> => headingsOf(parseDoc(markdown)).headings.map((h) => ({ level: h.level, text: plainText(h.inlines).trim() })).filter((h) => h.text !== '');

/** Read Markdown (frontmatter, lists of every kind, tables, task items) into blocks. */
export function parseDoc(markdown: string, opts: { splitImages?: boolean; /** pictures of the page's diagrams, by `diagramKey` of their text: a diagram without one stays code */ diagrams?: Readonly<Record<string, DiagramImage>>; /** the abbreviations and headings of the whole page, when `markdown` is only a part of it (a slide) */ whole?: { abbreviations: ReadonlyMap<string, string>; headings: ReadonlyArray<{ level: number; text: string }> } } = {}): Block[] {
  splitImages = opts.splitImages === true;
  diagrams = opts.diagrams ?? null;
  // characters that cannot be written in XML (and would make Word report a damaged file) are dropped
  let source = markdown.replace(/\r\n?/g, '\n');
  // the lines that give abbreviations their meaning are not part of the text
  const own = abbreviationsOf(source);
  if (own.lines.length > 0) {
    const gone = new Set(own.lines);
    source = source.split('\n').filter((_l, i) => !gone.has(i)).join('\n');
  }
  abbreviations = abbreviationMatcher(opts.whole?.abbreviations ?? own.terms);
  const clean = separateReturnedLines(separateNumberedLists(source)).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
  // a page that begins with a horizontal rule is not front matter: the rule needs a closing fence and a non-blank line after it
  const lead = /^---[ \t]*\n([^\n]*)/.exec(clean);
  const hasFence = /^---[ \t]*\n(?:[\s\S]*?\n)?(?:---|\.\.\.)[ \t]*(?:\n|$)/.test(clean);
  const { text, markers } = shadow(lead && (lead[1]!.trim() === '' || !hasFence) ? clean.replace(/^---/, '***') : clean);
  const tree = unified().use(remarkParse).use(remarkFrontmatter, ['yaml']).use(remarkGfm).parse(text) as unknown as Node;
  noteOrder = new Map();
  criticSeq = 0;
  sourceLines = text.split('\n');
  const defs = new Map<string, Node>();
  for (const n of tree.children ?? []) if (n.type === 'footnoteDefinition' && n.identifier !== undefined && !defs.has(n.identifier)) defs.set(n.identifier, n);
  // footnotes written inside a `::: count` block are counted in the word count (the others never are)
  const counted = new Set<string>();
  const open: boolean[] = [];
  for (const n of tree.children ?? []) {
    const v = n.type === 'html' ? (n.value ?? '').trim() : '';
    if (/^<!--cn-div/.test(v)) open.push((/^<!--cn-div ([^:]*?)(?: ::.*)?-->$/.exec(v)?.[1] ?? '').split(/\s+/).includes('count'));
    else if (/^<!--cn-end/.test(v)) open.length = Math.max(0, open.length - Number(/\d+/.exec(v)?.[0] ?? 1));
    else if (n.type === 'footnoteDefinition' && n.identifier !== undefined && open.includes(true)) counted.add(n.identifier);
  }
  const out = blocks(tree.children, markers);
  fillToc(out, opts.whole?.headings);
  if (noteOrder.size > 0) {
    const items = [...noteOrder.keys()].map((id) => {
      const def = defs.get(id);
      return def ? blocks(def.children, markers) : [{ t: 'para', inlines: [{ text: '(this footnote has no text)', italic: true }] } as Block];
    });
    const ids = [...noteOrder.keys()];
    out.push({ t: 'notes', items, ids, ...(ids.some((id) => counted.has(id)) ? { counted: ids.map((id) => counted.has(id)) } : {}) });
  }
  return out;
}

/** Text of a run of inlines. */
export const plainText = (items: Inline[]): string => items.map((i) => i.text).join('');


/**
 * A `---` line right under a line of text ends a slide, as it does anywhere else: it is not read as the underline of a heading
 * (shown to the parser as `***`, which cannot be one). Not in code or the front matter.
 */
function dashesCut(text: string): string {
  const lines = text.split('\n');
  let k = 0;
  if (/^---[ \t]*$/.test(lines[0] ?? '')) {
    const end = lines.findIndex((l, i) => i > 0 && /^(?:---|\.\.\.)[ \t]*$/.test(l));
    if (end > 0) k = end + 1;
  }
  let fence: string | null = null;
  for (; k < lines.length; k++) {
    const f = /^[ \t]*(`{3,}|~{3,})/.exec(lines[k]!);
    if (f) fence = fence === null ? f[1]![0]! : fence === f[1]![0] ? null : fence;
    else if (fence === null && /^ {0,3}---[ \t]*$/.test(lines[k]!)) lines[k] = lines[k]!.replace('---', '***');
  }
  return lines.join('\n');
}

/**
 * Where a page's slides begin and end: the lines of the horizontal rules that stand on their own at the top level of the
 * page (a `---` inside a code block, a table or the front matter is not a break). Lines are 1-based.
 */
export function slideBreaks(markdown: string): { lines: string[]; breaks: number[]; cuts: number[]; bodyStart: number } {
  const clean = markdown.replace(/\r\n?/g, '\n');
  const lead = /^---[ \t]*\n([^\n]*)/.exec(clean);
  const hasFence = /^---[ \t]*\n(?:[\s\S]*?\n)?(?:---|\.\.\.)[ \t]*(?:\n|$)/.test(clean);
  const { text } = shadow(dashesCut(lead && (lead[1]!.trim() === '' || !hasFence) ? clean.replace(/^---/, '***') : clean));
  const tree = unified().use(remarkParse).use(remarkFrontmatter, ['yaml']).use(remarkGfm).parse(text) as unknown as Node;
  const breaks: number[] = [];
  const cuts: number[] = [];
  let bodyStart = 1;
  let depth = 0; // inside a `::: name` block
  let prev: string | null = null; // the kind of the block before, in the current slide
  for (const n of tree.children ?? []) {
    if (n.type === 'yaml' && n.position) {
      bodyStart = n.position.end.line + 1;
      prev = null;
    } else if (n.type === 'thematicBreak' && n.position) {
      breaks.push(n.position.start.line);
      prev = null;
    } else if (n.type === 'html' && /^<!--cn-div/.test((n.value ?? '').trim())) depth++;
    else if (n.type === 'html' && /^<!--cn-end/.test((n.value ?? '').trim())) depth = Math.max(0, depth - Number(/\d+/.exec(n.value ?? '')?.[0] ?? 1));
    else if (n.type === 'html' && (n.value ?? '').trim() === '<!--cn-pagebreak-->') {
      // a `+++` ends a slide, like a `---` does (inside a `::: name` block it is nothing)
      if (depth === 0 && n.position) {
        breaks.push(n.position.start.line);
        prev = null;
      }
    }
    else if (depth > 0 || n.type === 'footnoteDefinition' || n.type === 'definition') continue;
    else {
      // a heading that comes after something that is not a heading starts a new slide (no rule needed)
      if (n.type === 'heading' && prev !== null && prev !== 'heading' && n.position) cuts.push(n.position.start.line);
      prev = n.type;
    }
  }
  return { lines: clean.split('\n'), breaks, cuts, bodyStart };
}
