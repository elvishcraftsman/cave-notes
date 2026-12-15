import { abbreviationsOf } from '@cave-notes/core-md/abbr';
import { type Block, type DiagramImage, divSpec, pageHeadings, parseDoc, slideBreaks, tocAsList } from './doc';
import type { ImageAttrs } from './slideImages';

/**
 * Slides. A page whose front matter says `presentation: true` is a presentation: horizontal rules (`---`) on a line of their
 * own separate the slides. Any other page can hold slides in blocks marked `slide` (`::: slide` … `:::`): only what is in
 * them is cut into slides, the same way. Each slide's blocks are sorted into kinds, and the kinds decide the layout.
 */

/** Where the slides of a page are: the whole page (a presentation), or only its `::: slide` blocks. */
export type SlideMode = 'page' | 'blocks';

/** A `::: slide` block: the lines of its fences (1-based; `close` is one past the last line when it is never closed) and how far its lines are indented as a block (its fence's indent, or the text of the list item it follows when its fence is not indented past the item's marker, so that it breaks the list). */
export interface SlideBlockRange {
  open: number;
  close: number;
  indent: number;
}

/**
 * The `::: slide` blocks of a page (`::: slide`, `::: {.slide}`, with other classes too), outside code and the front matter.
 * One inside another slide block is part of that one. A fence may be indented, as it is in a list item.
 */
