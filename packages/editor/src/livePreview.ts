import { splitAbbreviations } from '@cave-notes/core-md/abbr';
import { abbreviationsIn } from './abbreviations';
import { FootnoteDefWidget, FootnoteRefWidget, footnoteDisplay, footnoteScanOf } from './footnotes';
import { markerWidth } from './listWidth';
import { syntaxTree } from '@codemirror/language';
import { countColumn, type EditorState, type Extension, Facet, StateEffect, type Range } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { blockWidgets } from './blocks';
import { type DivLine, divLinesOf } from './divs';
import { tableCopy } from './tables';
import { isHierarchical, listConfig, listDepth, rootListOf } from './lists';

/**
 * Live preview: Markdown syntax is hidden except where the cursor is. Block markers (heading
 * hashes, quote bars, list bullets) are revealed for the line being edited; inline syntax
 * (emphasis, code, links, wikilinks) is revealed while the selection touches that construct.
 */
import { EMPTY_TAGS, INLINE_TAGS, inlineAttributes, parseTag } from './htmlSafe';

export type LinkStatus = 'ok' | 'broken' | 'ambiguous' | 'unknown';

export interface LivePreviewOptions {
  /** Status of a wikilink by its written target (e.g. "Grace#Sub"), to style broken links. */
  linkStatus?: (raw: string) => LinkStatus;
  /** Turn an image path from the note into a loadable URL, or null to show the alt text instead. */
  resolveAsset?: (href: string) => string | null;
}

/**
 * True in the state of a page shown fully rendered, as in the built-in documentation: no syntax is ever revealed
 * (not at the cursor, not in focus), and the lines of fenced blocks that hold only the ``` marks are hidden.
 */
export const fullRender = Facet.define<boolean, boolean>({ combine: (v) => v.some(Boolean) });

/** Re-run decorations after external data (link statuses) changed. */
export const refreshPreview = StateEffect.define<null>();

const WIKILINK = /(!?)\[\[([^[\]\n]+)\]\]/g;
/** `automation:rule-id`: the destination of a button that runs an automation rule (letters, digits and - _ . as in a rule's id) */
export const AUTOMATION_LINK = /^automation:\s*([A-Za-z0-9][\w.-]{0,63})\s*$/i;
/** width in em of the marker column of a bullet item: numbered items get the same room unless their marker is longer */
const HIDDEN_FOR_WIKILINKS = new Set(['InlineCode', 'FencedCode', 'CodeBlock', 'Frontmatter', 'HTMLBlock', 'CommentBlock', 'HTMLTag']);

/** Where an abbreviation is not looked for: code, properties, and the parts of links and tags that are not read. */
const NO_ABBREVIATIONS = new Set(['InlineCode', 'FencedCode', 'CodeBlock', 'Frontmatter', 'HTMLBlock', 'CommentBlock', 'HTMLTag', 'URL', 'LinkReference', 'LinkTitle', 'LinkLabel']);

// ---------------------------------------------------------------- widgets

/** The small “H2” after a heading that is an item of a list: it is drawn about the size of the text, so its level shows. */
class HeadingTagWidget extends WidgetType {
  constructor(readonly level: number) {
    super();
  }
  override eq(o: HeadingTagWidget): boolean {
    return o.level === this.level;
  }
  override toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = 'cm-list-heading-tag';
    el.textContent = `H${this.level}`;
    el.setAttribute('aria-label', `heading level ${this.level}`);
    return el;
  }
  override ignoreEvent(): boolean {
    return false;
  }
}

class BulletWidget extends WidgetType {
  constructor(readonly glyph = '\u2022') {
    super();
  }
  override eq(other: BulletWidget): boolean {
    return other.glyph === this.glyph;
  }
  override toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = 'cm-bullet';
    el.textContent = this.glyph;
    return el;
  }
}

/** At the end of the one attribute line shown while the attributes are folded: how many more there are. Clicking puts the cursor there, which opens them. */
class AttributesMoreWidget extends WidgetType {
  constructor(readonly count: number) {
    super();
  }
  override eq(other: AttributesMoreWidget): boolean {
    return other.count === this.count;
  }
  override toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = 'cm-frontmatter-more';
    el.textContent = `+${this.count} more`;
    return el;
  }
  override ignoreEvent(): boolean {
    return false;
  }
}

class CheckboxWidget extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly pos: number,
  ) {
    super();
  }
  override eq(other: CheckboxWidget): boolean {
    return other.checked === this.checked && other.pos === this.pos;
  }
  override toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = this.checked;
    box.className = 'cm-task-checkbox';
    box.setAttribute('aria-label', this.checked ? 'Completed' : 'Not completed');
    box.addEventListener('mousedown', (e) => e.preventDefault());
    box.addEventListener('click', (e) => {
      e.preventDefault();
      const from = this.pos;
      const current = view.state.doc.sliceString(from, from + 3);
      if (!/^\[[ xX]\]$/.test(current)) return;
      view.dispatch({ changes: { from: from + 1, to: from + 2, insert: this.checked ? ' ' : 'x' } });
    });
    return box;
  }
  override ignoreEvent(): boolean {
    return false;
  }
}

class ImageWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string,
  ) {
    super();
  }
  override eq(other: ImageWidget): boolean {
    return other.src === this.src && other.alt === this.alt;
  }
  override toDOM(): HTMLElement {
    // The widget's own root element must never be swapped: the editor would read the swap as typing and write the
    // replacement text ("🖼 name") into the page in place of the image link. Only what is inside the wrapper changes.
    const wrap = document.createElement('span');
    wrap.className = 'cm-image-wrap';
    const img = document.createElement('img');
    img.className = 'cm-image';
    img.src = this.src;
    img.alt = this.alt;
    img.draggable = false;
    img.addEventListener('error', () => {
      const fallback = document.createElement('span');
      fallback.className = 'cm-image-missing';
      fallback.textContent = this.alt ? `🖼 ${this.alt}` : '🖼 image not found';
      img.replaceWith(fallback);
    });
    wrap.append(img);
    return wrap;
  }
}

/** `<br>` in a line of text: the text goes on under it. */
class HtmlBreakWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }
  override toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = 'cm-html-br';
    return el;
  }
}

/** The element an inline tag's text is drawn in: the tag itself where the browser gives it a meaning, else a span. */
const HTML_MARK_TAG: Record<string, string> = Object.fromEntries(
  ['b', 'strong', 'i', 'em', 'u', 's', 'del', 'ins', 'mark', 'small', 'sub', 'sup', 'kbd', 'abbr', 'q', 'cite', 'code', 'var', 'samp', 'dfn', 'time', 'bdi'].map((t) => [t, t]),
);

const HIDE = Decoration.replace({});
/** Hides the marks of emphasis and code (`*`, `**`, `~~`, backticks) as text drawn at no size, not as a replaced range: a replaced range has a
 *  zero-width image after it, and the browser may break the line there, leaving a `(` or `)` alone on the other line. */
const HIDE_INLINE = Decoration.mark({ class: 'cm-hidden-mark' });
const line = (cls: string): Decoration => Decoration.line({ class: cls });
/** The text of a heading line (see `headingText`); not styled. */
const HEADING_TEXT = Decoration.mark({ class: 'cm-heading-text' });
const mark = (cls: string, attributes?: Record<string, string>): Decoration =>
  Decoration.mark({ class: cls, ...(attributes ? { attributes } : {}) });

// ---------------------------------------------------------------- the computation

