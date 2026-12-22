import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { shadowInput } from './listMarkers';
import { type Extension, Text } from '@codemirror/state';
import { divLinesOf, unclosedFencesOf } from './divs';
import type { BlockContext, InlineContext, Line, MarkdownConfig } from '@lezer/markdown';

const CLOSING = /^(---|\.\.\.)[ \t]*$/m;

/**
 * Leading YAML frontmatter ("---" ... "---" at the very top) becomes one Frontmatter node, so its
 * lines are not mistaken for a thematic break and a setext heading.
 */
const Frontmatter: MarkdownConfig = {
  defineNodes: [{ name: 'Frontmatter', block: true }],
  parseBlock: [
    {
      name: 'Frontmatter',
      before: 'HorizontalRule',
      parse(cx: BlockContext, ln: Line): boolean {
        if (cx.lineStart !== 0 || ln.text.trimEnd() !== '---') return false;
        // @lezer/markdown does not expose the document text on BlockContext, but it is there at runtime.
        const input = (cx as unknown as { input?: { read(from: number, to: number): string; length: number } }).input;
        if (!input) return false;
        const rest = input.read(cx.lineStart + ln.text.length, Math.min(input.length, cx.lineStart + 200_000));
        if (!CLOSING.test(rest.replace(/^\r?\n/, ''))) return false; // unclosed: just a thematic break
        const start = cx.lineStart;
        while (cx.nextLine()) {
          if (/^(---|\.\.\.)[ \t]*$/.test(ln.text)) {
            const end = cx.lineStart + ln.text.length;
            cx.nextLine();
            cx.addElement(cx.elt('Frontmatter', start, end));
            return true;
          }
        }
        cx.addElement(cx.elt('Frontmatter', start, cx.lineStart));
        return true;
      },
    },
  ],
};

const TITLE_TAIL = /^\S+\s+(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^)\\]|\\.)*\))$/;

/**
 * `[text](Some folder/file.png)`: a destination with spaces is no link in CommonMark, but it is how a path is
 * written by hand, so it is read as one (an image with a leading `!`). `<angle>` destinations and ones with a
 * title are left to the standard parser. The label is taken as plain text.
 */
const SpacedDestination: MarkdownConfig = {
  parseInline: [
    {
      name: 'SpacedDestination',
      before: 'Link',
      parse(cx: InlineContext, next: number, pos: number): number {
        const image = next === 33 && cx.char(pos + 1) === 91;
        if (next !== 91 && !image) return -1;
        const open = image ? pos + 1 : pos;
        const text = cx.slice(open, cx.end);
        let depth = 0;
        let close = -1;
        for (let i = 0; i < text.length && text[i] !== '\n'; i++) {
          const ch = text[i];
          if (ch === '\\') i++;
          else if (ch === '[') depth++;
          else if (ch === ']' && --depth === 0) {
            close = i;
            break;
          }
        }
        if (close < 0 || text[close + 1] !== '(') return -1;
        let paren = 0;
        let end = -1;
        for (let i = close + 2; i < text.length && text[i] !== '\n'; i++) {
          const ch = text[i];
          if (ch === '\\') i++;
          else if (ch === '(') paren++;
          else if (ch === ')') {
            if (paren === 0) {
              end = i;
              break;
            }
            paren--;
          }
        }
        if (end < 0) return -1;
        const inner = text.slice(close + 2, end);
        const trimmed = inner.trim();
        if (!trimmed.includes(' ') || trimmed.startsWith('<') || TITLE_TAIL.test(trimmed)) return -1;
        const urlFrom = open + close + 2 + (inner.length - inner.trimStart().length);
        const urlTo = urlFrom + trimmed.length;
        return cx.addElement(
          cx.elt(image ? 'Image' : 'Link', pos, open + end + 1, [
            cx.elt('LinkMark', pos, open + 1),
            cx.elt('LinkMark', open + close, open + close + 1),
            cx.elt('LinkMark', open + close + 1, open + close + 2),
            cx.elt('URL', urlFrom, urlTo),
            cx.elt('LinkMark', open + end, open + end + 1),
          ]),
        );
      },
    },
  ],
};

/**
 * CommonMark lets only a list that starts at 1 interrupt a paragraph (so that a wrapped line like "2026. A good year" is not
 * taken for a list). Here a numbered list can start at any number right under a paragraph line, as in the other note apps.
 * (Lettered and Roman markers reach the parser as numbers, so they work the same way.)
 */