export function slideBlocks(markdown: string): SlideBlockRange[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out: SlideBlockRange[] = [];
  const stack: Array<{ len: number; slide: boolean; open: number; indent: number }> = [];
  let i = 0;
  if (/^---[ \t]*$/.test(lines[0] ?? '')) {
    for (let j = 1; j < lines.length; j++) {
      if (/^(---|\.\.\.)[ \t]*$/.test(lines[j]!)) {
        i = j + 1;
        break;
      }
    }
  }
  let code: string | null = null;
  // as the exports read it (see `shadow` in doc.ts): a block whose fence follows a list item without being indented to its text
  // is not the item's, and its lines lose the indent up to the item's text
  let itemCol: number | null = null;
  let markerCol = 0;
  const closeTo = (depth: number, line: number): void => {
    while (stack.length > depth) {
      const top = stack.pop()!;
      if (top.slide && !stack.some((x) => x.slide)) out.push({ open: top.open, close: line, indent: top.indent });
    }
  };
  for (; i < lines.length; i++) {
    const text = lines[i]!;
    const c = /^[ \t]*(`{3,}|~{3,})/.exec(text);
    if (c) {
      code = code === null ? c[1]![0]! : code === c[1]![0] ? null : code;
      continue;
    }
    if (code !== null) continue;
    const col = /^[ \t]*/.exec(text)![0].replace(/\t/g, '    ').length;
    const item = /^([ \t]*)([-*+]|\d{1,9}[.)]|[A-Za-z]{1,8}[.)])([ \t]+)\S/.exec(text);
    if (item) {
      markerCol = item[1]!.replace(/\t/g, '    ').length;
      itemCol = markerCol + item[2]!.length + Math.min(item[3]!.length, 4);
    } else if (text.trim() !== '' && col === 0 && !stack.length && !/^:{3,}/.test(text)) itemCol = null;
    const many = /^[ \t]*(:{3,}(?:[ \t]+:{3,})+)[ \t]*$/.exec(text);
    if (many) {
      closeTo(Math.max(0, stack.length - many[1]!.split(/[ \t]+/).length), i + 1);
      continue;
    }
    const f = /^([ \t]*)(:{3,})[ \t]*(.*?)[ \t]*:*[ \t]*$/.exec(text);
    if (!f) continue;
    const len = f[2]!.length;
    if (f[3] === '') {
      const at = stack.map((x) => x.len).lastIndexOf(len);
      if (at >= 0) closeTo(at, i + 1);
      continue;
    }
    const fence = f[1]!.replace(/\t/g, '    ').length;
    stack.push({ len, slide: divSpec(f[3]!).classes.includes('slide'), open: i + 1, indent: !stack.length && itemCol !== null && fence <= markerCol ? itemCol : fence });
  }
  closeTo(0, lines.length + 1);
  return out.sort((a, b) => a.open - b.open);
}

/** Whether a page has any `::: slide` blocks. */
export const hasSlideBlocks = (markdown: string): boolean => /^[ \t]*:{3,}[ \t]*(?:\{[^}\n]*\.slide\b|[^{\n]*\bslide\b)/m.test(markdown) && slideBlocks(markdown).length > 0;

/** The footnotes, link addresses and abbreviations given in some lines (outside code), each with the lines that go on with it. */
function definitionsIn(lines: string[]): string[] {
  const out: string[] = [];
  let code: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const fence = /^[ \t]*(`{3,}|~{3,})/.exec(lines[i]!)?.[1]![0];
    if (fence) code = code === null ? fence : code === fence ? null : code;
    if (fence || code !== null || !/^ {0,3}(?:\*\[[^\]]+\] ?:|\[[^\]]+\]:)/.test(lines[i]!)) continue;
    out.push('', lines[i]!);
    if (!/^ {0,3}\[\^/.test(lines[i]!)) continue;
    // a footnote goes on in the lines right under it, and after a blank line in those that are indented
    for (let k = i + 1; k < lines.length; k++) {
      const next = lines[k]!;
      if (next.trim() === '' ? !/^(?: {4}|\t)/.test(lines.slice(k).find((l) => l.trim() !== '') ?? '') : !/^(?: {2}|\t)/.test(next) && (lines[k - 1]!.trim() === '' || /^ {0,3}(?:[#>:`~*+-]|\[[^\]]+\]:|\d+[.)] )/.test(next))) break;
      out.push(next);
      i = k;
    }
  }
  return out;
}

/**
 * A page without its `::: slide` blocks, for an export of the page alone: nothing of a slide is left, its headings are in no
 * table of contents, and its notes are not printed. What the rest of the page needs from a block stays (the text of a footnote
 * that is referred to outside it, say). A page break or a rule on both sides of a block becomes one, so no empty page is left.
 */
export function withoutSlides(markdown: string): string {
  const ranges = hasSlideBlocks(markdown) ? slideBlocks(markdown) : [];
  if (ranges.length === 0) return markdown;
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  let body = 0; // where the text starts, after the front matter
  if (/^---[ \t]*$/.test(lines[0]!)) body = lines.findIndex((l, i) => i > 0 && /^(---|\.\.\.)[ \t]*$/.test(l)) + 1;
  const GONE = '<!--cn-slides-->'; // (not the bare comment that joins two lists) keeps the paragraphs and lists on either side apart, as the block did
  const out: string[] = [];
  const definitions: string[] = [];
  let at = 0;
  for (const r of ranges) {
    out.push(...lines.slice(at, r.open - 1), '', `${/^[ \t]*/.exec(lines[r.open - 1]!)![0]}${GONE}`, '');
    definitions.push(...definitionsIn(lines.slice(r.open, r.close - 1).map((l) => dedent(l, r.indent))));
    at = r.close;
  }
  out.push(...lines.slice(at));
  const blank = (l: string): boolean => l.trim() === '' || l.trim() === GONE;
  const mark = (i: number): 'break' | 'rule' | null => {
    if (i < body || i >= out.length) return null;
    if (/^\+\+\+[ \t]*$/.test(out[i]!)) return 'break';
    return /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(out[i]!) && (i === body || blank(out[i - 1]!)) ? 'rule' : null;
  };
  for (let i = body; i < out.length; i++) {
    if (out[i]!.trim() !== GONE) continue;
    let up = i - 1;
    let down = i + 1;
    while (up >= body && blank(out[up]!)) up--;
    while (down < out.length && blank(out[down]!)) down++;
    const above = mark(up);
    const below = mark(down);
    // the one under the block goes when there is one above it too, or nothing; the one above when nothing is left under it
    if (below !== null && (up < body || above === below)) {
      out[down] = '';
      i--; // look again: there may be a block under that one as well
    } else if (above !== null && down >= out.length) {
      out[up] = '';
      i--;
    } else i = down - 1;
  }
  return [...out, ...definitions].join('\n');
}

/**
 * What a block of a slide is. `landscape` and `portrait` are images (by their shape); `quote` is a block quote that is the
 * slide's only text (with a line after it that starts with a dash, its source, as a `caption`); `text` is anything else that
 * is not a heading, image or caption.
 */
export type SlideKind = 'title' | 'subtitle' | 'text' | 'text-left' | 'text-right' | 'landscape' | 'portrait' | 'caption' | 'quote';

export const SLIDE_KINDS: SlideKind[] = ['title', 'subtitle', 'text', 'text-left', 'text-right', 'landscape', 'portrait', 'caption', 'quote'];

/** Layouts that were renamed: the old name still works, in a page, a rule or a theme. */
const LAYOUT_ALIASES: Record<string, string> = { content: 'title-content' };

/** A layout's name as the themes have it (`content`, its old name, is `title-content`). */
export const layoutName = (name: string): string => LAYOUT_ALIASES[name] ?? name;

export interface SlideBlock {
  kind: SlideKind;
  /** from a `left` / `right` (or `column-left` / `column-right`) block, or `{.left}` after an image */
  side?: 'left' | 'right';
  /**
   * The side came from a plain `left` or `right` block, which means "that column if the layout has one, otherwise that
   * alignment" (as `right` means in an export). A `column-…` block only ever means the column.
   */
  sideAligns?: boolean;
  /** paragraph styles the slide shows for the text: `align-left` … `align-justify`, `noindent` */
  styles?: string[];
  blocks: Block[];
  /** a picture's pixel size, when the page could measure it */
  natural?: { w: number; h: number };
}

/** The picture that fills the whole slide behind everything (`![](sky.jpg){.background}`). */
export interface SlideBackground {
  url: string;
  alt: string;
  attrs: ImageAttrs;
}

/** A presenter's note: a footnote labelled `note` (`[^note]`, `[^note2]`, …), shown only in the presenter window. */
export interface SlideNote {
  letter: string;
  blocks: Block[];
}

export interface Slide {
  index: number;
  /** the lines of the page this slide is made of (1-based, both included) */
  from: number;
  to: number;
  /** the layout the slide asks for with `:::: {layout=name}` around it, if any */
  manual: string | null;
  blocks: SlideBlock[];
  /** the picture behind the slide, if it has one */
  background: SlideBackground | null;
  /** the presenter's notes of this slide, lettered a, b, … aa, ab in the order they are referred to */
  notes: SlideNote[];
  /** footnote number (as in the blocks' references) → its letter, for the notes only */
  noteLetters: Record<number, string>;
}

export interface SlideOptions {
  /** the pixel size of an image, to tell portrait from landscape (unknown: landscape) */
  imageSize?: (url: string) => { w: number; h: number } | null;
  /** pictures of the diagrams, as for `parseDoc` */
  diagrams?: Readonly<Record<string, DiagramImage>>;
  /** the whole page (a presentation, the default) or only its `::: slide` blocks */
  mode?: SlideMode;
}

/** The definitions of footnotes (`[^id]: text`, with their indented lines) found anywhere in the text. */
function footnoteDefinitions(text: string): string[] {
  const out: string[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (!/^ {0,3}\[\^[^\]]+\]:/.test(lines[i]!)) continue;
    let end = i;
    while (end + 1 < lines.length && (/^(?: {4}|\t)\S/.test(lines[end + 1]!) || (lines[end + 1]!.trim() === '' && /^(?: {4}|\t)\S/.test(lines[end + 2] ?? '')))) end++;
    out.push(lines.slice(i, end + 1).join('\n'));
    i = end;
  }
  return out;
}

const withoutDefinitions = (text: string): string => {
  const defs = new Set(footnoteDefinitions(text));
  return defs.size ? text.split('\n').filter((l) => ![...defs].some((d) => d.split('\n').includes(l))).join('\n') : text;
};

/** a, b, … z, aa, ab, … */
export function noteLetter(k: number): string {
  let n = k + 1;
  let out = '';
  while (n > 0) {
    n--;
    out = String.fromCharCode(97 + (n % 26)) + out;
    n = Math.floor(n / 26);
  }
  return out;
}

/**
 * The page cut into slides, as the lines each takes (empty slides are left out): at each horizontal rule, and before a
 * heading that follows something that is not a heading.
 */
export function splitSlides(markdown: string, mode: SlideMode = 'page'): Array<{ from: number; to: number; text: string }> {
  if (mode === 'page') return splitPage(markdown);
  // each `::: slide` block on its own: the page with everything else blanked out (so the line numbers stay the page's), and
  // the block's lines taken back to its fence's indent (a block in a list item)
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out: Array<{ from: number; to: number; text: string }> = [];
  for (const b of slideBlocks(markdown)) {
    const only = lines.map((l, k) => (k + 1 > b.open && k + 1 < b.close ? dedent(l, b.indent) : ''));
    const last = Math.min(b.close - 1, lines.length);
    for (const g of splitPage(only.join('\n'))) {
      // the blank lines around the block belong to no slide (a blank slide, beside a `---`, is still one: no lines, at its place)
      const from = Math.max(g.from, b.open + 1);
      const to = Math.min(g.to, last);
      if (from <= to) out.push({ from, to, text: only.slice(from - 1, to).join('\n') });
      else if (g.text.trim() === '') out.push({ from: Math.min(from, last + 1), to: Math.min(from, last + 1) - 1, text: '' });
    }
  }
  return out;
}

/** A line with up to `n` columns of its indent taken off. */
function dedent(line: string, n: number): string {
  let col = 0;
  let k = 0;
  while (k < line.length && col < n && (line[k] === ' ' || line[k] === '\t')) {
    col += line[k] === '\t' ? 4 - (col % 4) : 1;
    k++;
  }
  return line.slice(k);
}

function splitPage(markdown: string): Array<{ from: number; to: number; text: string }> {
  const { lines, breaks, cuts, bodyStart } = slideBreaks(markdown);
  const marks = [...breaks.map((line) => ({ line, rule: true })), ...cuts.map((line) => ({ line, rule: false }))].filter((m) => m.line >= bodyStart).sort((a, b) => a.line - b.line);
  const out: Array<{ from: number; to: number; text: string }> = [];
  let start = bodyStart;
  // whether the slide being read started at a `---` (or `+++`)
  let afterRule = false;
  // a slide with nothing but white space in it, before or after a `---` or between two, is a blank slide
  const close = (end: number, beforeRule: boolean): void => {
    const text = lines.slice(start - 1, end).join('\n');
    if (withoutDefinitions(text).trim() !== '') out.push({ from: start, to: end, text });
    else if (text.trim() === '' && (afterRule || beforeRule)) out.push({ from: start, to: Math.max(start - 1, end), text: '' });
  };
  for (const m of marks) {
    close(m.line - 1, m.rule);
    start = m.rule ? m.line + 1 : m.line;
    afterRule = m.rule;
  }
  close(lines.length, false);
  return out;
}

const isCaptionPara = (b: Block): boolean => b.t === 'para' && b.inlines.length > 0 && b.inlines.every((i) => i.italic || i.text.trim() === '');

/** A paragraph that names the source of the quote above it: it starts with a dash (`— Augustine`, `- Augustine`). */
const isAttribution = (b: Block): boolean => b.t === 'para' && /^\s*[\u2014\u2013-]\s*\S/.test(b.inlines.map((i) => i.text).join(''));

/** Sort the blocks of one slide into kinds. */
function classify(blocks: Block[], opts: SlideOptions, found: { background: SlideBackground | null }): SlideBlock[] {
  const out: SlideBlock[] = [];
  const levels = blocks.filter((b) => b.t === 'heading').map((b) => (b as { level: number }).level);
  const top = levels.length ? Math.min(...levels) : 0;
  let haveTitle = false;
  let haveSub = false;
  const attributions = new Set<Block>();
  interface Ctx {
    side?: 'left' | 'right';
    sideAligns?: boolean;
    align?: string;
    noindent?: boolean;
  }
  const extra = (c: Ctx): Partial<SlideBlock> => {
    const styles = [...(c.align ? [`align-${c.align}`] : []), ...(c.noindent ? ['noindent'] : [])];
    return { ...(c.side ? { side: c.side } : {}), ...(c.side && c.sideAligns ? { sideAligns: true } : {}), ...(styles.length ? { styles } : {}) };
  };
  const walk = (list: Block[], ctx: Ctx = {}, forceCaption = false): void => {
    const side = ctx.side;
    list.forEach((b, i) => {
      const prev = list[i - 1];
      if (b.t === 'div') {
        const c = b.classes;
        const next: Ctx = { ...ctx };
        // the last class that says something wins, as with named styles
        for (const k of c) {
          if (k === 'column-left' || k === 'column-right') { next.side = k === 'column-left' ? 'left' : 'right'; next.sideAligns = false; }
          else if (k === 'left' || k === 'right') { next.side = k; next.sideAligns = true; }
          else if (k === 'center') next.align = 'center';
          else if (/^align-(left|right|center|justify)$/.test(k)) next.align = k.slice(6);
          else if (k === 'noindent') next.noindent = true;
        }
        walk(b.blocks, next, forceCaption || c.includes('caption'));
        return;
      }
      if (b.t === 'heading' && !side) {
        if (b.level === top && !haveTitle) {
          haveTitle = true;
          out.push({ kind: 'title', blocks: [b] });
          return;
        }
        if (b.level > top && !haveSub && haveTitle) {
          haveSub = true;
          out.push({ kind: 'subtitle', blocks: [b] });
          return;
        }
      }
      if (b.t === 'image') {
        if (b.attrs?.background) {
          if (!found.background) found.background = { url: b.url, alt: b.alt, attrs: { ...b.attrs } };
          return;
        }
        const size = opts.imageSize?.(b.url) ?? null;
        const portrait = b.orient ? b.orient === 'portrait' : !!size && size.h > size.w;
        const s = b.side ?? side;
        out.push({ kind: portrait ? 'portrait' : 'landscape', ...(s ? { side: s } : {}), blocks: [b], ...(size ? { natural: size } : {}) });
        return;
      }
      if (b.t === 'para' && (forceCaption || (prev?.t === 'image' && isCaptionPara(b)))) {
        out.push({ kind: 'caption', ...extra({ ...ctx, side: undefined }), blocks: [b] });
        return;
      }
      if (b.t === 'quote' && !side) {
        out.push({ kind: 'quote', ...extra(ctx), blocks: [b] });
        return;
      }
      if (prev?.t === 'quote' && !side && isAttribution(b)) {
        attributions.add(b);
        out.push({ kind: 'caption', blocks: [b] });
        return;
      }
      if (b.t === 'hr' || b.t === 'pagebreak') return; // (a slide is a page already)
      out.push({ kind: side === 'left' ? 'text-left' : side === 'right' ? 'text-right' : 'text', ...extra(ctx), blocks: [b] });
    });
  };
  walk(blocks);
  // a quote is a slide of its own kind only when it is all the slide says (besides its title and source): with other text or
  // pictures it is text like the rest, and so is its source
  if (out.some((b) => b.kind !== 'quote' && b.kind !== 'title' && !b.blocks.some((x) => attributions.has(x))) || out.filter((b) => b.kind === 'quote').length > 1) {
    for (const b of out) if (b.kind === 'quote' || b.blocks.some((x) => attributions.has(x))) b.kind = 'text';
  }
  // neighbouring pieces of text (a paragraph and a list, say) are one block of text
  const merged: SlideBlock[] = [];
  for (const b of out) {
    const last = merged[merged.length - 1];
    if (last && last.kind === b.kind && last.side === b.side && !!last.sideAligns === !!b.sideAligns && (last.styles ?? []).join(' ') === (b.styles ?? []).join(' ') && (b.kind === 'text' || b.kind === 'text-left' || b.kind === 'text-right')) last.blocks.push(...b.blocks);
    else merged.push({ ...b, blocks: [...b.blocks] });
  }
  return merged;
}

/** The slides of a presentation page. */
export function buildSlides(markdown: string, opts: SlideOptions = {}): Slide[] {
  const defs = footnoteDefinitions(markdown.replace(/\r\n?/g, '\n')).join('\n\n');
  // abbreviations and a table of contents are about the whole page, not the one slide
  const whole = { abbreviations: abbreviationsOf(markdown).terms, headings: /\[\[\s*toc\s*\]\]/i.test(markdown) ? pageHeadings(markdown) : [] };
  return splitSlides(markdown, opts.mode ?? 'page').map((seg, index) => {
    let blocks = parseDoc(defs ? `${seg.text}\n\n${defs}` : seg.text, { splitImages: true, whole, ...(opts.diagrams ? { diagrams: opts.diagrams } : {}) }).map(tocAsList);
    // the footnotes called `note…` are the presenter's notes; the others are not shown on a slide
    const last = blocks[blocks.length - 1];
    const notes: SlideNote[] = [];
    const noteLetters: Record<number, string> = {};
    if (last && last.t === 'notes') {
      blocks = blocks.slice(0, -1);
      last.items.forEach((items, k) => {
        if (/^note/i.test(last.ids?.[k] ?? '')) {
          const letter = noteLetter(notes.length);
          notes.push({ letter, blocks: items });
          noteLetters[k + 1] = letter;
        }
      });
    }
    let manual: string | null = null;
    const only = blocks.length === 1 ? blocks[0]! : null;
    if (only && only.t === 'div' && only.attrs?.layout) {
      manual = layoutName(only.attrs.layout);
      blocks = only.blocks;
    }
    const found: { background: SlideBackground | null } = { background: null };
    const classified = classify(blocks, opts, found);
    return { index, from: seg.from, to: seg.to, manual, blocks: classified, background: found.background, notes, noteLetters };
  });
}

// ---------------------------------------------------------------- which layout a slide gets

/** One line of the table that decides layouts: if a slide's blocks fit `when` (and `sides`), it gets `layout`. */
export interface LayoutRule {
  /**
   * The kinds a slide may have, in any order. `title`: exactly one; `text+`: one or more; `text*`: any number;
   * `title?`: none or one; `text|text-left|text-right+`: one or more of any of those. `image` stands for `landscape|portrait`.
   */
  when: string[];
  /** `left` or `right`: only if there is a block marked that side (and none on the other); `both`: blocks on both sides; `none`: no sides marked. Default: any. */
  sides?: 'left' | 'right' | 'both' | 'none';
  layout: string;
}

export const DEFAULT_RULES: LayoutRule[] = [
  { when: ['title', 'subtitle'], layout: 'title' },
  { when: ['title'], layout: 'section' },
  { when: ['title?', 'quote', 'caption?'], layout: 'quote' },
  { when: ['text+'], sides: 'none', layout: 'content-only' },
  { when: ['title', 'subtitle?', 'text+'], sides: 'none', layout: 'title-content' },
  { when: ['title?', 'subtitle?', 'text|text-left|text-right*', 'image*', 'caption*'], sides: 'both', layout: 'compare' },
  { when: ['title?', 'subtitle?', 'text|text-left|text-right+', 'image', 'caption?'], sides: 'left', layout: 'image-left' },
  { when: ['title?', 'subtitle?', 'text|text-left|text-right+', 'image', 'caption?'], layout: 'image-right' },
  { when: ['title?', 'image', 'caption?'], layout: 'picture' },
  { when: ['title?', 'image+', 'caption*'], layout: 'gallery' },
  { when: ['text|text-left|text-right+'], layout: 'content-only' },
  { when: ['title', 'subtitle?', 'text|text-left|text-right+'], layout: 'title-content' },
];

interface Token {
  kinds: Set<SlideKind>;
  min: number;
  max: number;
}

function parseWhen(when: string[]): Token[] {
  const out: Token[] = [];
  for (const raw of when) {
    const m = /^([a-z|-]+)([?*+]?)$/.exec(String(raw).trim().toLowerCase());
    if (!m) continue;
    const kinds = new Set<SlideKind>();
    for (const k of m[1]!.split('|')) {
      if (k === 'image') {
        kinds.add('landscape');
        kinds.add('portrait');
      } else if ((SLIDE_KINDS as string[]).includes(k)) kinds.add(k as SlideKind);
    }
    if (!kinds.size) continue;
    const q = m[2];
    out.push({ kinds, min: q === '?' || q === '*' ? 0 : 1, max: q === '*' || q === '+' ? Infinity : 1 });
  }
  return out;
}

/** Whether a slide's kinds (and sides) fit a rule. */
export function ruleMatches(rule: LayoutRule, blocks: SlideBlock[]): boolean {
  const tokens = parseWhen(rule.when);
  const counts = tokens.map(() => 0);
  for (const b of blocks) {
    const i = tokens.findIndex((t) => t.kinds.has(b.kind));
    if (i < 0) return false;
    counts[i]!++;
  }
  if (!tokens.every((t, i) => counts[i]! >= t.min && counts[i]! <= t.max)) return false;
  const left = blocks.some((b) => b.side === 'left');
  const right = blocks.some((b) => b.side === 'right');
  switch (rule.sides) {
    case 'none': return !left && !right;
    case 'both': return left && right;
    case 'left': return left && !right;
    case 'right': return right && !left;
    default: return true;
  }
}

/** The layout for a slide: the one it asks for, else the first rule it fits (your rules, then the built-in ones), else `content`. */
export function chooseLayout(slide: Slide, rules: LayoutRule[] = []): string {
  if (slide.manual) return layoutName(slide.manual);
  for (const r of [...rules, ...DEFAULT_RULES]) if (ruleMatches(r, slide.blocks)) return layoutName(r.layout);
  return 'title-content';
}

/** Clean the layout rules written in YAML (`when` as a list or a comma-separated text). Wrong lines are left out. */
export function cleanRules(raw: unknown): LayoutRule[] {
  if (!Array.isArray(raw)) return [];
  const out: LayoutRule[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const when = Array.isArray(o.when) ? o.when.map(String) : typeof o.when === 'string' ? o.when.split(/[,\s]+/).filter(Boolean) : [];
    if (typeof o.layout !== 'string' || !/^[A-Za-z][\w-]{0,39}$/.test(o.layout) || !when.length) continue;
    const sides = o.sides === 'left' || o.sides === 'right' || o.sides === 'both' || o.sides === 'none' ? o.sides : undefined;
    out.push({ when, layout: o.layout, ...(sides ? { sides } : {}) });
  }
  return out;
}

// ---------------------------------------------------------------- changing a slide's layout in the page

/**
 * The page with slide number `index` given another layout, by wrapping its lines in `:::: {layout=name}` … `::::` (an
 * existing wrapper is changed; `null` takes the wrapper away, so the rules decide again).
 */
export function setSlideLayout(markdown: string, index: number, layout: string | null, mode: SlideMode = 'page'): string {
  const seg = splitSlides(markdown, mode)[index];
  if (!seg) return markdown;
  const nl = markdown.includes('\r\n') ? '\r\n' : '\n';
  const lines = markdown.split(/\r?\n/);
  let a = seg.from - 1;
  let b = seg.to - 1;
  while (a <= b && lines[a]!.trim() === '') a++;
  while (b >= a && lines[b]!.trim() === '') b--;
  // a slide in a `::: slide` block of a list item is indented: its wrapper is too
  const pad = /^[ \t]*/.exec(lines[a] ?? '')![0];
  const wrapped = /^[ \t]*:{4,}\s*\{[^}]*layout\s*=/.test(lines[a] ?? '') && /^[ \t]*:{4,}\s*$/.test(lines[b] ?? '');
  if (wrapped) {
    if (layout) lines[a] = `${pad}:::: {layout=${layout}}`;
    else {
      lines.splice(b, 1);
      lines.splice(a, 1);
    }
  } else if (layout) {
    lines.splice(b + 1, 0, `${pad}::::`);
    lines.splice(a, 0, `${pad}:::: {layout=${layout}}`);
  }
  return lines.join(nl);
}
