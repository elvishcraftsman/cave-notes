import type { Extension } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { EditorView } from '@codemirror/view';
import { installFormatMenuStyles } from './theme';
import { selectAllAsHtml, selectAllAsText } from './selectAll';
import { canIndentListItems, canOutdentListItems, indentListItems, outdentListItems } from './lists';
import { insertChartBlock, insertDataViewBlock, insertMermaidBlock, insertViewBlock } from './commands';
import { insertTable } from './tables';
import { activeFormats, type BlockFormat, type InlineFormat, toggleBlock, toggleInline } from './formatting';
import { insertFootnote } from './footnotes';
import { annotationAt, toggleComment } from './critic';

/**
 * The formatting menu: right-click in the text, or release the mouse with text selected. It is a short, wide bar of
 * icon buttons (tooltips carry the names and shortcuts) with the applied formats pressed in. Headings, bulleted
 * lists and numbered lists have a drop-down beside them for their variants (hierarchical, lettered, Roman ...).
 * Plain DOM so it works anywhere; it is styled with the host's CSS variables (see .cm-format-menu in theme.ts).
 */

type IconKey = 'table' | 'grid' | 'code' | 'link' | 'quote' | 'codeblock' | 'bullets' | 'numbers' | 'tasks' | 'chevron' | 'check' | 'indent' | 'outdent' | 'selectall' | 'selecthtml' | 'copy' | 'footnote' | 'comment';

/** 16px grid, 1.5px strokes, currentColor: the same style as the app's own symbolic icons. */
const ICON_PATHS: Record<IconKey, string> = {
  table: 'M2.5 3h11v10h-11z M2.5 6.5h11 M6.5 6.5V13',
  grid: 'M2.5 3h11v10h-11z M2.5 8h11 M8 3v10',
  code: 'M5.5 4.5L2 8l3.5 3.5 M10.5 4.5L14 8l-3.5 3.5',
  link: 'M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.8.8 M9.2 6.8a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.8-.8',
  quote: 'M3 3v10 M6.5 4.5h7 M6.5 8h7 M6.5 11.5h4.5',
  codeblock: 'M2.5 3h11v10h-11z M6.2 6.4L4.7 8l1.5 1.6 M9.8 6.4L11.3 8 9.8 9.6',
  bullets: 'M6 4.5h7.5 M6 8h7.5 M6 11.5h7.5 M2.5 4.5h.1 M2.5 8h.1 M2.5 11.5h.1',
  numbers: 'M6.5 4.5H14 M6.5 8H14 M6.5 11.5H14 M2.2 3.6l1.1-.7v3 M2 7.6c.2-.9 1.9-.9 1.9.1 0 .8-1.9 1.4-1.9 2.1h2 M2 11.3c.3-.6 1.9-.6 1.9.3 0 .5-.6.7-.9.7.4 0 1 .2 1 .8 0 .9-1.7 1-2 .2',
  tasks: 'M2.5 2.5h6v6h-6z M4 5.5l1.4 1.4 2.2-2.6 M11 5.5h2.5 M2.5 12h11',
  chevron: 'M4 6.5L8 10.5 12 6.5',
  check: 'M3 8.5l3.2 3.2L13 4.8',
  indent: 'M2.5 3.5h11 M8 7.5h5.5 M8 11.5h5.5 M2.5 6.2L5.3 8.5 2.5 10.8',
  selectall: 'M2.5 2.5h11v11h-11z M5.5 6h5 M5.5 8h5 M5.5 10h3',
  selecthtml: 'M2.5 2.5h11v11h-11z M6 5.5L4.5 8 6 10.5 M10 5.5L11.5 8 10 10.5',
  copy: 'M5.5 5.5h8v8h-8z M2.5 10.5v-8h8',
  // a page (folded corner) with its text, the short rule that starts the notes and a note at the foot (not a raised
  // number: that is superscript's)
  footnote: 'M3.5 1.5h6.5l2.5 2.5v10.5h-9z M5.5 4.5h3 M5.5 6.8h5 M5.5 10h2.2 M5.5 12.3h5',
  comment: 'M2.5 3.5h11v7h-5.2l-3.1 2.6v-2.6h-2.7z',
  outdent: 'M2.5 3.5h11 M8 7.5h5.5 M8 11.5h5.5 M5.3 6.2L2.5 8.5 5.3 10.8',
};

function svg(key: IconKey, size = 16): SVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const el = document.createElementNS(ns, 'svg');
  el.setAttribute('viewBox', '0 0 16 16');
  el.setAttribute('width', String(size));
  el.setAttribute('height', String(size));
  el.setAttribute('fill', 'none');
  el.setAttribute('stroke', 'currentColor');
  el.setAttribute('stroke-width', '1.5');
  el.setAttribute('stroke-linecap', 'round');
  el.setAttribute('stroke-linejoin', 'round');
  el.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICON_PATHS[key]);
  el.appendChild(path);
  return el;
}

interface Tool {
  /** the name, for the tooltip and screen readers */
  label: string;
  hint?: string;
  /** a letter drawn in a style of its own, or an icon */
  glyph?: { text: string; cls: string };
  icon?: IconKey;
  inline?: InlineFormat;
  block?: BlockFormat;
  /** a button that does something to the text instead of switching a format on or off */
  action?: (view: EditorView) => void;
  /** whether such a button shows as on (the comment button, when the cursor is in a comment) */
  isOn?: (view: EditorView) => boolean;
}

interface Variant {
  block: BlockFormat;
  /** what the list looks like, in monospace */
  sample: string;
  label: string;
}