/** Decorations for the given document ranges. Pure: used by the plugin and by tests. */
export function computeDecorations(
  state: EditorState,
  ranges: ReadonlyArray<{ from: number; to: number }>,
  options: LivePreviewOptions = {},
  /** false while the editor is not focused: nothing is "being edited", so all syntax stays hidden */
  reveal = true,
): DecorationSet {
  const out: Array<Range<Decoration>> = [];
  const doc = state.doc;
  let divSet: Map<number, DivLine> | null = null; // the lines of `::: name` blocks, found when first asked for (see divLine)
  const sel = state.selection.ranges;
  const full = state.facet(fullRender);
  if (full) reveal = false;

  // A bulleted list that follows the hierarchy draws a different bullet at each level (decided once per list tree).
  const hierarchical = new Map<number, boolean>();
  const bulletGlyph = (item: SyntaxNode): string => {
    const list = item.parent;
    const root = list ? rootListOf(list) : null;
    if (!list || !root) return '\u2022';
    let hier = hierarchical.get(root.from);
    if (hier === undefined) {
      hier = isHierarchical(state, root);
      hierarchical.set(root.from, hier);
    }
    if (!hier) return '\u2022';
    const glyphs = state.facet(listConfig).bulletGlyphs;
    return glyphs[listDepth(list) % glyphs.length] ?? '\u2022';
  };

  const touches = (from: number, to: number): boolean => reveal && sel.some((r) => r.from <= to && r.to >= from);
  const activeLine = (pos: number): boolean => {
    if (!reveal) return false;
    const n = doc.lineAt(pos).number;
    return sel.some((r) => doc.lineAt(r.from).number <= n && doc.lineAt(r.to).number >= n);
  };
  /** The lines an item has laid out (see decorateListItem). */
  const itemLines = new Set<number>();
  const add = (d: Decoration, from: number, to?: number): void => {
    out.push(to === undefined ? d.range(from) : d.range(from, to));
  };
  const hide = (from: number, to: number): void => {
    if (to > from) add(HIDE, from, to);
  };
  const hideInline = (from: number, to: number): void => {
    if (to > from) add(HIDE_INLINE, from, to);
  };
  const lines = (from: number, to: number, cls: string): void => {
    for (let n = doc.lineAt(from).number; n <= doc.lineAt(Math.max(from, to - 1)).number; n++) {
      add(line(cls), doc.line(n).from);
    }
  };
  // The editor guesses the height of the lines it has not drawn from a short line of plain text on screen. A heading shown as
  // its text (`# Title`, with the cursor in it) is such a line, but taller and wider-lettered than the body: the guess for the
  // whole page would grow by half again or more, and the page would leap when the heading is drawn as a heading again. Its
  // text is put in a span of its own, which the editor does not measure.
  const headingText = (from: number, to: number): void => {
    for (let n = doc.lineAt(from).number; n <= doc.lineAt(Math.max(from, to - 1)).number; n++) {
      const l = doc.line(n);
      if (l.to > l.from) add(HEADING_TEXT, l.from, l.to);
    }
  };

  // closing HTML tags already drawn as part of their pair
  const htmlDone = new Set<number>();

  const tree = syntaxTree(state);
  for (const range of ranges) {
    tree.iterate({
      from: range.from,
      to: range.to,
      enter: (ref) => {
        const node = ref.node;
        const name = ref.name;
        const { from, to } = ref;

        // ---- headings
        if (/^ATXHeading[1-6]$/.test(name)) {
          const level = name.slice(-1);
          const m = node.getChild('HeaderMark');
          // a heading that is an item of a list (`4. # The sufficiency of Scripture`) stays in line with the list: the size goes
          // on its text, not on the line (whose indent is in em), and a small tag says what level it is
          if (node.parent?.name === 'ListItem') {
            lines(from, to, 'cm-list-heading');
            const textFrom = m ? Math.min(m.to + 1, to) : from;
            if (to > textFrom) add(mark(`cm-list-heading-text cm-lh${level}`), textFrom, to);
            if (m && !activeLine(from)) {
              hide(m.from, Math.min(m.to + 1, doc.lineAt(m.from).to));
              add(Decoration.widget({ widget: new HeadingTagWidget(Number(level)), side: 1 }), to);
            }
            return;
          }
          lines(from, to, `cm-heading cm-h${level}`);
          headingText(from, to);
          if (m && !activeLine(from)) hide(m.from, Math.min(m.to + 1, doc.lineAt(m.from).to));
          return;
        }
        if (/^SetextHeading[12]$/.test(name)) {
          lines(from, to, `cm-heading cm-h${name.slice(-1)}`);
          headingText(from, to);
          return;
        }

        switch (name) {
          case 'Frontmatter': {
            lines(from, to, 'cm-frontmatter');
            // Folded: only the first attribute shows (with how many more there are) until the cursor is put in the block, so
            // a page with many attributes does not push its text down the screen. Not in a fully rendered page.
            const first = doc.lineAt(from).number;
            const last = doc.lineAt(Math.max(from, to - 1)).number;
            const inner: number[] = [];
            for (let n = first + 1; n < last; n++) if (doc.line(n).text.trim() !== '') inner.push(n);
            if (!full && inner.length > 1 && last - first >= 2) {
              const opened = sel.some((r) => reveal && r.to >= doc.line(first + 1).from && r.from <= to);
              if (!opened) {
                const shown = inner[0]!;
                for (let n = first; n <= last; n++) {
                  if (n === shown) continue;
                  const l = doc.line(n);
                  add(line('cm-fence-hidden'), l.from);
                  hide(l.from, l.to);
                }
                add(Decoration.widget({ widget: new AttributesMoreWidget(inner.length - 1), side: 1 }), doc.line(shown).to);
              }
            }
            return false;
          }
          case 'FencedCode': {
            // a fence right after a list item's marker (`2. ```js`): that line stays the item's, the code box starts under it
            const open = doc.lineAt(from);
            const afterMarker = doc.sliceString(open.from, from).trim() !== '';
            const boxFrom = afterMarker && open.number < doc.lines ? doc.line(open.number + 1).from : from;
            if (boxFrom <= Math.max(from, to - 1)) {
              lines(boxFrom, to, 'cm-codeblock');
              add(line('cm-codeblock-first'), doc.lineAt(boxFrom).from);
              add(line('cm-codeblock-last'), doc.lineAt(Math.max(from, to - 1)).from);
            }
            if (full) {
              // the opening line (``` and the language) and the closing line carry nothing to read: hide them (but not a marker)
              const marks = node.getChildren('CodeMark');
              if (afterMarker) hide(from, open.to);
              else {
                add(line('cm-fence-hidden'), open.from);
                hide(open.from, open.to);
              }
              const last = marks.length > 1 ? marks[marks.length - 1] : null;
              if (last && doc.lineAt(last.from).number > open.number) {
                const close = doc.lineAt(last.from);
                add(line('cm-fence-hidden'), close.from);
                hide(close.from, close.to);
              }
              return false;
            }
            for (const m of node.getChildren('CodeMark')) add(mark('cm-fence'), m.from, m.to);
            return false;
          }
          case 'CodeBlock':
            lines(from, to, 'cm-codeblock');
            return false;
          case 'HorizontalRule':
            lines(from, to, 'cm-hr-line');
            if (!activeLine(from)) hide(from, to);
            return false;
          case 'Blockquote':
            lines(from, to, 'cm-quote');
            return;
          case 'QuoteMark':
            if (!activeLine(from)) hide(from, Math.min(to + 1, doc.lineAt(from).to));
            return;
          case 'ListItem':
            decorateListItem(node);
            return;
          case 'ListMark': {
            // Every other state of a marker is covered by the "cm-list-prefix cm-list-mark" box that decorateListItem draws
            // (a second mark over part of the same text would split that box in two, and each half would take the minimum width).
            const parent = node.parent?.parent?.name;
            if (parent === 'BulletList' && !activeLine(from)) {
              // a task item is drawn with its checkbox alone: no bullet in front of it
              if (node.parent?.getChild('Task')) hide(from, to);
              else add(Decoration.replace({ widget: new BulletWidget(bulletGlyph(node.parent!)) }), from, to);
            }
            return;
          }
          case 'TaskMarker': {
            const checked = /\[[xX]\]/.test(doc.sliceString(from, to));
            if (checked) add(line('cm-task-done'), doc.lineAt(from).from);
            if (!activeLine(from)) add(Decoration.replace({ widget: new CheckboxWidget(checked, from) }), from, to);
            return;
          }
          case 'StrongEmphasis':
          case 'Emphasis':
          case 'Strikethrough':
          case 'InlineCode': {
            const cls = { StrongEmphasis: 'cm-strong', Emphasis: 'cm-em', Strikethrough: 'cm-strike', InlineCode: 'cm-inline-code' }[name];
            add(mark(cls as string), from, to);
            if (!touches(from, to)) {
              for (const m of node.getChildren(name === 'InlineCode' ? 'CodeMark' : name === 'Strikethrough' ? 'StrikethroughMark' : 'EmphasisMark')) {
                hideInline(m.from, m.to);
              }
            }
            return;
          }
          case 'Link': {
            decorateLink(node, touches(from, to));
            return false;
          }
          case 'Image': {
            decorateImage(node, touches(from, to));
            return false;
          }
          case 'Autolink': {
            add(mark(`cm-link${externalClass(doc.sliceString(from, to).replace(/^<|>$/g, ''))}`), from, to);
            if (!touches(from, to)) for (const m of node.getChildren('LinkMark')) hide(m.from, m.to);
            return false;
          }
          case 'URL':
            if (node.parent?.name !== 'Link' && node.parent?.name !== 'Image') add(mark(`cm-link cm-url${externalClass(doc.sliceString(from, to))}`), from, to);
            return;
          case 'LinkReference':
            if (doc.sliceString(from, from + 2) === '[^') return false; // a footnote definition: drawn by footnotes()
            add(mark('cm-link-definition'), from, to);
            return false;
          case 'HTMLTag':
            decorateHtmlTag(node);
            return false;
          case 'HTMLBlock':
          case 'CommentBlock':
            add(mark('cm-html'), from, to);
            return false;
          case 'TableDelimiter':
            add(mark('cm-table-delimiter'), from, to);
            return;
          case 'TableHeader':
            add(mark('cm-table-header'), from, to);
            return;
          default:
        }
        return;
      },
    });

    wikilinks(range.from, range.to);
    pageBreaks(range.from, range.to);
    spacesInLists(range.from, range.to);
    abbreviations(range.from, range.to);
  }

  /**
   * Abbreviations: wherever a word the page gives a meaning for (`*[HTML]: HyperText Markup Language`) stands in its text, it
   * has the meaning as a tooltip. The lines that give the meanings are dimmed, and left out of a page shown fully rendered.
   */
  function abbreviations(from: number, to: number): void {
    const { matcher, lines: defs } = abbreviationsIn(doc);
    if (defs.size === 0) return;
    const first = doc.lineAt(from).number;
    const last = doc.lineAt(Math.max(from, to)).number;
    let start = -1; // where the run of lines between two definitions starts
    const run = (end: number): void => {
      if (start < 0 || !matcher) return;
      for (const p of splitAbbreviations(doc.sliceString(start, end), matcher)) {
        if (p.meaning === undefined) continue;
        const a = start + p.from;
        let skip = false;
        for (let n: SyntaxNode | null = tree.resolveInner(a, 1); n; n = n.parent) if (NO_ABBREVIATIONS.has(n.name)) skip = true;
        if (!skip) add(mark('cm-abbr', p.meaning ? { title: p.meaning } : undefined), a, a + p.text.length);
      }
      start = -1;
    };
    for (let n = first; n <= last; n++) {
      const ln = doc.line(n);
      if (!defs.has(n)) {
        if (start < 0) start = ln.from;
        continue;
      }
      run(ln.from);
      add(line(full ? 'cm-fence-hidden' : 'cm-abbr-def'), ln.from);
      if (full) hide(ln.from, ln.to);
    }
    run(doc.line(last).to);
  }

  /** The column the text of an item starts at (a tab counting to the next multiple of 4). */
  function textColumn(item: SyntaxNode): number | null {
    const markNode = item.getChild('ListMark');
    if (!markNode) return null;
    const ln = doc.lineAt(markNode.from);
    let e = markNode.to;
    while (e < ln.to && doc.sliceString(e, e + 1) === ' ') e++;
    const markCol = countColumn(ln.text.slice(0, markNode.from - ln.from), 4);
    const len = markNode.to - markNode.from;
    return e === markNode.to ? markCol + len + 1 : Math.min(markCol + (e - markNode.from), markCol + len + 4);
  }

  /**
   * A line of only spaces under a list item (what is left when Backspace takes a marker away, or Enter is pressed on an item's
   * text) is laid out at the item's text: the item whose text it reaches, the innermost. Typing on it then starts where the
   * text will stand.
   */
  function spacesInLists(from: number, to: number): void {
    for (let n = doc.lineAt(from).number; n <= doc.lineAt(Math.max(from, to - 1)).number; n++) {
      if (itemLines.has(n)) continue;
      const ln = doc.line(n);
      if (!/^[ \t]+$/.test(ln.text)) continue;
      const col = countColumn(ln.text, 4);
      // the line with something on it above (not far)
      let above: { from: number; text: string } | null = null;
      for (let k = n - 1; k >= Math.max(1, n - 50) && !above; k--) {
        const l = doc.line(k);
        if (l.text.trim() !== '') above = l;
      }
      if (!above) continue;
      const lead = /^[ \t]*/.exec(above.text)![0].length;
      let item: SyntaxNode | null = null;
      for (let x: SyntaxNode | null = tree.resolveInner(above.from + lead, 1); x; x = x.parent) {
        if (x.name !== 'ListItem') continue;
        const c = textColumn(x);
        if (c !== null && c <= col) { item = x; break; }
      }
      if (!item) continue;
      let pad = markerWidth(item);
      for (let p = item.parent; p; p = p.parent) if (p.name === 'ListItem') pad += markerWidth(p);
      add(Decoration.line({ class: 'cm-li', attributes: { style: `padding-left:${Math.round(pad * 100) / 100}em;` } }), ln.from);
      add(mark('cm-list-indent'), ln.from, ln.to);
    }
  }

  /** A line of `+++` is a page break (the exports start a new page there): drawn as a dashed rule, plain text on the line being edited. */
  function pageBreaks(from: number, to: number): void {
    for (let n = doc.lineAt(from).number; n <= doc.lineAt(Math.max(from, to - 1)).number; n++) {
      const ln = doc.line(n);
      if (!/^ {0,3}\+\+\+[ \t]*$/.test(ln.text)) continue;
      let inCode = false;
      for (let node: SyntaxNode | null = tree.resolveInner(ln.from, 1); node; node = node.parent) {
        if (node.name === 'FencedCode' || node.name === 'CodeBlock' || node.name === 'Frontmatter') inCode = true;
      }
      if (inCode) continue;
      const idle = !activeLine(ln.from);
      add(line(idle ? 'cm-pagebreak-line cm-pagebreak-idle' : 'cm-pagebreak-line'), ln.from);
      if (idle) hide(ln.from, ln.to);
    }
  }

  /**
   * Lists: every nesting level indents by a fixed step, and a wrapped or continued line lines up with
   * the text of the first line (a hanging indent the width of the marker). The raw leading spaces
   * are collapsed to nothing so the indent depends on the depth alone.
   */
  /** Whether `pos` is in a fenced code block that is part of `item` itself (not of an item nested in it). */
  function inCodeOf(item: SyntaxNode, pos: number): boolean {
    for (let n: SyntaxNode | null = tree.resolveInner(pos, 1); n; n = n.parent) {
      if (n.name === 'FencedCode') {
        for (let p = n.parent; p; p = p.parent) if (p.name === 'ListItem') return p.from === item.from;
        return false;
      }
      if (n.name === 'ListItem') return false;
    }
    return false;
  }

  /** Line `n` of a `::: name` block (a fence, or a line inside one), or undefined. */
  function divLine(n: number): DivLine | undefined {
    if (!divSet) divSet = new Map(divLinesOf(doc).map((d) => [d.line, d]));
    return divSet.get(n);
  }

  function decorateListItem(node: SyntaxNode): void {
    const markNode = node.getChild('ListMark');
    if (!markNode) return;
    const ordered = node.parent?.name === 'OrderedList';
    const task = node.getChild('Task')?.getChild('TaskMarker') ?? null;
    const widthOf = markerWidth;
    // A nested item starts exactly where the text of the item it is under starts, whatever kind of marker that has.
    let base = 0;
    for (let p = node.parent; p; p = p.parent) if (p.name === 'ListItem') base += widthOf(p);
    const w = widthOf(node);
    const em = (n: number): string => `${Math.round(n * 100) / 100}em`;
    const first = doc.lineAt(markNode.from);
    // every line of the item but those of the lists nested in it (which their own items lay out): the text after a nested
    // list, back at the item's own indent, lines up with the item's text again
    const lastNumber = Math.max(first.number, doc.lineAt(Math.max(node.from, node.to - 1)).number);
    const inNested = new Set<number>();
    for (const list of [...node.getChildren('BulletList'), ...node.getChildren('OrderedList')]) {
      for (let k = doc.lineAt(list.from).number; k <= doc.lineAt(Math.max(list.from, list.to - 1)).number; k++) inNested.add(k);
    }
    // the column of the item's text: in a code block of the item, the spaces up to it are the list's, the rest the code's own
    const textStart = (() => {
      let e = markNode.to;
      while (e < first.to && doc.sliceString(e, e + 1) === ' ') e++;
      const markCol = markNode.from - first.from;
      return e === markNode.to ? markCol + (markNode.to - markNode.from) + 1 : Math.min(e - first.from, markCol + (markNode.to - markNode.from) + 4);
    })();
    for (let n = first.number; n <= lastNumber; n++) {
      if (inNested.has(n)) continue;
      itemLines.add(n);
      const ln = doc.line(n);
      const isFirst = n === first.number;
      const lead = /^[ \t]+/.exec(ln.text)?.[0].length ?? 0;
      const dl = isFirst ? undefined : divLine(n);
      if (dl) {
        // a line of a `::: name` block in the item (whose fence is indented past the item's marker: one that is not breaks the
        // list): its frame starts at the item's text, whatever the indent of its lines (a transparent border, so that the
        // frame, drawn in the line's padding box, starts after it), and the block's own padding puts the text inside the frame
        add(Decoration.line({ class: 'cm-li cm-li-div', attributes: { style: `border-left:calc(${Math.round((base + w) * 100) / 100} * var(--cm-text-em, 1em)) solid transparent` } }), ln.from);
        if (lead > 0) add(mark('cm-list-indent'), ln.from, ln.from + lead);
        continue;
      }
      if (!isFirst && inCodeOf(node, ln.from + lead)) {
        // a line of a code block (or diagram's text) in the item: its box starts at the item's text (measured in the text's
        // font, see --cm-text-em), and the code keeps its own indent, so Tab and Shift-Tab in it show
        // (a transparent border, not a margin: the margins of code lines are codeScroll's, for scrolling long lines sideways)
        add(Decoration.line({ class: 'cm-li cm-li-code', attributes: { style: `border-left:calc(${Math.round((base + w) * 100) / 100} * var(--cm-text-em, 1em)) solid transparent;background-clip:padding-box` } }), ln.from);
        const listPart = Math.min(lead, textStart);
        if (listPart > 0) add(mark('cm-list-indent'), ln.from, ln.from + listPart);
        continue;
      }
      // (in a `::: name` block, the list starts inside the block's frame)
      const pad = dl ? `calc(var(--div-pad, 0px) + ${em(base + w)})` : em(base + w);
      const style = `padding-left:${pad};${isFirst ? `text-indent:-${em(w)}` : ''}`;
      add(Decoration.line({ class: isFirst ? 'cm-li cm-li-first' : 'cm-li', attributes: { style } }), ln.from);
      if (lead > 0) add(mark('cm-list-indent'), ln.from, ln.from + lead);
    }
    // The marker (and the checkbox) get a fixed width, so the text always starts `w` in from the item's own indent.
    const spacesAfter = (pos: number): number => {
      let e = pos;
      while (e < first.to && doc.sliceString(e, e + 1) === ' ') e++;
      return e;
    };
    const wMarker = w - (task ? 1.5 : 0);
    if (activeLine(first.from)) {
      // raw text on the line being edited: one box over "- [ ] " keeps the text where it is
      add(mark('cm-list-prefix cm-list-mark', { style: `min-width:${em(w)}` }), markNode.from, spacesAfter((task ?? markNode).to));
    } else {
      // drawn bullets and checkboxes are as wide as their share of the prefix, so the spaces after them go
      const afterMark = spacesAfter(markNode.to);
      if (ordered) add(mark('cm-list-prefix cm-list-mark', { style: `min-width:${em(wMarker)}` }), markNode.from, afterMark);
      else if (afterMark > markNode.to) hide(markNode.to, afterMark);
      if (task) {
        const afterTask = spacesAfter(task.to);
        if (afterTask > task.to) hide(task.to, afterTask);
      }
    }
  }

  function decorateLink(node: SyntaxNode, editing: boolean): void {
    const marks = node.getChildren('LinkMark');
    const open = marks[0];
    const close = marks[1];
    const url = node.getChild('URL');
    const href = url ? doc.sliceString(url.from, url.to) : '';
    // Without a destination this is "[text]" or "[text][label]": a reference link (resolved by a
    // definition we cannot see here) or just brackets, e.g. the inside of a [[wikilink]]. Leave it alone.
    if (!url || !open || !close) {
      if (node.getChild('LinkLabel') && open && close) add(mark('cm-link'), open.to, close.from);
      return;
    }
    // `[=Label](automation:rule-id)` is a button that runs an automation rule for this page. It is always drawn as a button
    // (the `=` is optional here); one click runs it, and the cursor entering it shows the text
    const label = doc.sliceString(open.to, close.from);
    const rule = AUTOMATION_LINK.exec(href.replace(/^<|>$/g, ''));
    if (rule && !editing) {
      const eqa = /^\s*=\s?/.exec(label);
      hide(open.from, open.to + (eqa ? eqa[0].length : 0));
      add(mark('cm-link cm-wikilink-button cm-automation-button', { 'data-automation': rule[1]!, 'data-wikilink-button': '1', title: `Run the automation “${rule[1]}”` }), open.to + (eqa ? eqa[0].length : 0), close.from);
      hide(close.from, node.to);
      return;
    }
    // `[=Label](page.md)` is drawn as a button, like `[[Page|=Label]]`: one click follows it; the cursor entering it shows the text
    const eq = !editing ? /^\s*=\s?/.exec(label) : null;
    if (eq) {
      hide(open.from, open.to + eq[0].length);
      add(mark('cm-link cm-wikilink-button', { 'data-href': href, 'data-wikilink-button': '1' }), open.to + eq[0].length, close.from);
      hide(close.from, node.to);
      return;
    }
    add(mark(`cm-link${externalClass(href)}`, { 'data-href': href }), open.to, close.from);
    if (editing) {
      add(mark('cm-link-syntax'), open.from, open.to);
      add(mark('cm-link-syntax'), close.from, node.to);
    } else {
      hide(open.from, open.to);
      hide(close.from, node.to);
    }
  }

  /**
   * An inline HTML tag (`<kbd>`, `<sup>`, `<span style="…">`): a pair of allowed tags around some text draws that text as the
   * tag says, with the tags hidden until the cursor comes to them; `<br>` and `<img>` are drawn as such. Anything else stays
   * as written (see htmlSafe.ts for what is allowed).
   */
  function decorateHtmlTag(node: SyntaxNode): void {
    const { from, to } = node;
    if (htmlDone.has(from)) return; // the closing tag of a pair drawn from its opening tag
    const t = parseTag(doc.sliceString(from, to));
    if (!t || t.closing) return void add(mark('cm-html'), from, to);
    if (EMPTY_TAGS.has(t.name)) {
      const editing = touches(from, to);
      const src = t.name === 'img' && !editing && t.attrs.src && options.resolveAsset && !/^\s*(?:javascript|vbscript|data:text)/i.test(t.attrs.src) ? options.resolveAsset(t.attrs.src) : null;
      if (t.name === 'br' && !editing) add(Decoration.replace({ widget: new HtmlBreakWidget() }), from, to);
      else if (t.name === 'wbr' && !editing) hide(from, to);
      else if (src) add(Decoration.replace({ widget: new ImageWidget(src, t.attrs.alt ?? '') }), from, to);
      else add(mark('cm-html'), from, to);
      return;
    }
    if (!INLINE_TAGS.has(t.name) || t.selfClosing) return void add(mark('cm-html'), from, to);
    // its closing tag: the next one of the same name at the same level, in the same paragraph
    let depth = 0;
    let close: SyntaxNode | null = null;
    for (let n = node.nextSibling; n; n = n.nextSibling) {
      if (n.name !== 'HTMLTag') continue;
      const u = parseTag(doc.sliceString(n.from, n.to));
      if (!u || u.name !== t.name) continue;
      if (!u.closing) depth++;
      else if (depth-- === 0) {
        close = n;
        break;
      }
    }
    if (!close || close.from === to) return void add(mark('cm-html'), from, to);
    htmlDone.add(close.from);
    const tagName = HTML_MARK_TAG[t.name] ?? 'span';
    add(Decoration.mark({ tagName, class: `cm-html-${t.name}`, attributes: inlineAttributes(t.name, t.attrs) }), to, close.from);
    if (touches(from, close.to)) {
      add(mark('cm-html'), from, to);
      add(mark('cm-html'), close.from, close.to);
    } else {
      hideInline(from, to);
      hideInline(close.from, close.to);
    }
  }

  function decorateImage(node: SyntaxNode, editing: boolean): void {
    const url = node.getChild('URL');
    if (!url) return; // "![x]" without a destination: a reference, or the inside of ![[an embed]]
    let href = doc.sliceString(url.from, url.to);
    if (href.length > 1 && href.startsWith('<') && href.endsWith('>')) href = href.slice(1, -1);
    const marks = node.getChildren('LinkMark');
    const alt = marks[0] && marks[1] ? doc.sliceString(marks[0].to, marks[1].from) : '';
    const src = href && options.resolveAsset ? options.resolveAsset(href) : null;
    const singleLine = doc.lineAt(node.from).number === doc.lineAt(node.to).number;
    if (!editing && src && singleLine) {
      add(Decoration.replace({ widget: new ImageWidget(src, alt) }), node.from, node.to);
    } else if (!editing && singleLine && marks[0] && marks[1]) {
      add(mark('cm-image-alt'), marks[0].to, marks[1].from);
      hide(node.from, marks[0].to);
      hide(marks[1].from, node.to);
    } else {
      add(mark('cm-link-syntax'), node.from, node.to);
    }
  }

  function wikilinks(from: number, to: number): void {
    const start = doc.lineAt(from).from;
    const end = doc.lineAt(to).to;
    const text = doc.sliceString(start, end);
    if (!text.includes('[[')) return;
    WIKILINK.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = WIKILINK.exec(text)) !== null) {
      const a = start + m.index;
      const b = a + m[0].length;
      if (a > start && text[m.index - 1] === '\\') continue;
      let inCode = false;
      for (let n: SyntaxNode | null = tree.resolveInner(a + 1, 1); n; n = n.parent) {
        if (HIDDEN_FOR_WIKILINKS.has(n.name)) {
          inCode = true;
          break;
        }
      }
      if (inCode) continue;

      const embed = m[1] === '!';
      const inner = m[2] ?? '';
      const innerStart = a + (embed ? 3 : 2);
      const pipe = inner.indexOf('|');
      const target = (pipe < 0 ? inner : inner.slice(0, pipe)).trim();
      // Workspace::Page is a page of another workspace: marked as such, and neither broken nor ambiguous here
      const elsewhere = !embed && /^[^:/\\|#?[\]]+?\s*::\s*\S/.test(target);
      const status = elsewhere ? 'unknown' : options.linkStatus?.(target) ?? 'unknown';
      const cls = `cm-wikilink${elsewhere ? ' cm-wikilink-workspace' : ''}${status === 'broken' ? ' cm-wikilink-broken' : status === 'ambiguous' ? ' cm-wikilink-ambiguous' : ''}`;

      if (touches(a, b)) {
        add(mark(`${cls} cm-wikilink-raw`), a, b);
      } else if (pipe >= 0) {
        // `[[Page|=Label]]` is drawn as a button: one click goes to the page; the cursor entering it shows the text
        const button = /^\s*=/.test(inner.slice(pipe + 1));
        const labelFrom = innerStart + pipe + 1 + (button ? (/^\s*=\s*/.exec(inner.slice(pipe + 1))?.[0].length ?? 0) : 0);
        hide(a, labelFrom);
        add(mark(button ? `${cls} cm-wikilink-button` : cls, button ? { 'data-wikilink': target, 'data-wikilink-button': '1' } : { 'data-wikilink': target }), labelFrom, b - 2);
        hide(b - 2, b);
      } else {
        hide(a, innerStart);
        add(mark(cls, { 'data-wikilink': target }), innerStart, b - 2);
        hide(b - 2, b);
      }
    }
  }

  function footnotes(from: number, to: number): void {
    const scan = footnoteScanOf(doc);
    if (scan.refs.length === 0 && scan.defs.length === 0) return;
    const shown = footnoteDisplay(doc);
    const hasDef = new Set(scan.defs.map((d) => d.label));
    for (const r of scan.refs) {
      if (r.to < from || r.from > to) continue;
      if (touches(r.from, r.to)) add(mark('cm-footnote-raw'), r.from, r.to);
      else add(Decoration.replace({ widget: new FootnoteRefWidget(r.label, shown.ref.get(r.from) ?? '?', hasDef.has(r.label)) }), r.from, r.to);
    }
    const seen = new Set<string>();
    for (const d of scan.defs) {
      if (d.to < from || d.from > to) continue;
      const startLine = doc.lineAt(d.from).number;
      const endLine = doc.lineAt(d.to).number;
      for (let n = startLine; n <= endLine; n++) add(line('cm-footnote-def'), doc.line(n).from);
      const n = shown.def.get(d.label);
      if (n === undefined || seen.has(d.label)) continue; // not in use: stays as it is written
      seen.add(d.label);
      // the written `[^1]:` shows only when the cursor is against it or in it, not for a cursor elsewhere in the line
      if (touches(d.from, d.bodyFrom)) add(mark('cm-footnote-raw'), d.labelFrom - 2, d.bodyFrom);
      else add(Decoration.replace({ widget: new FootnoteDefWidget(d.label, n) }), d.from, d.bodyFrom);
    }
  }

  for (const range of ranges) footnotes(range.from, range.to);

  return Decoration.set(out, true);
}