const NumberedListInterrupts: MarkdownConfig = {
  parseBlock: [
    {
      name: 'NumberedListInterrupt',
      // it parses nothing itself: it only tells the parser where a paragraph ends
      parse: () => false,
      endLeaf(_cx, line) {
        if (line.indent - line.baseIndent >= 4) return false; // indented that far it is code, not a list
        return /^\d{1,9}[.)](?:[ \t]|$)/.test(line.text.slice(line.pos));
      },
    },
  ],
};

/**
 * A line indented to the text of an item, right under a line of an item nested in it, is back in the outer item (a paragraph
 * of its own there), not more of the nested item's text, as CommonMark's lazy continuation would have it:
 *
 *     1. one
 *        - two
 *        more of one
 */
const BackToItem: MarkdownConfig = {
  parseBlock: [
    {
      name: 'BackToItem',
      parse: () => false,
      endLeaf(cx, line) {
        // the line is lazy (it does not reach the innermost open block) but it does reach an item further out
        const depth = (line as unknown as { depth: number }).depth;
        if (depth >= cx.depth || depth < 1) return false;
        // at that item's text (or a space past it): one indented more is nearer the nested item's, and stays its text
        return cx.parentType(depth - 1).name === 'ListItem' && line.indent - line.baseIndent <= 1;
      },
    },
  ],
};

const TABLE_START = /^[^\n]*\|[^\n]*\n[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*(?:\n|$)/;

/**
 * A line of `+++` is a page break: a block of its own that ends whatever it follows (a paragraph, a list item, a table),
 * so the text after it is not part of them. And a line of dashes or equal signs under a table is a rule, not the underline
 * of a heading made of the whole table.
 */
const PageBreak: MarkdownConfig = {
  defineNodes: [{ name: 'PageBreak', block: true }],
  parseBlock: [
    {
      name: 'PageBreak',
      before: 'HorizontalRule',
      parse(cx: BlockContext, ln: Line): boolean {
        if (ln.indent - ln.baseIndent >= 4 || !/^\+\+\+[ \t]*$/.test(ln.text.slice(ln.pos))) return false;
        const from = cx.lineStart + ln.pos;
        const to = cx.lineStart + ln.text.length;
        cx.nextLine();
        cx.addElement(cx.elt('PageBreak', from, to));
        return true;
      },
      endLeaf(_cx, line, leaf) {
        const t = line.text.slice(line.pos);
        if (/^\+\+\+[ \t]*$/.test(t)) return true;
        return /^(?:-+|=+)[ \t]*$/.test(t) && TABLE_START.test(leaf.content);
      },
    },
  ],
};

const FENCE_LINE = /^:{3,}/;
const DASHES = /^---[ \t]*$/;

/**
 * What the parser needs to know about the `::: name` blocks of the text being parsed (it reads lines one at a time, and
 * cannot see where a block ends): by the start of each line
 * - `owned`: a line of a block that belongs to the list item it follows (its fence is indented past the item's marker), and
 *   the end of that item's line: the item, and the lists and items it is in, go on through the block whatever its lines'
 *   indent, a `+++` or `---` in it included
 * - `plain`: a line of a block that follows a list item but is not its (it breaks the list): text indented as the item's
 *   would be is text, not code, as the exports read it
 * - `cut`: a `---` that ends a slide even right under a line of text (in a `::: slide` block, or anywhere in a presentation),
 *   not the underline of a heading
 */
interface DivInfo {
  owned: Map<number, number>;
  plain: Set<number>;
  cut: Set<number>;
  /** the starts of opening fences that nothing closes: text, not fences */
  text: Set<number>;
}

function divInfo(text: string): DivInfo {
  const doc = Text.of(text.split('\n'));
  const info: DivInfo = { owned: new Map(), plain: new Set(), cut: new Set(), text: new Set() };
  for (const n of unclosedFencesOf(doc)) info.text.add(doc.line(n).from);
  const presentation = /^---[ \t]*\n(?:[^\n]*\n)*?presentation:[ \t]*(?:true|yes)[ \t]*\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text);
  if (presentation) {
    const after = doc.lineAt(presentation[0].length - (presentation[0].endsWith('\n') ? 1 : 0)).number;
    for (let n = after + 1; n <= doc.lines; n++) if (DASHES.test(doc.line(n).text.trim())) info.cut.add(doc.line(n).from);
  }
  for (const d of divLinesOf(doc)) {
    const line = doc.line(d.line);
    if (d.item !== null && d.owned) info.owned.set(line.from, doc.line(d.itemLine).to);
    else if (d.item !== null && d.kind === 'body') info.plain.add(line.from);
    if (d.kind === 'body' && d.classes.includes('slide') && DASHES.test(line.text.trim())) info.cut.add(line.from);
  }
  return info;
}

