import { type Completion, type CompletionContext, type CompletionResult, startCompletion } from '@codemirror/autocomplete';
import { Facet } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { addFrontmatter, hasFrontmatter } from './attributes';
import { type FormatItem, formatItems } from './formatMenu';

/** More things the app wants in the `/` menu (starter pages, for one); each is run like the others after the slash is removed. */
export const slashExtras = Facet.define<FormatItem[], FormatItem[]>({ combine: (v) => v.flat() });

const today = (): string => {
  const d = new Date();
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const now = (): string => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/**
 * Put a block of lines where the cursor is, with a blank line before it (after text) and after it, as Markdown needs
 * around a fence or a break; the cursor goes `cursor` characters into the block.
 */
function block(view: EditorView, text: string, cursor: number): void {
  const at = view.state.selection.main.head;
  const line = view.state.doc.lineAt(at);
  const prev = line.number > 1 ? view.state.doc.line(line.number - 1).text : '';
  const lead = prev.trim() === '' ? '' : '\n';
  const next = line.number < view.state.doc.lines ? view.state.doc.line(line.number + 1).text : '';
  // one blank line after it: the page's own line break follows, and a blank line that is already there is kept as the one
  const trail = line.number === view.state.doc.lines ? '\n\n' : next.trim() !== '' ? '\n' : '';
  view.dispatch({ changes: { from: at, insert: `${lead}${text}${trail}` }, selection: { anchor: at + lead.length + cursor }, scrollIntoView: true, userEvent: 'input' });
  view.focus();
}

/** Put text where the cursor is (the line is empty once the slash is gone), with the cursor at `cursor` characters into it. */
function put(view: EditorView, text: string, cursor = text.length): void {
  const at = view.state.selection.main.head;
  view.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + cursor }, scrollIntoView: true, userEvent: 'input' });
  view.focus();
}

/** What the `/` menu offers besides the formatting items: things people look for there that are not formatting. */
export function insertItems(state: import('@codemirror/state').EditorState): FormatItem[] {
  const items: FormatItem[] = [
    { label: 'Link to a page', detail: '[[', run: (v) => { put(v, '[[]]', 2); startCompletion(v); } },
    { label: 'Embed a page or file', detail: '![[', run: (v) => { put(v, '![[]]', 3); startCompletion(v); } },
    {
      label: 'Divider',
      detail: '---',
      run: (v) => {
        const at = v.state.selection.main.head;
        const line = v.state.doc.lineAt(at);
        // a line of dashes right under text would make that text a heading, so a blank line comes first
        const prev = line.number > 1 ? v.state.doc.line(line.number - 1).text : '';
        put(v, `${prev.trim() === '' ? '' : '\n'}---\n\n`);
      },
    },
    { label: 'Today’s date', detail: today(), run: (v) => put(v, today()) },
    { label: 'Date and time', detail: `${today()} ${now()}`, run: (v) => put(v, `${today()} ${now()}`) },
    { label: 'Embed a template', detail: '![[@', run: (v) => { put(v, '![[@]]', 4); startCompletion(v); } },
    {
      label: 'Slide',
      detail: '::: slide',
      // a slide block of its own, its title ready to type
      run: (v) => block(v, '::: slide\n# \n\n:::', '::: slide\n# '.length),
    },
    {
      label: 'Two columns',
      detail: 'on a slide',
      run: (v) => block(v, '::: column-left\n\n:::\n\n::: column-right\n\n:::', '::: column-left\n'.length),
    },
    { label: 'Table of contents', detail: '${toc()}', run: (v) => block(v, '${toc()}', '${toc()}'.length) },
    { label: 'Abbreviation', detail: '*[HTML]: its meaning', run: (v) => block(v, '*[]: ', 2) },
    { label: 'Page break', detail: '+++ (Word, PDF)', run: (v) => block(v, '+++', 3) },
  ];
  if (!hasFrontmatter(state)) items.push({ label: 'Properties', detail: 'name: value, at the top of the page', run: (v) => void addFrontmatter(v) });
  return [...items, ...state.facet(slashExtras)];
}

/** Whether a position is in code, a table or front matter, where a slash is just a slash. */
function inLiteral(ctx: CompletionContext): boolean {
  for (let at: SyntaxNode | null = syntaxTree(ctx.state).resolveInner(ctx.pos, -1); at; at = at.parent) {
    if (['FencedCode', 'CodeBlock', 'InlineCode', 'Frontmatter', 'Table', 'HTMLBlock'].includes(at.name)) return true;
  }
  return false;
}

/**
 * A slash at the start of a line (or of an empty list item) lists what the selection menu offers; going on typing narrows the list, and choosing one takes
 * the slash and what was typed away and does it.
 */
export function slashCompletionSource() {
  return (ctx: CompletionContext): CompletionResult | null => {
    const line = ctx.state.doc.lineAt(ctx.pos);
    const before = line.text.slice(0, ctx.pos - line.from);
    // at the start of a line, or of an empty list item ("3. /"), where what is chosen goes in the item
    const m = /^(\s*(?:(?:[-*+]|\d{1,9}[.)]|[a-zA-Z][.)]|[ivxlcdmIVXLCDM]{1,8}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?)\/([\w .-]*)$/.exec(before);
    if (!m || inLiteral(ctx)) return null;
    const slash = line.from + m[1]!.length;
    const options: Completion[] = [...formatItems(), ...insertItems(ctx.state)].map((it: FormatItem, i) => ({
      label: it.label,
      detail: it.detail,
      type: 'keyword',
      boost: -i, // the order of the menu, when nothing has been typed
      apply: (view, _c, _from, to) => {
        view.dispatch({ changes: { from: slash, to }, selection: { anchor: slash } });
        it.run(view);
      },
    }));
    return { from: slash + 1, options, validFor: /^[\w .-]*$/ };
  };
}

/** Put `![[]]` in place of `from`–`to`, the cursor inside, and offer the pages (to show a page, or a section of one, there). */
export function startEmbed(view: EditorView, from: number, to: number): void {
  const end = view.state.doc.length;
  const a = Math.min(from, end);
  view.dispatch({ changes: { from: a, to: Math.min(Math.max(to, a), end), insert: '![[]]' }, selection: { anchor: a + 3 }, scrollIntoView: true, userEvent: 'input' });
  view.focus();
  startCompletion(view);
}
