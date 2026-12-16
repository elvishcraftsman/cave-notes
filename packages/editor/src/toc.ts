import { isTocLine, tocEntries, tocLevels } from '@cave-notes/core-md/toc';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { type EditorState, type Extension, type Range, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import { extractOutline, type OutlineItem } from './outline';

/** One line of a table of contents. */
export interface TocItem {
  text: string;
  slug: string;
  depth: number;
}

const CODE = new Set(['FencedCode', 'CodeBlock', 'Frontmatter', 'HTMLBlock', 'CommentBlock']);

/** The lines (from 1) of the document that are a table of contents (`${toc()}`). */
export function tocLines(state: EditorState): number[] {
  const out: number[] = [];
  let n = 0;
  for (const text of state.doc.iterLines()) {
    n++;
    if (!text.includes('${') || !isTocLine(text)) continue;
    let code = false;
    const start = text.length - text.trimStart().length;
    for (let at: { name: string; parent: unknown } | null = syntaxTree(state).resolveInner(state.doc.line(n).from + start, 1); at; at = at.parent as typeof at) if (CODE.has(at.name)) code = true;
    if (!code) out.push(n);
  }
  return out;
}

/** What the table of contents on line `line` lists. */
export function tocItems(state: EditorState, line: number, outline: OutlineItem[] = extractOutline(state)): TocItem[] {
  // the heading right above it (“Contents”), with only blank lines between, is the table's own
  const above = outline.filter((h) => h.line < line).pop() ?? null;
  let own: OutlineItem | null = above;
  if (above) for (let k = above.line + 1; k < line; k++) if (state.doc.line(k).text.trim() !== '' && !/^\s*(=+|-+)\s*$/.test(state.doc.line(k).text)) own = null;
  return tocEntries(outline, own, tocLevels(state.doc.line(line).text)).map(({ heading, depth }) => ({ text: heading.text, slug: heading.slug, depth }));
}

class TocWidget extends WidgetType {
  constructor(readonly items: TocItem[]) {
    super();
  }
  override eq(o: TocWidget): boolean {
    return o.items.length === this.items.length && o.items.every((x, i) => x.slug === this.items[i]!.slug && x.text === this.items[i]!.text && x.depth === this.items[i]!.depth);
  }
  override get estimatedHeight(): number {
    return Math.max(1, this.items.length) * 26 + 16;
  }
  override toDOM(view: EditorView): HTMLElement {
    const nav = document.createElement('nav');
    nav.className = 'cm-toc';
    nav.setAttribute('aria-label', 'Table of contents');
    if (this.items.length === 0) {
      nav.classList.add('cm-toc-empty');
      nav.textContent = 'The headings of this page will be listed here.';
    }
    for (const it of this.items) {
      const row = document.createElement('div');
      row.className = 'cm-toc-row';
      row.style.paddingLeft = `${it.depth * 1.4}em`;
      const a = document.createElement('a');
      a.className = 'cm-link cm-toc-link';
      a.href = `#${it.slug}`;
      a.textContent = it.text;
      a.addEventListener('click', (e) => {
        e.preventDefault();
        // looked up now: the page may have changed above the heading since this was drawn
        const to = extractOutline(view.state).find((h) => h.slug === it.slug);
        if (!to) return;
        view.dispatch({ selection: { anchor: to.from }, effects: EditorView.scrollIntoView(to.from, { y: 'start', yMargin: 12 }) });
        view.focus();
      });
      row.append(a);
      nav.append(row);
    }
    return nav;
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

interface Value {
  lines: number[];
  outline: OutlineItem[];
  deco: DecorationSet;
}
const EMPTY: Value = { lines: [], outline: [], deco: Decoration.none };

function draw(state: EditorState, lines: number[], outline: OutlineItem[]): Value {
  if (lines.length === 0) return EMPTY;
  const out: Array<Range<Decoration>> = [];
  for (const n of lines) {
    const ln = state.doc.line(n);
    // with the cursor on it, it is shown as written, so it can be changed or deleted
    if (!state.readOnly && state.selection.ranges.some((r) => r.from <= ln.to && r.to >= ln.from)) continue;
    out.push(Decoration.replace({ widget: new TocWidget(tocItems(state, n, outline)), block: true }).range(ln.from, ln.to));
  }
  return { lines, outline, deco: Decoration.set(out, true) };
}

function read(state: EditorState): Value {
  const lines = tocLines(state);
  return lines.length === 0 ? EMPTY : draw(state, lines, extractOutline(state));
}

/** Draws each `${toc()}` line as the list of the page's headings; a click goes to one. */
export function toc(): Extension {
  return StateField.define<Value>({
    create: (state) => {
      ensureSyntaxTree(state, Math.min(state.doc.length, 50_000), 100);
      return read(state);
    },
    update: (v, tr) => {
      if (tr.docChanged) return read(tr.state);
      return v.lines.length > 0 && tr.selection ? draw(tr.state, v.lines, v.outline) : v;
    },
    provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
  });
}
