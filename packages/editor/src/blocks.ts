import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { frameObserver } from './frameObserver';
import { knownHeight, rememberHeight } from './blockHeights';
import { listTextIndent } from './listWidth';
import { type EditorState, type Extension, type Range, Facet, StateEffect, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, ViewPlugin, WidgetType } from '@codemirror/view';
import { TableWidget, listTables, tableAttrRefresh, tableEnd } from './tables';
import { divLines } from './divs';
import { RESERVED_VALUES, frontmatterBody, reservedFrontmatter, yamlProblem } from './yamlHints';
import { type SafeHtmlOptions, safeHtml } from './htmlSafe';

/** Pictures and links in HTML written in a page (see HtmlBlockWidget). */
export const htmlDrawHost = Facet.define<SafeHtmlOptions, SafeHtmlOptions>({ combine: (v) => v[0] ?? {} });

/**
 * A block of HTML written in a page (`<details>…</details>`, `<div align="center">…`), drawn in the page with only what
 * htmlSafe.ts allows, inside a box it cannot draw outside of. Its text shows again while the cursor is in it.
 */
class HtmlBlockWidget extends WidgetType {
  constructor(
    readonly html: string,
    readonly host: SafeHtmlOptions,
  ) {
    super();
  }
  override eq(o: HtmlBlockWidget): boolean {
    return o.html === this.html && o.host === this.host;
  }
  override get estimatedHeight(): number {
    return knownHeight(`html:${this.html}`, -1);
  }
  override toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-raw-html';
    rememberHeight(wrap, `html:${this.html}`);
    const { fragment, dropped } = safeHtml(this.html, this.host);
    const body = document.createElement('div');
    body.className = 'cm-raw-html-body';
    body.append(fragment);
    wrap.append(body);
    if (dropped.length > 0) {
      const note = document.createElement('div');
      note.className = 'cm-raw-html-note';
      note.textContent = `Not shown here: ${dropped.slice(0, 4).join(', ')}${dropped.length > 4 ? '…' : ''}. HTML with its own styles or scripts goes in an \`\`\`html block.`;
      wrap.append(note);
    }
    // a click on the drawing (not on a link or a summary) shows the HTML to edit
    wrap.addEventListener('mousedown', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('a, summary')) return;
      e.preventDefault();
      enterBlock(view, wrap);
    });
    const ro = typeof ResizeObserver === 'undefined' ? null : frameObserver(() => view.requestMeasure());
    ro?.observe(wrap);
    (wrap as BlockEl).__cleanup = () => ro?.disconnect();
    return wrap;
  }
  override destroy(dom: HTMLElement): void {
    (dom as BlockEl).__cleanup?.();
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

/**
 * Block widgets: tables render as real tables and the frontmatter collapses into a compact
 * properties card. Both show their raw text again while the cursor is inside them; clicking a
 * widget moves the cursor in. (Block decorations must come from a state field.)
 */

export { parseTable, splitRow, type Align } from './tables';

/** Show a drawn block's text, with the cursor at the start of its first line, or at the end of its line `line` (from 1). */
function enterBlock(view: EditorView, dom: HTMLElement, line?: number): void {
  const from = view.posAtDOM(dom);
  const doc = view.state.doc;
  const fence = doc.lineAt(from);
  if (line && line > 0 && fence.number + line <= doc.lines) {
    view.dispatch({ selection: { anchor: doc.line(fence.number + line).to }, scrollIntoView: true });
  } else {
    const to = Math.min(fence.to + 1, doc.length);
    view.dispatch({ selection: { anchor: Math.max(from + 1, to) }, scrollIntoView: true });
  }
  view.focus();
}

/** `key: value` pairs from a frontmatter block, without a YAML dependency (display only). */
export function frontmatterPairs(text: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const l of text.split('\n')) {
    const m = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(l);
    if (m) out.push([m[1]!, m[2]!.replace(/^\[(?!\[[^\]]*\]\]$)(.*)\]$/, '$1').replace(/^["'](.*)["']$/, '$1')]);
  }
  return out;
}

class FrontmatterWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  override eq(o: FrontmatterWidget): boolean {
    return o.text === this.text;
  }
  /** the card as it last measured with this many lines, so a change of one value does not move the page (see blockHeights) */
  private get heightKey(): string {
    return `frontmatter:${this.text.split('\n').length}`;
  }
  override get estimatedHeight(): number {
    return knownHeight(this.heightKey, -1);
  }
  override toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-properties-wrap';
    rememberHeight(wrap, this.heightKey);
    const box = document.createElement('div');
    box.className = 'cm-properties';
    wrap.append(box);
    const pairs = frontmatterPairs(this.text);
    const problem = yamlProblem(frontmatterBody(this.text));
    if (problem) {
      // outline and tag are drawn over the card, so it keeps its size
      wrap.classList.add('cm-properties-invalid');
      wrap.title = `Invalid YAML: ${problem}`;
      const tag = document.createElement('span');
      tag.className = 'cm-yaml-tag';
      tag.textContent = 'Invalid YAML';
      wrap.append(tag);
    }
    if (!pairs.length) box.classList.add('cm-properties-empty');
    for (const [k, v] of pairs) {
      const item = document.createElement('span');
      item.className = 'cm-property';
      const key = document.createElement('span');
      key.className = 'cm-property-key';
      key.textContent = k;
      const tip = reservedFrontmatter(k);
      if (tip) {
        key.classList.add('cm-yaml-reserved');
        key.title = tip;
      }
      const val = document.createElement('span');
      val.className = 'cm-property-value';
      val.textContent = v;
      if (RESERVED_VALUES[v]) {
        val.classList.add('cm-yaml-reserved');
        val.title = RESERVED_VALUES[v]!;
      }
      item.append(key, val);
      box.append(item);
    }
    if (!pairs.length) box.textContent = 'Properties';
    wrap.addEventListener('mousedown', (e) => {
      e.preventDefault();
      enterBlock(view, wrap);
    });
    return wrap;
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

// ---------------------------------------------------------------- database view blocks

export interface ViewBlockApi {
  /** Replace the text inside the block's fences (the view's settings). */
  updateSource(next: string): void;
  /** Show the block's raw text for editing: the cursor at its start, or at the end of its line `line` (from 1, the first after the opening fence). */
  edit(line?: number): void;
  /** True in a page that cannot change: settings that only remember what was last shown (the open tab) are not written. */
  readonly readOnly?: boolean;
  /** Delete the whole block from the page (Undo brings it back). */
  remove(): void;
  /** The fence's language, lower case (`view`, `mermaid`, …): a host that draws several kinds of block tells them apart by it. */
  readonly lang?: string;
}

/** The app supplies this to draw the contents of a ```view block; the editor only gives it a place to draw. */
/** What `mount` returns: a function that tears the drawing down, or an object that can also be told the settings changed. */
export type ViewBlockHandle = (() => void) | { destroy(): void; update?(source: string): void };

export interface ViewBlockHost {
  /** The fence languages this host draws, lower case. Without it, only ```view. */
  readonly languages?: readonly string[];
  /** Draw into `el`. */
  mount(el: HTMLElement, source: string, api: ViewBlockApi): ViewBlockHandle;
}

export const viewBlockHost = Facet.define<ViewBlockHost, ViewBlockHost | null>({ combine: (v) => v[0] ?? null });

/** The text between the opening and closing fence of a fenced block that starts at `from` and ends at `to`. */
export function fenceInner(state: EditorState, from: number, to: number): { from: number; to: number } {
  const first = state.doc.lineAt(from);
  const last = state.doc.lineAt(to);
  const innerFrom = Math.min(first.to + 1, to);
  // a closing fence may be longer than the opening one (```` closes ```), and is never part of the code
  const closed = last.number > first.number && /^\s*(`{3,}|~{3,})\s*$/.test(last.text) && last.from >= innerFrom;
  return { from: innerFrom, to: closed ? last.from : to };
}

/**
 * The fenced block a drawn block stands for. It is drawn from the start of its line, so the position of its element may be
 * before the fence (the indent of a block in a list item, or the item's marker).
 */
function fenceAtDOM(view: EditorView, el: HTMLElement): SyntaxNode | null {
  const pos = view.posAtDOM(el);
  const line = view.state.doc.lineAt(pos);
  const fence = /(?:```|~~~)/.exec(line.text);
  for (const at of [pos, fence ? line.from + fence.index : pos]) {
    for (let n: SyntaxNode | null = syntaxTree(view.state).resolveInner(at, 1); n; n = n.parent) if (n.name === 'FencedCode') return n;
  }
  return null;
}

/** The column a fence starts at: in a list item its lines are indented that far (and the block's text is read without it). */
const fenceColumn = (state: EditorState, from: number): number => from - state.doc.lineAt(from).from;

/** A fenced block's text without the indent that keeps it in a list item (up to the fence's own column, as Markdown reads it). */
const unindented = (text: string, col: number): string => (col > 0 ? text.replace(new RegExp(`^ {0,${col}}`, 'gm'), '') : text);

/** The language of a fenced block the host draws (`view`, `mermaid`, …), or null for a block that stays code. */
const drawnFence = (state: EditorState, from: number, to: number, host: ViewBlockHost): string | null => {
  // read from the fence itself: in a list item it may come after the item's marker (`2. ```mermaid`)
  const info = /^\s*(?:```|~~~)\s*([^\s`{]*)/.exec(state.doc.sliceString(from, state.doc.lineAt(from).to));
  if (!info || to <= from) return null;
  const lang = info[1]!.toLowerCase();
  return (host.languages ?? ['view']).includes(lang) ? lang : null;
};

type BlockEl = HTMLElement & { __cleanup?: () => void; __host?: ViewBlockHost; __lang?: string; __update?: (source: string) => void };

class ViewBlockWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly host: ViewBlockHost,
    readonly lang = 'view',
    /** how far in (em) the list item it is part of has its text: 0 outside a list */
    readonly indent = 0,
  ) {
    super();
  }
  override eq(o: ViewBlockWidget): boolean {
    return o.source === this.source && o.host === this.host && o.lang === this.lang && o.indent === this.indent;
  }
  override get estimatedHeight(): number {
    return knownHeight(`view:${this.lang}:${this.source}`, 160);
  }
  override toDOM(view: EditorView): HTMLElement {
    const el = document.createElement('div');
    rememberHeight(el, `view:${this.lang}:${this.source}`);
    el.className = this.lang === 'view' ? 'cm-view-block' : `cm-view-block cm-${this.lang}-block`;
    // a block that is part of a list item is drawn in line with the item's text
    if (this.indent > 0) {
      el.classList.add('cm-li-block');
      el.style.marginLeft = `${this.indent}em`;
    }
    const lang = this.lang;
    const api: ViewBlockApi = {
      lang,
      updateSource: (next) => {
        const node = fenceAtDOM(view, el);
        if (!node) return;
        const inner = fenceInner(view.state, node.from, node.to);
        // in a list item every line keeps the indent that keeps it in the item
        const pad = ' '.repeat(fenceColumn(view.state, node.from));
        const body = next.replace(/\n*$/, '').split('\n').map((l) => (l === '' ? l : pad + l)).join('\n') + '\n';
        view.dispatch({ changes: { from: inner.from, to: inner.to, insert: body } });
      },
      edit: (line?: number) => enterBlock(view, el, line),
      get readOnly() {
        return view.state.readOnly;
      },
      remove: () => {
        const node = fenceAtDOM(view, el);
        if (!node) return;
        const to = Math.min(view.state.doc.length, node.to + (view.state.doc.sliceString(node.to, node.to + 1) === '\n' ? 1 : 0));
        // an indented block takes its indent with it; one after an item's marker leaves the marker
        const line = view.state.doc.lineAt(node.from);
        const from = view.state.doc.sliceString(line.from, node.from).trim() === '' ? line.from : node.from;
        view.dispatch({ changes: { from, to }, selection: { anchor: from }, userEvent: 'delete' });
      },
    };
    const handle = this.host.mount(el, this.source, api);
    const ro = typeof ResizeObserver === 'undefined' ? null : frameObserver(() => view.requestMeasure());
    ro?.observe(el);
    const slot = el as BlockEl;
    slot.__host = this.host;
    slot.__lang = this.lang;
    slot.__update = typeof handle === 'object' ? handle.update?.bind(handle) : undefined;
    slot.__cleanup = () => {
      ro?.disconnect();
      if (typeof handle === 'function') handle();
      else handle.destroy();
    };
    return el;
  }
  /** Settings changed: let the drawing update itself in place, so its open panels and position survive. */
  override updateDOM(dom: HTMLElement): boolean {
    const slot = dom as BlockEl;
    if (slot.__host !== this.host || slot.__lang !== this.lang || !slot.__update) return false;
    slot.__update(this.source);
    return true;
  }
  override destroy(dom: HTMLElement): void {
    (dom as BlockEl).__cleanup?.();
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

/** The corner button of a query view shown as code: it deletes the whole block (Undo brings it back). */
class DeleteViewWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }
  override toDOM(view: EditorView): HTMLElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cm-view-delete';
    b.title = 'Delete this view';
    b.setAttribute('aria-label', 'Delete this view');
    b.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5h11M6.5 4.5V3a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1v1.5M4 4.5l.6 8a1 1 0 0 0 1 .9h4.8a1 1 0 0 0 1-.9l.6-8M6.5 7v4M9.5 7v4"/></svg>';
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', (e) => {
      e.preventDefault();
      const pos = view.posAtDOM(b);
      let node = syntaxTree(view.state).resolveInner(pos, -1);
      while (node.name !== 'FencedCode' && node.parent) node = node.parent;
      if (node.name !== 'FencedCode') return;
      const to = Math.min(view.state.doc.length, node.to + (view.state.doc.sliceString(node.to, node.to + 1) === '\n' ? 1 : 0));
      view.dispatch({ changes: { from: node.from, to }, selection: { anchor: node.from }, userEvent: 'delete' });
      view.focus();
      // the app may offer an Undo button for it
      document.dispatchEvent(new CustomEvent('cave:undoable', { detail: { text: 'View deleted. The pages it showed are not touched.' } }));
    });
    return b;
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