/** The `DivInfo` of the parse a block context belongs to. */
const infoOf = (cx: unknown): DivInfo | undefined => (cx as { input?: { cnDivs?: DivInfo } }).input?.cnDivs;
const lineStartOf = (cx: BlockContext): number => (cx as unknown as { absoluteLineStart: number }).absoluteLineStart;

/**
 * The lines of a `::: name` block (`:::` and more colons) are blocks of their own: a fence ends the paragraph above it, so a
 * block after a list item whose fence is not indented past the item's marker breaks the list, as it does in the exports (it
 * used to be read as more of the item's text, up to whatever ended that).
 */
const DivFence: MarkdownConfig = {
  defineNodes: [{ name: 'DivFence', block: true }],
  parseBlock: [
    {
      name: 'DivFence',
      before: 'HorizontalRule',
      parse(cx: BlockContext, ln: Line): boolean {
        if (ln.indent - ln.baseIndent >= 4 || !FENCE_LINE.test(ln.text.slice(ln.pos))) return false;
        if (infoOf(cx)?.text.has(lineStartOf(cx))) return false; // an opening fence that nothing closes is text
        const from = cx.lineStart + ln.pos;
        const to = cx.lineStart + ln.text.length;
        cx.nextLine();
        cx.addElement(cx.elt('DivFence', from, to));
        return true;
      },
      endLeaf(cx, line) {
        const t = line.text.slice(line.pos);
        if (FENCE_LINE.test(t)) return !infoOf(cx)?.text.has(lineStartOf(cx));
        // a `---` that cuts a slide is not a heading's underline
        return DASHES.test(t) && !!infoOf(cx)?.cut.has(lineStartOf(cx));
      },
    },
  ],
};

/** GitHub-flavoured Markdown plus frontmatter. */
export function markdownSupport(): Extension {
  const support = markdown({ base: markdownLanguage, extensions: [Frontmatter, SpacedDestination, NumberedListInterrupts, BackToItem, PageBreak, DivFence], addKeymap: true });
  // Lettered and Roman list markers: the parser is shown them as numbers of the same width (see listMarkers.ts).
  const parser = support.language.parser as unknown as { createParse(input: never, ...rest: never[]): unknown };
  const create = parser.createParse.bind(parser) as (...a: unknown[]) => unknown;
  const p = support.language.parser as unknown as {
    nodeSet: { types: Array<{ name: string; id: number }> };
    skipContextMarkup: Record<number, (bl: { from: number; value: number }, cx: BlockContext, line: Line) => boolean>;
    blockParsers: Array<((cx: BlockContext, line: Line) => unknown) | undefined>;
    blockNames: string[];
  };
  parser.createParse = ((input: { length: number; read(from: number, to: number): string }, ...rest: never[]) => {
    const text = input.read(0, input.length);
    const shadow = shadowInput(input as never) as ReturnType<typeof shadowInput> & { cnDivs?: DivInfo };
    if (/^[ \t]*:{3,}/m.test(text) || /^presentation:/m.test(text)) shadow.cnDivs = divInfo(text);
    return create(shadow, ...rest);
  }) as unknown as typeof parser.createParse;
  // The lines of a block that belongs to a list item keep the item (and the lists it is in) going, whatever their indent.
  const typeId = (name: string): number => p.nodeSet.types.find((t) => t.name === name)!.id;
  for (const name of ['ListItem', 'OrderedList', 'BulletList']) {
    const id = typeId(name);
    const own = p.skipContextMarkup[id]!;
    p.skipContextMarkup = { ...p.skipContextMarkup };
    p.skipContextMarkup[id] = (bl, cx, line) => {
      const end = infoOf(cx)?.owned.get(lineStartOf(cx));
      if (end !== undefined && bl.from <= end) {
        if (name === 'ListItem') line.moveBaseColumn(Math.min(line.indent, line.baseIndent + bl.value));
        return true;
      }
      return own(bl, cx, line);
    };
  }
  // Text in a block that follows a list item without being its, indented as the item's text would be, is not code.
  const code = p.blockNames.indexOf('IndentedCode');
  const indented = p.blockParsers[code];
  if (indented) p.blockParsers[code] = (cx, line) => (infoOf(cx)?.plain.has(lineStartOf(cx)) ? false : indented(cx, line));
  return support;
}