// ---------------------------------------------------------------- extension

const ATOMIC = Decoration.mark({});

/**
 * The stretch from the start of each bullet item's line to the start of its text: the indent, the "-" and the
 * spaces after it. The cursor treats each as one unit, so there is a single place to stand in front of the text and
 * one arrow press crosses the marker (before, the cursor stopped between the "-" and the space).
 */
export function computeAtomicRanges(state: EditorState, ranges: ReadonlyArray<{ from: number; to: number }>): DecorationSet {
  const out: Array<Range<Decoration>> = [];
  const doc = state.doc;
  const tree = syntaxTree(state);
  for (const range of ranges) {
    tree.iterate({
      from: range.from,
      to: range.to,
      enter: (ref) => {
        if (ref.name !== 'ListItem' || ref.node.parent?.name !== 'BulletList') return;
        const markNode = ref.node.getChild('ListMark');
        if (!markNode) return;
        const line = doc.lineAt(markNode.from);
        let start = markNode.from;
        while (start > line.from && /[ \t]/.test(doc.sliceString(start - 1, start))) start--;
        let end = markNode.to;
        while (end < line.to && doc.sliceString(end, end + 1) === ' ') end++;
        if (end > start) out.push(ATOMIC.range(start, end));
      },
    });
  }
  return Decoration.set(out, true);
}