/**
 * Whether the editor has the focus. A table turns into its Markdown code only while the cursor is in it and the editor is
 * focused: find and replace selects matches from its own panel (the focus is there), and that must not rewrite the page's look.
 * Unknown (true) until the editor says otherwise, so a page opened with the cursor in a table still shows its code.
 */
const setEditorFocus = StateEffect.define<boolean>();
const editorFocus = StateField.define<boolean>({
  create: () => true,
  update: (v, tr) => {
    for (const e of tr.effects) if (e.is(setEditorFocus)) return e.value;
    return v;
  },
});
const focusTracker = ViewPlugin.fromClass(
  class {
    constructor(view: EditorView) {
      // after the state is set up: say whether the editor really has the focus
      queueMicrotask(() => {
        try {
          if (view.state.field(editorFocus) !== view.hasFocus) view.dispatch({ effects: setEditorFocus.of(view.hasFocus) });
        } catch {
          /* the view is gone */
        }
      });
    }
  },
);

/** Whether the line at a position is inside a `::: table` block (where a table's cells can be merged). */
function inTableBlock(state: EditorState, pos: number): boolean {
  const n = state.doc.lineAt(pos).number;
  return divLines(state).some((d) => d.line === n && d.kind === 'body' && d.classes.includes('table'));
}