const INLINE: Tool[] = [
  { label: 'Bold', hint: 'Ctrl+B', glyph: { text: 'B', cls: 'cm-glyph-bold' }, inline: 'bold' },
  { label: 'Italic', hint: 'Ctrl+I', glyph: { text: 'I', cls: 'cm-glyph-italic' }, inline: 'italic' },
  { label: 'Strikethrough', hint: 'Ctrl+Shift+X', glyph: { text: 'S', cls: 'cm-glyph-strike' }, inline: 'strike' },
  // written as <sup>…</sup> and <sub>…</sub>, which Markdown allows in text (the exports make them real superscript and subscript)
  { label: 'Superscript', hint: 'Ctrl+.', glyph: { text: 'x\u00b2', cls: 'cm-glyph-script' }, inline: 'sup' },
  { label: 'Subscript', hint: 'Ctrl+Shift+.', glyph: { text: 'x\u2082', cls: 'cm-glyph-script' }, inline: 'sub' },
  { label: 'Code', hint: 'Ctrl+E', icon: 'code', inline: 'code' },
  { label: 'Link', hint: 'Ctrl+K', icon: 'link', inline: 'link' },
  // a reference at the end of the selection and the note itself at the end of the page, with the cursor in it
  { label: 'Insert footnote', hint: 'Ctrl+Alt+F', icon: 'footnote', action: (view) => void insertFootnote(view) },
  // highlights the selection and adds a comment (CriticMarkup); on one that is already there it takes it away
  { label: 'Comment', hint: 'Ctrl+Alt+M', icon: 'comment', action: (view) => void toggleComment(view), isOn: (view) => annotationAt(view.state) !== null },
];

const HEADINGS: Variant[] = [
  { block: 'paragraph', sample: '¶', label: 'Paragraph' },
  { block: 'h1', sample: 'H1', label: 'Heading 1' },
  { block: 'h2', sample: 'H2', label: 'Heading 2' },
  { block: 'h3', sample: 'H3', label: 'Heading 3' },
  { block: 'h4', sample: 'H4', label: 'Heading 4' },
];

const QUOTE: Tool = { label: 'Quote', icon: 'quote', block: 'quote' };
const CODEBLOCK: Tool = { label: 'Code block', icon: 'codeblock', block: 'codeblock' };
const TASKS: Tool = { label: 'Task list', icon: 'tasks', block: 'task' };

const BULLET_VARIANTS: Variant[] = [
  { block: 'bullet', sample: '• • •', label: 'Bulleted' },
  { block: 'bullet-h', sample: '• ◦ ▪', label: 'Bullets by level' },
];

const NUMBER_VARIANTS: Variant[] = [
  { block: 'decimal', sample: '1. 2. 3.', label: 'Numbered' },
  { block: 'decimal-h', sample: '1. 1.1.', label: 'Numbers by level' },
  { block: 'alpha', sample: 'a. b. c.', label: 'Lettered' },
  { block: 'ALPHA', sample: 'A. B. C.', label: 'Capital letters' },
  { block: 'roman', sample: 'i. ii. iii.', label: 'Roman' },
  { block: 'ROMAN', sample: 'I. II. III.', label: 'Capital Roman' },
];

/** The kinds a numbered list can have, for the main button of its split (the "by level" style is an addition to one of them). */
const NUMBER_KINDS: BlockFormat[] = ['decimal', 'alpha', 'ALPHA', 'roman', 'ROMAN'];

/** What the editor needs from a spell checker: suggestions for a word that is spelled wrong, and a way to keep a word. */
export interface SpellHost {
  /** Suggestions for the word, or null when it is spelled right (or checking is off). */
  check(word: string): string[] | null;
  /** Add the word to the user's dictionary. */
  addWord(word: string): void;
}

/** The misspelt word under a right-click, with its place in the document. */
export interface SpellTarget {
  word: string;
  from: number;
  to: number;
  suggestions: string[];
}