/** The mark that goes with a link to somewhere else: another workspace, or the web (each gets its own sign after the text). */
function externalClass(href: string): string {
  if (/^cave:\/\//i.test(href)) return ' cm-link-workspace';
  if (/^(https?:|mailto:|www\.)/i.test(href)) return ' cm-link-web';
  return '';
}

export function livePreview(options: LivePreviewOptions = {}): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      atomic: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = computeDecorations(view.state, view.visibleRanges, options, view.hasFocus);
        this.atomic = computeAtomicRanges(view.state, view.visibleRanges);
      }
      update(u: ViewUpdate): void {
        const refreshed = u.transactions.some((t) => t.effects.some((e) => e.is(refreshPreview)));
        if (u.docChanged || u.selectionSet || u.viewportChanged || u.focusChanged || refreshed) {
          this.decorations = computeDecorations(u.view.state, u.view.visibleRanges, options, u.view.hasFocus);
        }
        if (u.docChanged || u.viewportChanged || refreshed) this.atomic = computeAtomicRanges(u.view.state, u.view.visibleRanges);
      }
    },
    {
      decorations: (v) => v.decorations,
      provide: (p) => EditorView.atomicRanges.of((view) => view.plugin(p)?.atomic ?? Decoration.none),
    },
  );
  return [plugin, blockWidgets(), tableCopy()];
}