function compute(state: EditorState): DecorationSet {
  const out: Array<Range<Decoration>> = [];
  const sel = state.selection.ranges;
  // The cursor counts as "inside" only strictly after the block's first character and up to its end.
  const inside = (from: number, to: number): boolean => sel.some((r) => r.to > from && r.from <= to && !(r.empty && r.from === from));
  const host = state.facet(viewBlockHost);
  // a list table (a `::: table` block holding a list of rows) is drawn as a grid too, like a pipe table
  const lists: Array<{ from: number; to: number }> = [];
  for (const t of listTables(state)) {
    if (inside(t.from, t.to) && !(state.readOnly || state.field(editorFocus, false) === false)) continue;
    out.push(Decoration.replace({ widget: new TableWidget(t.text, true), block: true }).range(t.from, t.to));
    lists.push(t);
  }
  syntaxTree(state).iterate({
    enter: (ref) => {
      if (lists.some((t) => ref.from >= t.from && ref.from <= t.to)) return false;
      const lang = host && ref.name === 'FencedCode' ? drawnFence(state, ref.from, ref.to, host) : null;
      if (host && lang) {
        if (inside(ref.from, ref.to)) {
          if (lang === 'view') out.push(Decoration.widget({ widget: new DeleteViewWidget(), side: 1 }).range(state.doc.lineAt(ref.from).to));
          return false;
        }
        const inner = fenceInner(state, ref.from, ref.to);
        const source = unindented(state.doc.sliceString(inner.from, inner.to), fenceColumn(state, ref.from));
        // the indent before an indented fence goes with it (else it is drawn as an empty line above the block)
        const line = state.doc.lineAt(ref.from);
        const start = state.doc.sliceString(line.from, ref.from).trim() === '' ? line.from : ref.from;
        out.push(Decoration.replace({ widget: new ViewBlockWidget(source, host, lang, listTextIndent(ref.node)), block: true }).range(start, ref.to));
        return false;
      }
      if (ref.name === 'HTMLBlock') {
        if (inside(ref.from, ref.to) || !/<[a-z]/i.test(state.doc.sliceString(ref.from, ref.to))) return false;
        const end = state.doc.sliceString(ref.to - 1, ref.to) === '\n' ? ref.to - 1 : ref.to;
        out.push(Decoration.replace({ widget: new HtmlBlockWidget(state.doc.sliceString(ref.from, end), state.facet(htmlDrawHost)), block: true }).range(ref.from, end));
        return false;
      }
      if (ref.name !== 'Table' && ref.name !== 'Frontmatter') return;
      // a table takes the line of sizes right under it (see tables.ts) with it
      const end = ref.name === 'Table' ? tableEnd(state, ref.to) : ref.to;
      // a table stays a table in a page that cannot change, and while the focus is elsewhere (the search panel)
      if (inside(ref.from, end) && !(ref.name === 'Table' && (state.readOnly || state.field(editorFocus, false) === false))) return false;
      const text = state.doc.sliceString(ref.from, end);
      const widget = ref.name === 'Table' ? new TableWidget(text, inTableBlock(state, ref.from)) : new FrontmatterWidget(text);
      out.push(Decoration.replace({ widget, block: true }).range(ref.from, end));
      return false;
    },
  });
  return Decoration.set(out, true);
}

export function blockWidgets(): Extension {
  return [
    editorFocus,
    focusTracker,
    tableAttrRefresh,
    EditorView.focusChangeEffect.of((_state, focusing) => setEditorFocus.of(focusing)),
    StateField.define<DecorationSet>({
      create: compute,
      update: (value, tr) => (tr.docChanged || tr.selection || tr.effects.length ? compute(tr.state) : value),
      provide: (f) => EditorView.decorations.from(f),
    }),
  ];
}