const WORD_CHAR = /[\p{L}\p{M}\p{N}'\u2019]/u;

/** The word around a document position (letters, digits and inner apostrophes), or null. */
export function wordAround(view: EditorView, pos: number): { word: string; from: number; to: number } | null {
  const line = view.state.doc.lineAt(pos);
  const text = line.text;
  let a = pos - line.from;
  let b = a;
  while (a > 0 && WORD_CHAR.test(text[a - 1]!)) a--;
  while (b < text.length && WORD_CHAR.test(text[b]!)) b++;
  // apostrophes and quotes at the edges belong to the sentence, not the word
  while (a < b && /['\u2019]/.test(text[a]!)) a++;
  while (b > a && /['\u2019]/.test(text[b - 1]!)) b--;
  if (a >= b) return null;
  return { word: text.slice(a, b), from: line.from + a, to: line.from + b };
}

/** The word at `pos`, if the spell checker says it is wrong. */
export function misspeltAt(view: EditorView, pos: number | null, spell: SpellHost | undefined): SpellTarget | null {
  if (!spell || pos === null) return null;
  const w = wordAround(view, pos);
  if (!w || /^\d+$/.test(w.word)) return null;
  const suggestions = spell.check(w.word);
  return suggestions ? { ...w, suggestions } : null;
}

/** What the editor needs from a thesaurus: replacements for one word, already in the word's own form and capitals. */
export interface ThesaurusHost {
  /** Synonyms for the word, best first; null when the word is not worth a menu (an article, a preposition ...) or unknown. */
  synonyms(word: string): string[] | null;
}

/** The word under a right-click and what could replace it. */
export interface SynonymTarget {
  word: string;
  from: number;
  to: number;
  options: string[];
}

/** Parts of a page whose words are not prose: code, links, addresses, comments and the like. */
const NOT_PROSE = /^(FencedCode|CodeBlock|InlineCode|CodeText|CodeInfo|URL|Autolink|HTMLTag|HTMLBlock|Comment|CommentBlock|ProcessingInstruction|LinkReference|LinkLabel|Image)$/;

/**
 * Synonyms for the one word under a right-click. A selection counts when it is exactly one word; otherwise the word at the
 * click. Nothing is offered inside code, addresses, [[page links]] or front matter, or when the selection is longer than a word.
 */
export function synonymsAt(view: EditorView, pos: number | null, thesaurus: ThesaurusHost | undefined): SynonymTarget | null {
  if (!thesaurus || pos === null) return null;
  const sel = view.state.selection.main;
  let w: { word: string; from: number; to: number } | null;
  if (!sel.empty) {
    const picked = wordAround(view, sel.from);
    // the selection has to be that single word, nothing more
    if (!picked || picked.from !== sel.from || picked.to !== sel.to || pos < sel.from || pos > sel.to) return null;
    w = picked;
  } else w = wordAround(view, pos);
  if (!w || /\d/.test(w.word)) return null;
  const line = view.state.doc.lineAt(w.from);
  // inside [[...]]: changing the word would change where the link goes
  const before = line.text.slice(0, w.from - line.from);
  const after = line.text.slice(w.to - line.from);
  if (before.lastIndexOf('[[') > before.lastIndexOf(']]') && after.includes(']]')) return null;
  // front matter: a block between two --- lines at the very top of the page
  if (/^---\s*$/.test(view.state.doc.line(1).text)) {
    for (let n = 2; n <= view.state.doc.lines; n++) {
      if (/^(---|\.\.\.)\s*$/.test(view.state.doc.line(n).text)) {
        if (line.number <= n) return null;
        break;
      }
    }
  }
  for (let node: SyntaxNode | null = syntaxTree(view.state).resolveInner(w.from, 1); node; node = node.parent) {
    if (NOT_PROSE.test(node.name)) return null;
  }
  const options = thesaurus.synonyms(w.word);
  return options && options.length > 0 ? { ...w, options } : null;
}

let open: { el: HTMLElement; dock: boolean; close: () => void } | null = null;

export function closeFormatMenu(): void {
  open?.close();
  open = null;
}

/**
 * Show the menu with its top left corner at (x, y), in page coordinates. With `dock` (touch) it instead spans the bottom edge
 * of the window, and has Indent / Outdent buttons for list items, which a phone keyboard has no Tab key for.
 */
export function showFormatMenu(view: EditorView, x: number, y: number, spelling?: { target: SpellTarget; host: SpellHost }, synonyms?: SynonymTarget, opts: { dock?: boolean; selectOnly?: boolean; inspectAt?: { x: number; y: number }; lint?: { help?: { page: string; heading: string }; fix?: { label: string; from: number; to: number; insert: string } } } = {}): void {
  const dock = opts.dock === true;
  // a docked menu that is already up is replaced in one step, once the new one is in place: closing it first made it vanish
  // and come back at every change of the selection
  const previous = dock && open?.dock ? open : null;
  if (!previous) closeFormatMenu();
  installFormatMenuStyles();
  const active = activeFormats(view.state);
  const menu = document.createElement('div');
  menu.className = 'cm-format-menu';
  menu.setAttribute('role', 'toolbar');
  menu.setAttribute('aria-label', 'Formatting');

  /** the panel of the docked menu that is open (the touch menu is one row of buttons, each opening a panel of tools) */
  let dockPanel: { btn: HTMLElement; el: HTMLElement } | null = null;
  const closeDockPanel = (): void => {
    if (!dockPanel) return;
    dockPanel.el.style.display = 'none';
    dockPanel.btn.setAttribute('aria-expanded', 'false');
    dockPanel.btn.classList.remove('cm-format-on');
    dockPanel = null;
  };
  let sub: HTMLElement | null = null;
  let subOwner: HTMLElement | null = null;
  let spellList: HTMLElement | null = null;
  const closeSub = (): void => {
    if (spellList) spellList.style.display = '';
    sub?.remove();
    subOwner?.setAttribute('aria-expanded', 'false');
    sub = null;
    subOwner = null;
  };

  const run = (apply: () => void): void => {
    // the docked menu stays: it is brought up to date by the change the action makes (and is not shown twice)
    if (dock) closeDockPanel();
    else closeFormatMenu();
    apply();
    view.focus();
  };
  // keep the selection and focus in the editor while clicking
  const keepFocus = (b: HTMLElement): void => b.addEventListener('mousedown', (ev) => ev.preventDefault());

  const tip = (t: { label: string; hint?: string }): string => (t.hint ? `${t.label} (${t.hint})` : t.label);

  /** A button for one format. */
  const tool = (t: Tool, on: boolean): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cm-format-btn' + (on ? ' cm-format-on' : '');
    b.title = tip(t);
    b.setAttribute('aria-label', t.label);
    b.setAttribute('aria-pressed', String(on));
    b.dataset.format = t.inline ?? t.block ?? (t.icon === 'comment' ? 'comment' : 'footnote');
    if (t.glyph) {
      const g = document.createElement('span');
      g.className = `cm-glyph ${t.glyph.cls}`;
      g.textContent = t.glyph.text;
      b.appendChild(g);
    } else b.appendChild(svg(t.icon!));
    keepFocus(b);
    b.addEventListener('click', () => run(() => (t.action ? t.action(view) : t.inline ? toggleInline(view, t.inline) : toggleBlock(view, t.block!))));
    return b;
  };

  /** The drop-down list of a split button: each variant with a sample of how it looks, the applied one ticked. */
  const openSub = (owner: HTMLElement, variants: Variant[]): void => {
    closeSub();
    if (spellList) spellList.style.display = 'none';
    const list = document.createElement('div');
    list.className = 'cm-format-sub';
    list.setAttribute('role', 'menu');
    for (const v of variants) {
      const on = active.block.has(v.block);
      const it = document.createElement('button');
      it.type = 'button';
      it.className = 'cm-format-sub-item' + (on ? ' cm-format-on' : '');
      it.setAttribute('role', 'menuitemcheckbox');
      it.setAttribute('aria-checked', String(on));
      it.dataset.format = v.block;
      const tick = document.createElement('span');
      tick.className = 'cm-format-sub-tick';
      if (on) tick.appendChild(svg('check', 12));
      const sample = document.createElement('span');
      sample.className = 'cm-format-sub-sample';
      sample.textContent = v.sample;
      const label = document.createElement('span');
      label.className = 'cm-format-sub-label';
      label.textContent = v.label;
      it.append(tick, sample, label);
      keepFocus(it);
      it.addEventListener('click', () => run(() => toggleBlock(view, v.block)));
      list.appendChild(it);
    }
    menu.appendChild(list);
    owner.setAttribute('aria-expanded', 'true');
    sub = list;
    subOwner = owner;
    const anchor = (owner.parentElement ?? owner).getBoundingClientRect();
    const r = list.getBoundingClientRect();
    const below = anchor.bottom + 2;
    const top = below + r.height > window.innerHeight - 4 && anchor.top - r.height - 2 > 4 ? anchor.top - r.height - 2 : below;
    list.style.left = `${Math.max(4, Math.min(anchor.left, window.innerWidth - r.width - 4))}px`;
    list.style.top = `${top}px`;
  };

  /** A caret button that opens a list of variants. */
  const caret = (variants: Variant[], label: string): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cm-format-btn cm-format-caret';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    b.appendChild(svg('chevron', 12));
    keepFocus(b);
    b.addEventListener('click', () => {
      if (subOwner === b) closeSub();
      else openSub(b, variants);
    });
    return b;
  };

  /** An icon button with a drop-down beside it: the button switches the main format, the drop-down offers the variants. */
  const split = (main: Tool, mainFormat: BlockFormat, variants: Variant[], more: string, anyOn: boolean): HTMLElement => {
    const wrap = document.createElement('div');
    wrap.className = 'cm-format-split';
    const b = tool({ ...main, block: mainFormat }, anyOn);
    b.classList.add('cm-format-split-main');
    wrap.append(b, caret(variants, more));
    return wrap;
  };

  const group = (...kids: HTMLElement[]): HTMLElement => {
    const g = document.createElement('div');
    g.className = 'cm-format-group';
    g.setAttribute('role', 'group');
    g.append(...kids);
    return g;
  };
  const divider = (): HTMLElement => {
    const d = document.createElement('div');
    d.className = 'cm-format-divider';
    d.setAttribute('role', 'separator');
    return d;
  };

  // text styles
  const styles = group(...INLINE.map((t) => tool(t, t.isOn ? t.isOn(view) : active.inline.has(t.inline!))));

  // heading level: one button that shows the level in use and opens the list
  const level = HEADINGS.find((h) => h.block !== 'paragraph' && active.block.has(h.block));
  const heading = document.createElement('button');
  heading.type = 'button';
  heading.className = 'cm-format-btn cm-format-heading' + (level ? ' cm-format-on' : '');
  heading.title = 'Heading level';
  heading.setAttribute('aria-label', 'Heading level');
  heading.setAttribute('aria-haspopup', 'menu');
  heading.setAttribute('aria-expanded', 'false');
  const hg = document.createElement('span');
  hg.className = 'cm-glyph cm-glyph-heading';
  hg.textContent = level ? level.sample : 'H';
  heading.append(hg, svg('chevron', 12));
  keepFocus(heading);
  heading.addEventListener('click', () => {
    if (subOwner === heading) closeSub();
    else openSub(heading, HEADINGS);
  });
  const blocks = group(heading, tool(QUOTE, active.block.has('quote')), tool(CODEBLOCK, active.block.has('codeblock')));

  // lists
  const bulletOn = active.block.has('bullet');
  const numberKind = NUMBER_KINDS.find((k) => active.block.has(k));
  /** A button that does something to the selection rather than toggling a format; dimmed (and inert) when there is nothing for it to do. */
  const action = (label: string, icon: IconKey, enabled: boolean, act: () => void): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cm-format-btn';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.setAttribute('aria-disabled', String(!enabled));
    b.dataset.format = icon;
    b.appendChild(svg(icon));
    keepFocus(b);
    b.addEventListener('click', () => {
      if (enabled) run(act);
    });
    return b;
  };
  const lists = group(
    split({ label: 'Bulleted list', icon: 'bullets' }, 'bullet', BULLET_VARIANTS, 'More bulleted lists', bulletOn),
    split({ label: 'Numbered list', icon: 'numbers' }, numberKind ?? 'decimal', NUMBER_VARIANTS, 'More numbered lists', !!numberKind),
    tool(TASKS, active.block.has('task')),
    action('Outdent list item', 'outdent', canOutdentListItems(view.state), () => outdentListItems(view)),
    action('Indent list item', 'indent', canIndentListItems(view.state), () => indentListItems(view)),
  );

  // a database view goes in from here (it is not in the main menu)
  const viewBtn = document.createElement('button');
  viewBtn.type = 'button';
  viewBtn.className = 'cm-format-btn';
  viewBtn.title = 'Insert database view (Ctrl+Alt+V)';
  viewBtn.setAttribute('aria-label', 'Insert database view');
  viewBtn.dataset.format = 'database-view';
  viewBtn.appendChild(svg('table'));
  keepFocus(viewBtn);
  viewBtn.addEventListener('click', () => run(() => insertViewBlock(view)));
  // a table (2 by 2, to be filled in and grown from its own grips)
  const tableBtn = document.createElement('button');
  tableBtn.type = 'button';
  tableBtn.className = 'cm-format-btn';
  tableBtn.title = 'Insert table';
  tableBtn.setAttribute('aria-label', 'Insert table');
  tableBtn.dataset.format = 'table';
  tableBtn.appendChild(svg('grid'));
  keepFocus(tableBtn);
  tableBtn.addEventListener('click', () => run(() => insertTable(view)));
  // the saved queries of the workspace, as a drop-down beside the button: each inserts a view that shows that query
  const saved = savedViewsHost ? savedViewsHost() : [];
  let viewGroup: HTMLElement = viewBtn;
  if (saved.length > 0) {
    const caretBtn = document.createElement('button');
    caretBtn.type = 'button';
    caretBtn.className = 'cm-format-btn cm-format-caret';
    caretBtn.title = 'Insert a view of a saved query';
    caretBtn.setAttribute('aria-label', 'Insert a view of a saved query');
    caretBtn.setAttribute('aria-haspopup', 'menu');
    caretBtn.setAttribute('aria-expanded', 'false');
    caretBtn.appendChild(svg('chevron', 12));
    keepFocus(caretBtn);
    caretBtn.addEventListener('click', () => {
      if (subOwner === caretBtn) return closeSub();
      closeSub();
      if (spellList) spellList.style.display = 'none';
      const list = document.createElement('div');
      list.className = 'cm-format-sub cm-saved-list';
      list.setAttribute('role', 'menu');
      for (const q of saved.slice(0, 30)) entry(list, q.label, 'cm-saved-view', () => insertViewBlock(view, q.template));
      menu.appendChild(list);
      caretBtn.setAttribute('aria-expanded', 'true');
      sub = list;
      subOwner = caretBtn;
      const a = (caretBtn.parentElement ?? caretBtn).getBoundingClientRect();
      const lr = list.getBoundingClientRect();
      const below = a.bottom + 2;
      list.style.left = `${Math.max(4, Math.min(a.left, window.innerWidth - lr.width - 4))}px`;
      list.style.top = `${below + lr.height > window.innerHeight - 4 && a.top - lr.height - 2 > 4 ? a.top - lr.height - 2 : below}px`;
    });
    const wrap = document.createElement('div');
    wrap.className = 'cm-format-split';
    viewBtn.classList.add('cm-format-split-main');
    wrap.append(viewBtn, caretBtn);
    viewGroup = wrap;
  }
  const inserts = group(tableBtn, viewGroup);

  // two rows: text styles and blocks above, lists and inserts below
  const row = (...kids: HTMLElement[]): HTMLElement => {
    const r = document.createElement('div');
    r.className = 'cm-format-row';
    r.append(...kids);
    return r;
  };
  const selects = group(
    action('Select all text', 'selectall', true, () => selectAllAsText(view)),
    action('Select all as HTML', 'selecthtml', true, () => selectAllAsHtml(view)),
  );
  if (opts.selectOnly) {
    // a page that cannot change: nothing to format, but its text can still be selected and copied
    const copy = action('Copy', 'copy', !view.state.selection.main.empty, () => document.execCommand('copy'));
    menu.append(row(group(copy), divider(), selects));
  } else if (dock) {
    // touch: ONE row, scrolling sideways if it is too wide. Each button opens a panel of the tools of its kind above the row
    const launch = (label: string, cue: { glyph?: string; icon?: IconKey }, content: HTMLElement): HTMLElement => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cm-format-btn cm-dock-launch';
      btn.title = label;
      btn.setAttribute('aria-label', label);
      btn.setAttribute('aria-haspopup', 'true');
      btn.setAttribute('aria-expanded', 'false');
      const face = document.createElement('span');
      face.className = 'cm-dock-face';
      if (cue.glyph) face.textContent = cue.glyph;
      else face.appendChild(svg(cue.icon!));
      const name = document.createElement('span');
      name.className = 'cm-dock-name';
      name.textContent = label;
      btn.append(face, name);
      keepFocus(btn);
      const panel = document.createElement('div');
      panel.className = 'cm-format-sub cm-dock-panel';
      panel.setAttribute('role', 'group');
      panel.setAttribute('aria-label', label);
      panel.style.display = 'none';
      panel.appendChild(content);
      menu.appendChild(panel);
      btn.addEventListener('click', () => {
        const wasOpen = dockPanel?.el === panel;
        closeSub();
        closeDockPanel();
        if (wasOpen) return;
        panel.style.display = '';
        panel.style.bottom = `${menu.offsetHeight}px`;
        btn.setAttribute('aria-expanded', 'true');
        btn.classList.add('cm-format-on');
        dockPanel = { btn, el: panel };
      });
      return btn;
    };
    const r = row(
      launch('Format', { glyph: 'B' }, styles),
      launch('Blocks', { glyph: '¶' }, blocks),
      launch('Lists', { icon: 'bullets' }, lists),
      launch('Insert', { icon: 'grid' }, inserts),
      launch('Select', { icon: 'selectall' }, selects),
    );
    menu.append(r);
  } else menu.append(row(styles, divider(), blocks), row(lists, divider(), inserts, divider(), selects));

  // right-click on an underlined mistake in front matter or a view's settings: the cure, when there is one, and where the docs say more
  if (!dock && opts.lint && (opts.lint.fix || opts.lint.help)) {
    const lint = opts.lint;
    const block = document.createElement('div');
    block.className = 'cm-format-lint';
    const add = (label: string, act: () => void): void => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cm-format-btn cm-format-lintrow';
      b.textContent = label;
      keepFocus(b);
      b.addEventListener('click', () => {
        closeFormatMenu();
        act();
      });
      block.append(b);
    };
    if (lint.fix) {
      const fix = lint.fix;
      add(`Fix: ${fix.label}`, () => {
        if (fix.to <= view.state.doc.length) view.dispatch({ changes: { from: fix.from, to: fix.to, insert: fix.insert }, userEvent: 'input' });
        view.focus();
      });
    }
    if (lint.help) {
      const help = lint.help;
      add('Learn more…', () => document.dispatchEvent(new CustomEvent('cave:docs', { detail: help })));
    }
    menu.prepend(block);
  }

  // selected text can become a snippet: kept once, shown where it was (and anywhere else) by its name
  if (!dock && !opts.selectOnly && makeSnippetHost && !view.state.selection.main.empty) {
    const host = makeSnippetHost;
    const block = document.createElement('div');
    block.className = 'cm-format-lint cm-format-snippet';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cm-format-btn cm-format-lintrow';
    b.textContent = 'Make a Snippet…';
    b.title = 'Keep the selected text as a snippet, to show it in other pages too';
    keepFocus(b);
    b.addEventListener('click', () => {
      closeFormatMenu();
      host(view);
    });
    block.append(b);
    menu.append(block);
  }

  // developer mode (the app sets data-developer-mode on <html>): a last row that opens the developer tools on what was right-clicked
  if (!dock && opts.inspectAt && document.documentElement.dataset.developerMode === 'true') {
    const at = opts.inspectAt;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cm-format-btn cm-format-inspect';
    b.textContent = 'Inspect';
    b.title = 'Inspect this element in the developer tools';
    keepFocus(b);
    b.addEventListener('click', () => {
      closeFormatMenu();
      view.focus();
      setTimeout(() => document.dispatchEvent(new CustomEvent('cave:inspect', { detail: at })), 60);
    });
    menu.append(b);
  }

  if (dock) menu.classList.add('cm-format-dock');
  document.body.appendChild(menu);
  if (dock) dockHeight = menu.offsetHeight;
  if (previous) {
    previous.close();
    open = null;
  }
  if (!dock) {
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - r.width - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - r.height - 4))}px`;
  }

  /** Hang a list under the toolbar (above it when there is no room below). */
  const hang = (list: HTMLElement): void => {
    menu.appendChild(list);
    const mr = menu.getBoundingClientRect();
    const lr = list.getBoundingClientRect();
    const below = mr.bottom + 2;
    const top = below + lr.height > window.innerHeight - 4 && mr.top - lr.height - 2 > 4 ? mr.top - lr.height - 2 : below;
    list.style.left = `${Math.max(4, Math.min(mr.left, window.innerWidth - lr.width - 4))}px`;
    list.style.top = `${top}px`;
    spellList = list;
  };
  /** One entry of such a list. */
  const entry = (list: HTMLElement, label: string, cls: string, act: () => void): void => {
    const it = document.createElement('button');
    it.type = 'button';
    it.className = `cm-format-sub-item ${cls}`;
    it.setAttribute('role', 'menuitem');
    const l = document.createElement('span');
    l.className = 'cm-format-sub-label';
    l.textContent = label;
    it.appendChild(l);
    keepFocus(it);
    it.addEventListener('click', () => run(act));
    list.appendChild(it);
  };

  // a word that is spelled wrong: its suggestions and "Add to Dictionary" hang under the toolbar
  if (spelling) {
    const { target, host } = spelling;
    const list = document.createElement('div');
    list.className = 'cm-format-sub cm-spell-list';
    list.setAttribute('role', 'menu');
    list.setAttribute('aria-label', `Spelling: ${target.word}`);
    if (target.suggestions.length === 0) {
      const none = document.createElement('div');
      none.className = 'cm-spell-none';
      none.textContent = 'No suggestions';
      list.appendChild(none);
    }
    for (const sug of target.suggestions.slice(0, 6)) {
      entry(list, sug, 'cm-spell-suggestion', () => view.dispatch({ changes: { from: target.from, to: target.to, insert: sug }, selection: { anchor: target.from + sug.length } }));
    }
    const rule = document.createElement('div');
    rule.className = 'cm-spell-rule';
    list.appendChild(rule);
    entry(list, 'Add to Dictionary', 'cm-spell-add', () => host.addWord(target.word));
    hang(list);
  } else if (synonyms) {
    // a word that is spelled right: other words that could stand in its place
    const list = document.createElement('div');
    list.className = 'cm-format-sub cm-spell-list cm-synonym-list';
    list.setAttribute('role', 'menu');
    list.setAttribute('aria-label', `Synonyms for ${synonyms.word}`);
    const title = document.createElement('div');
    title.className = 'cm-synonym-title';
    title.textContent = `Synonyms for \u201c${synonyms.word}\u201d`;
    list.appendChild(title);
    for (const alt of synonyms.options) {
      entry(list, alt, 'cm-synonym', () => view.dispatch({ changes: { from: synonyms.from, to: synonyms.to, insert: alt }, selection: { anchor: synonyms.from + alt.length } }));
    }
    hang(list);
  }

  const onDown = (ev: Event): void => {
    if (!menu.contains(ev.target as Node)) closeFormatMenu();
  };
  const buttons = (): HTMLElement[] => {
    const items = sub ? [...sub.querySelectorAll<HTMLElement>('.cm-format-sub-item')] : [];
    return items.length > 0 ? items : [...menu.querySelectorAll<HTMLElement>('.cm-format-btn')];
  };
  const onKey = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      if (sub) {
        const owner = subOwner;
        closeSub();
        owner?.focus();
      } else {
        closeFormatMenu();
        view.focus();
      }
      return;
    }
    // arrow keys move through the buttons once focus is in the menu (Tab gets there)
    const inMenu = menu.contains(document.activeElement);
    if (!inMenu) return;
    const list = buttons();
    const at = list.indexOf(document.activeElement as HTMLElement);
    const step = (d: number): void => {
      ev.preventDefault();
      list[(at + d + list.length) % list.length]?.focus();
    };
    if (sub) {
      if (ev.key === 'ArrowDown') step(1);
      else if (ev.key === 'ArrowUp') step(-1);
    } else if (ev.key === 'ArrowRight') step(1);
    else if (ev.key === 'ArrowLeft') step(-1);
    else if (ev.key === 'ArrowDown' && (document.activeElement as HTMLElement).getAttribute('aria-haspopup')) {
      ev.preventDefault();
      (document.activeElement as HTMLElement).click();
      menu.querySelector<HTMLElement>('.cm-format-sub:not(.cm-spell-list) .cm-format-sub-item')?.focus();
    }
  };
  // after this click has finished, so the mouseup that opened a selection menu does not close it
  const arm = setTimeout(() => {
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', closeFormatMenu);
  }, 0);
  open = {
    el: menu,
    dock,
    close: () => {
      // a menu closed before it was armed must not leave listeners behind
      clearTimeout(arm);
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', closeFormatMenu);
      menu.remove();
      if (dock) document.documentElement.style.removeProperty('--dock-h');
    },
  };
  // the docked menu lies over the bottom of the window: the page keeps that much room below its last line
  if (dock) document.documentElement.style.setProperty('--dock-h', `${menu.offsetHeight}px`);
  // the menu can come up after the cursor was scrolled into view (the first tap in the text): lift the line above it, once
  if (dock && view.hasFocus) requestAnimationFrame(() => view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: 'nearest', yMargin: 8 }) }));
}

let savedViewsHost: (() => Array<{ label: string; template: string }>) | null = null;
let makeSnippetHost: ((view: EditorView) => void) | null = null;

/** One thing the menu can do, for the slash menu: the same items, by name. */
export interface FormatItem {
  label: string;
  /** a hint shown beside it: the shortcut, or how the result looks */
  detail: string;
  run: (view: EditorView) => void;
}

/** Every item of the selection menu, in the order of the menu. */
export function formatItems(): FormatItem[] {
  const items: FormatItem[] = [];
  const tool = (t: Tool): void => void items.push({ label: t.label, detail: t.hint ?? '', run: (v) => (t.action ? t.action(v) : t.inline ? toggleInline(v, t.inline) : toggleBlock(v, t.block!)) });
  for (const t of INLINE) tool(t);
  for (const h of HEADINGS) items.push({ label: h.label, detail: h.sample, run: (v) => toggleBlock(v, h.block) });
  tool(QUOTE);
  tool(CODEBLOCK);
  for (const b of BULLET_VARIANTS) items.push({ label: `${b.label} list`, detail: b.sample, run: (v) => toggleBlock(v, b.block) });
  for (const n of NUMBER_VARIANTS) items.push({ label: `${n.label} list`, detail: n.sample, run: (v) => toggleBlock(v, n.block) });
  tool(TASKS);
  items.push({ label: 'Outdent list item', detail: '', run: (v) => void outdentListItems(v) });
  items.push({ label: 'Indent list item', detail: '', run: (v) => void indentListItems(v) });
  items.push({ label: 'Table', detail: '2 \u00d7 2', run: (v) => void insertTable(v) });
  items.push({ label: 'Database view', detail: 'Ctrl+Alt+V', run: (v) => void insertViewBlock(v) });
  items.push({ label: 'View of a data file', detail: 'CSV, JSON, YAML', run: (v) => void insertDataViewBlock(v) });
  items.push({ label: 'Chart (Vega-Lite)', detail: 'bars, lines, points…', run: (v) => void insertChartBlock(v) });
  items.push({ label: 'Diagram (Mermaid)', detail: 'flowchart', run: (v) => void insertMermaidBlock(v) });
  for (const q of savedViewsHost ? savedViewsHost().slice(0, 30) : []) items.push({ label: `View: ${q.label}`, detail: 'saved query', run: (v) => void insertViewBlock(v, q.template) });
  items.push({ label: 'Select all text', detail: '', run: (v) => void selectAllAsText(v) });
  items.push({ label: 'Select all as HTML', detail: '', run: (v) => void selectAllAsHtml(v) });
  return items;
}

export interface FormatMenuOptions {
  /** Also show the menu when the mouse is released with text selected (default true). */
  onSelection?: boolean;
  /** Spell checker behind the suggestions on a misspelt word. */
  spell?: SpellHost;
  /** Thesaurus behind the synonyms offered for a word that is spelled right. */
  thesaurus?: ThesaurusHost;
  /** The workspace's saved queries: the drop-down beside "Insert database view" offers a view of each. `template` is the block's text. */
  savedViews?: () => Array<{ label: string; template: string }>;
  /** “Make a snippet…”, offered when text is selected. */
  makeSnippet?: (view: EditorView) => void;
}

/**
 * Right-click (and, optionally, selecting text with the mouse) opens the menu. On a touch screen a long press is left to the
 * system, which selects the word; the menu then appears along the bottom edge once a selection has settled.
 */
/** How tall the docked menu was when it was last shown: while the editor is being typed in, the text stays above that much, even in the moment the menu is made again. */
let dockHeight = 0;

export function formatMenu(options: FormatMenuOptions = {}): Extension {
  savedViewsHost = options.savedViews ?? null;
  makeSnippetHost = options.makeSnippet ?? null;
  /** what the last pointer in the editor was: 'mouse', 'pen' or 'touch' */
  let lastPointer = 'mouse';
  let settle: ReturnType<typeof setTimeout> | undefined;
  let settlePending = false;
  let burstStart: { from: number; to: number } | null = null;
  return [
    EditorView.domEventHandlers({
      pointerdown: (e) => {
        lastPointer = e.pointerType || lastPointer;
        return false;
      },
      contextmenu: (e, view) => {
        const readOnly = view.state.readOnly; // nothing to format in a page that cannot change: only select and copy
        if (lastPointer === 'touch') return false; // a long press selects a word: do not take it away
        e.preventDefault();
        // right-clicking outside the selection puts the cursor there first, as in any text editor
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        const sel = view.state.selection.main;
        if (pos !== null && (pos < sel.from || pos > sel.to)) view.dispatch({ selection: { anchor: pos } });
        if (readOnly) {
          showFormatMenu(view, e.clientX, e.clientY, undefined, undefined, { selectOnly: true, inspectAt: { x: e.clientX, y: e.clientY } });
          return true;
        }
        const target = misspeltAt(view, pos, options.spell);
        const synonyms = target ? null : synonymsAt(view, pos, options.thesaurus);
        const mark = (e.target as HTMLElement | null)?.closest?.('.cm-yaml-lint') as HTMLElement | null;
        const lint: { help?: { page: string; heading: string }; fix?: { label: string; from: number; to: number; insert: string } } = {};
        try {
          if (mark?.dataset.help) lint.help = JSON.parse(mark.dataset.help);
          if (mark?.dataset.fix) lint.fix = JSON.parse(mark.dataset.fix);
        } catch {
          /* a mark without usable data has no help */
        }
        showFormatMenu(view, e.clientX, e.clientY, target && options.spell ? { target, host: options.spell } : undefined, synonyms ?? undefined, { inspectAt: { x: e.clientX, y: e.clientY }, lint });
        return true;
      },
      mouseup: (e, view) => {
        if (options.onSelection === false || view.state.readOnly || e.button !== 0 || view.state.selection.main.empty) return false;
        if (lastPointer === 'touch') return false; // touch has its own menu, below
        const to = view.state.selection.main.to;
        const c = view.coordsAtPos(to);
        // let the selection settle (a double click selects a word on the second mouseup)
        setTimeout(() => {
          if (view.state.selection.main.empty || !view.hasFocus) return;
          showFormatMenu(view, c ? c.left : e.clientX, (c ? c.bottom : e.clientY) + 6);
        }, 0);
        return false;
      },
      keydown: () => {
        if (open && !open.dock) closeFormatMenu(); // the docked menu stays while typing
        return false;
      },
    }),
    // touch: show the menu along the bottom once the selection has stopped moving (the handles are still being dragged until then),
    // and take it away when the selection goes
    EditorView.updateListener.of((u) => {
      if (options.onSelection === false || lastPointer !== 'touch') return;
      if (!u.selectionSet && !u.focusChanged && !u.docChanged) return;
      const view = u.view;
      clearTimeout(settle);
      // on a touch screen the menu is there whenever the editor has the focus (and so the keyboard is up), not only for a selection
      if (view.state.readOnly) {
        settlePending = false;
        if (open?.dock) closeFormatMenu();
        return;
      }
      if (!view.hasFocus) {
        settlePending = false;
        // A tap in the text can lose the focus for a moment and give it back at once. Taking the menu away then, and putting it
        // back, made it blink and sometimes land over the line being edited: only a focus that stays lost takes it away.
        settle = setTimeout(() => {
          if (!view.hasFocus && open?.dock) {
            dockHeight = 0;
            closeFormatMenu();
          }
        }, 500);
        return;
      }
      if (!settlePending) burstStart = u.startState.selection.main;
      settlePending = true;
      settle = setTimeout(() => {
        settlePending = false;
        const was = burstStart;
        burstStart = null;
        if (view.state.readOnly || !view.hasFocus) return;
        // The system's own "Select all" selects what is drawn, and a long page is drawn a part at a time: a selection that is
        // (nearly) the drawn part of a longer page, reached in one jump from a small selection or none, was meant to be all of
        // it. (Dragging a handle moves a little at a time, so it is not mistaken for this; the first test, for a selection that
        // is exactly the drawn part, needs no jump.)
        {
          const m = view.state.selection.main;
          const vp = view.viewport;
          const len = view.state.doc.length;
          const drawn = vp.to - vp.from;
          const partial = vp.from > 0 || vp.to < len;
          const exact = m.from === vp.from && m.to === vp.to && m.to - m.from > 200;
          const jumped = !!was && drawn > 200 && m.to - m.from >= drawn * 0.85 && was.to - was.from < drawn * 0.3 && m.from <= vp.from + drawn * 0.1 && m.to >= vp.to - drawn * 0.1;
          if (partial && (exact || jumped) && !(m.from === 0 && m.to === len)) {
            view.dispatch({ selection: { anchor: 0, head: len } });
            return;
          }
        }
        // a single word that is selected (a long press selects one): its spelling or synonyms hang above the docked menu
        const sel = view.state.selection.main;
        const target = misspeltAt(view, sel.from + 1 <= sel.to ? sel.from + 1 : sel.from, options.spell);
        const wholeWord = !!target && target.from === sel.from && target.to === sel.to;
        // no synonyms on a touch screen: the list covers the text being edited
        showFormatMenu(view, 0, 0, wholeWord && target && options.spell && !sel.empty ? { target, host: options.spell } : undefined, undefined, { dock: true });
      }, 350);
    }),
    // keep the line being edited above the docked menu
    EditorView.scrollMargins.of((view) => (open?.dock ? { bottom: open.el.offsetHeight } : dockHeight > 0 && view.hasFocus ? { bottom: dockHeight } : null)),
  ];
}
