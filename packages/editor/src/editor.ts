import { autocompletion, type Completion, type CompletionContext, type CompletionResult, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyField, historyKeymap, indentWithTab, redo, redoDepth, undo, undoDepth } from '@codemirror/commands';
import { Compartment, type Extension, EditorState, Facet, Prec, type StateEffect, Transaction } from '@codemirror/state';
import { drawSelection, EditorView, keymap } from '@codemirror/view';
import { fixedSelection } from './selectionLayer';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { createSearchPanel } from './searchPanel';
import { type SchemaHint, refreshHints, yamlDocument, yamlHints } from './yamlHints';
import { yamlCompletionSource } from './yamlComplete';
import type { FrontmatterHost } from './yamlLint';
import { slashCompletionSource, slashExtras } from './slashMenu';
import type { FootnoteOrphan } from './footnotes';
import { addFrontmatter, attributeBar, hasFrontmatter } from './attributes';
import { htmlDrawHost, viewBlockHost, type ViewBlockHost } from './blocks';
import { tableExportHost, type TableExportHandler } from './tables';
import { parseCanvas } from '@cave-notes/ui-canvas';
import { canvasFlag, canvasMode, canvasTheme, canvasViewOf, type CanvasEditorHost } from './canvas';
import { viewFileFlag, viewFileMode, viewFileTheme, type ViewFileEditorHost } from './viewFile';
import { conflicts } from './conflicts';
import { divs } from './divs';
import { codeActions, codeActionsTheme, codeRunHost, type CodeRunHost } from './codeActions';
import { embedHost, embeds, type EmbedHost } from './embeds';
import { queryLinks } from './queryLinks';
import { expressions } from './expressions';
import { dashes, spacedEllipsis } from './dashes';
import { toc } from './toc';
import { footnotes, openingFixes } from './footnotes';
import { formatMenu, type SpellHost, type ThesaurusHost } from './formatMenu';
import { toggleInline } from './formatting';
import { commentAutoClose, criticAutoClose, fenceAutoClose, insertLink, insertViewBlock, listEnterKeepsSpace, pairOnlyBesideSpace, toggleWrap } from './commands';
import { type Annotation, annotationsOf, criticMarkup, removeAnnotation } from './critic';
import { indentGuide } from './indentGuide';
import { type ListConfig, listConfig, listSupport } from './lists';
import { listPaste } from './listPaste';
import { type FollowableLink, linkAt } from './links';
import { type LinkStatus, fullRender, livePreview, refreshPreview } from './livePreview';
import { markdownSupport } from './markdown';
import { extractOutline, findHeading, isHeading, type OutlineItem } from './outline';
import { fixDoubleCapitals } from './capitals';
import { LEFT_DOUBLE, LEFT_SINGLE, replaceWrappingMark, smartQuotes } from './smartQuotes';
import { noteTheme } from './theme';
import { codeScroll } from './codeScroll';
import { selectAll, type HtmlRenderer } from './selectAll';

/**
 * The title heading of a page: its `# Heading` text and the 1-based line it is on, but only when it is the first thing on the
 * page (after any frontmatter and blank lines). A level-1 heading partway through the text is a section, not the title.
 */
export function findFirstH1(lines: Iterable<string>, limit = 400): { text: string; line: number } | null {
  let n = 0;
  let inFront = false;
  for (const raw of lines) {
    n++;
    if (n > limit) return null;
    const line = raw.replace(/\r$/, '');
    if (n === 1 && /^---[ \t]*$/.test(line)) {
      inFront = true;
      continue;
    }
    if (inFront) {
      if (/^(---|\.\.\.)[ \t]*$/.test(line)) inFront = false;
      continue;
    }
    if (line.trim() === '') continue;
    const h = /^ {0,3}#[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/.exec(line);
    return h ? { text: h[1]!.trim(), line: n } : null; // the first thing there is decides
  }
  return null;
}

/** the drag data type that carries the path of a page dragged out of a list of pages */
export const PAGE_DRAG = 'application/x-cave-page';
/** the drag data type that carries the path of a file that is not a note, dragged out of the sub-page bar */
export const FILE_DRAG = 'application/x-cave-file';

export interface WikilinkSuggestion {
  label: string;
  /** shown dimmed beside the label, e.g. the page path */
  detail?: string;
}

export interface EditorOptions {
  parent: HTMLElement;
  /** The document changed (called for every edit). */
  onChange?: (text: string) => void;
  /** The outline changed (after load and after edits). */
  onOutline?: (items: OutlineItem[]) => void;
  /** Ctrl/Cmd+click on a link. */
  onOpenLink?: (link: FollowableLink, event: MouseEvent) => void;
  /** Offers a Run button on shell code blocks (every code block has a Copy button regardless). */
  codeRun?: CodeRunHost;
  /** A button written as `[=Label](automation:rule-id)` was clicked: run that automation rule for this page. */
  onRunAutomation?: (ruleId: string, event: MouseEvent) => void;
  /** The preview button of a `::: slide` block was clicked: `line` is its opening fence's line (1-based). With this, the buttons are shown. */
  onPreviewSlide?: (line: number, event: MouseEvent) => void;
  /** Right-click on a link to a page or file. Return true when a menu of your own is shown (the formatting menu is then not). */
  onLinkMenu?: (link: FollowableLink, event: MouseEvent) => boolean;
  /** Files dropped on the text (`pos`: the document offset under the pointer, or null). */
  onDropFiles?: (files: File[], pos: number | null) => void;
  /** Pictures pasted with nothing else (a screenshot, an image copied from a program): kept beside the page and shown at the cursor. */
  onPasteImages?: (images: File[], from: number, to: number) => void;
  /** a page dragged in from the page tree, the search results or the sub-page bar (its path): make a link to it at `pos` */
  onDropPage?: (path: string, pos: number | null, workspace?: string) => void;
  /** a file that is not a note, dragged in from the sub-page bar (its path in the workspace): make a link to it at `pos` */
  onDropFile?: (path: string, pos: number | null, workspace?: string) => void;
  /** Ctrl+S. */
  onSave?: () => void;
  /** The cursor moved to another line, or the document changed so that it is on another line (not for every keystroke). */
  onLineChange?: () => void;
  /** The selected text changed: all of it (several selections joined by a line break), or '' when nothing is selected. */
  onSelection?: (text: string) => void;
  /** The attributes the schema declares (with what it says about them), shown in their own colour with a hover text in frontmatter. */
  schemaAttributes?: () => SchemaHint[];
  /** Saved query names, for `query: !Name` in a view block; with `schemaAttributes` this turns on completion in frontmatter and view blocks. */
  savedQueryNames?: () => string[];
  /** the data files a view's `source:` can name, for its completion */
  dataFiles?: () => Promise<string[]>;
  /** A check of a whole ```view block by the views' own reader: the problem it finds in the block's text, or null. */
  viewProblem?: (source: string) => string | null;
  /** The slide themes, export styles and icons the app has, so that frontmatter naming one that does not exist gets a warning. */
  knownNames?: FrontmatterHost;
  /** A reference or a footnote was deleted and the other one is still there: the host may ask whether to delete that too (and call `remove`). */
  onFootnoteOrphan?: (o: FootnoteOrphan) => void;
  /** A slash at the start of a line lists what the selection menu offers (for a keyboard; a touch screen has its own bar). */
  slashMenu?: boolean;
  /** More entries for the `/` menu (starter pages); each is run, after the slash is taken away, with the editor view. */
  slashItems?: Array<{ label: string; detail: string; run: (view: EditorView) => void }>;
  /** The editor lost focus. */
  onBlur?: () => void;
  /** Suggestions for text typed after "[[". */
  wikilinkCompletions?: (query: string) => Promise<WikilinkSuggestion[]>;
  /** The last choice of the `[[` list, for a name that no page has: the link is written as typed, and this makes the page and goes to it. */
  createLinkedPage?: (name: string) => void;
  /** Status of a wikilink by its written target, to colour broken links. */
  linkStatus?: (raw: string) => LinkStatus;
  /** Map an image path from the note to a loadable URL (or null to show alt text). */
  resolveAsset?: (href: string) => string | null;
  /** Show the hover bar above the text with "Add attributes" and the syntax help (default true). */
  attributeBar?: boolean;
  /** Draws ```view blocks (database views). Without it they stay plain code blocks. */
  viewBlock?: ViewBlockHost;
  /** A table's menu offers to save it as CSV, xlsx or ods: this does it (without it the menu has no such entries). */
  onExportTable?: TableExportHandler;
  /** draws `![[…]]` embeds; without it they stay plain text */
  embed?: EmbedHost;
  /** Typing " or ' writes curly quotes (undo turns one back into the straight character). Default true. */
  smartQuotes?: boolean;
  /** a word typed as THis becomes This when it ends (not HIs: a plural abbreviation); default on */
  fixCapitals?: boolean;
  /** Typing -- writes an en dash and --- an em dash (undo gives the hyphens back). Default true. */
  dashes?: boolean;
  /** Draws a `.canvas` file as a canvas (see `load`'s `canvas` option). Without it such a file is shown as plain text. */
  canvas?: CanvasEditorHost;
  /** Draws a `.view` file as a database view that fills the editor (see `load`'s `viewFile` option). Without it such a file is shown as text. */
  viewFile?: ViewFileEditorHost;
  /** The canvas on screen, when a `.canvas` file is shown (`present`), and when it goes. */
  onCanvas?: (cv: import('@cave-notes/ui-canvas').CanvasView, present: boolean) => void;
  /** Right-click opens the formatting menu (default true). */
  formatMenu?: boolean;
  /** The menu also opens when text is selected with the mouse (default true). */
  selectionMenu?: boolean;
  /** Turns the page into HTML for "Select all as HTML" then copy; without it the page as drawn is copied. */
  renderHtml?: HtmlRenderer;
  /** Spell checker for the right-click menu: suggestions for a misspelt word and "Add to Dictionary". */
  spell?: SpellHost;
  /** Thesaurus for the right-click menu: synonyms to replace a single word with. */
  thesaurus?: ThesaurusHost;
  /** Saved queries offered in the selection menu's "Insert database view" drop-down. */
  savedViews?: () => Array<{ label: string; template: string }>;
  /** “Make a snippet…” in the right-click menu when text is selected: the app asks for its name and keeps it. */
  onMakeSnippet?: (view: EditorView) => void;
  /** Hierarchical list styles (see ListConfig); can be changed later with setListOptions. */
  lists?: Partial<ListConfig>;
}

/** True in the state of a document shown as plain text (a YAML settings file): no Markdown preview, outline or title. */
export const plainMode = Facet.define<boolean, boolean>({ combine: (v) => v.some(Boolean) });
/** Set in a Markdown page shown as its source: the Markdown as text, coloured, with no live preview. */
export const sourceMode = Facet.define<boolean, boolean>({ combine: (v) => v.some(Boolean) });

/** The colours of Markdown shown as its source. */
const sourceHighlight = HighlightStyle.define([
  { tag: tags.heading, fontWeight: '700', color: 'var(--accent-color)' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: [tags.link, tags.url], color: 'var(--accent-color)' },
  { tag: tags.quote, fontStyle: 'italic' },
  { tag: [tags.processingInstruction, tags.contentSeparator, tags.meta, tags.comment], color: 'var(--dim-fg)' },
  { tag: tags.monospace, color: 'var(--dim-fg)' },
]);

/**
 * True in the state of a page shown before its workspace is open (see `load`'s `early`): the Markdown is drawn, but nothing
 * the workspace draws or answers (```view and diagram blocks, embeds, images, link colours, `[[` suggestions, drops).
 */
export const earlyMode = Facet.define<boolean, boolean>({ combine: (v) => v.some(Boolean) });

/** The options with every part that needs the workspace taken away (see `earlyMode`). */
function withoutWorkspace(o: EditorOptions): EditorOptions {
  const {
    viewBlock: _viewBlock, embed: _embed, codeRun: _codeRun, onExportTable: _onExportTable, linkStatus: _linkStatus, resolveAsset: _resolveAsset,
    wikilinkCompletions: _wikilinkCompletions, createLinkedPage: _createLinkedPage, schemaAttributes: _schemaAttributes, savedQueryNames: _savedQueryNames,
    viewProblem: _viewProblem, savedViews: _savedViews, onMakeSnippet: _onMakeSnippet, slashItems: _slashItems, onDropFiles: _onDropFiles, onPasteImages: _onPasteImages, onDropPage: _onDropPage, onDropFile: _onDropFile,
    onRunAutomation: _onRunAutomation, onPreviewSlide: _onPreviewSlide, onOpenLink: _onOpenLink, onLinkMenu: _onLinkMenu, onFootnoteOrphan: _onFootnoteOrphan, renderHtml: _renderHtml,
    knownNames: _knownNames,
    ...rest
  } = o;
  return rest;
}

const plainTheme = EditorView.theme({
  '.cm-content': { fontFamily: 'var(--mono-font, monospace)', fontSize: 'var(--mono-font-size, 0.9em)' },
});

function wikilinkSource(fetch: NonNullable<EditorOptions['wikilinkCompletions']>, create?: EditorOptions['createLinkedPage']) {
  return async (ctx: CompletionContext): Promise<CompletionResult | null> => {
    const m = ctx.matchBefore(/!?\[\[[^\]\n|#]*/);
    if (!m) return null;
    const query = m.text.replace(/^!?\[\[/, '');
    const items = await fetch(query);
    const typed = query.trim();
    // "Create page": for a name that is no page's name (and is no path, which a page's name cannot be)
    // (not for `@name`, which names a template block, not a page)
    const canCreate = !!create && typed !== '' && !typed.startsWith('@') && !/[\\/]/.test(typed) && !items.some((it) => it.label.toLowerCase() === typed.toLowerCase());
    if (!items.length && !canCreate) return null;
    const start = m.from + m.text.indexOf('[[') + 2;
    const write = (view: EditorView, from: number, to: number, label: string): void => {
      // bring the closing brackets up to two: none, one (a stray from auto-closing) or both may already be there
      const have = /^\]{0,2}/.exec(view.state.doc.sliceString(to, to + 2))![0].length;
      const insert = label + ']'.repeat(2 - have);
      view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + label.length + 2 } });
    };
    return {
      from: start,
      // The pages are matched by the query itself; no validFor, so every keystroke asks again and the list narrows as you type.
      filter: false,
      options: items.map((it): Completion => ({
        label: it.label,
        ...(it.detail ? { detail: it.detail } : {}),
        type: 'text',
        apply: (view: EditorView, _c: unknown, from: number, to: number) => write(view, from, to, it.label),
      })).concat(
        canCreate
          ? [{
              label: `Create page “${typed}”`,
              detail: 'and open it',
              type: 'create',
              boost: -99,
              apply: (view: EditorView, _c: unknown, from: number, to: number) => {
                write(view, from, to, typed);
                create!(typed);
              },
            }]
          : [],
      ),
    };
  };
}

const safeDecode = (t: string): string => {
  try {
    return decodeURIComponent(t);
  } catch {
    return t;
  }
};

/** A Markdown note editor with live preview. One instance edits one page at a time. */
/**
 * Undo and Redo on every platform: Ctrl+Z undoes, and both Ctrl+Shift+Z and Ctrl+Y redo (CodeMirror's own history keymap
 * binds only one of the two redo keys on each system, so a person used to the other found no Redo).
 */
export const undoRedoKeymap = [
  { key: 'Mod-z', run: undo, preventDefault: true },
  { key: 'Mod-Shift-z', run: redo, preventDefault: true },
  { key: 'Mod-y', run: redo, preventDefault: true },
];

const wrapAttributes = (on: boolean): Extension => (on ? EditorView.editorAttributes.of({ class: 'cm-wrapcode' }) : []);

export class NoteEditor {
  readonly view: EditorView;
  private readonly opts: EditorOptions;
  private readonly extensions: Extension;
  /** the last report to `onSelection` was for a non-empty selection */
  private hadSelection = false;
  private readonly plainExtensions: Extension;
  /** made the first time a Markdown page is shown as its source */
  private sourceExtensions: Extension | null = null;
  /** `cm-wrapcode` for a page shown as its source: its own setting (wrapped unless it is turned off) */
  private readonly sourceWrapCompartment = new Compartment();
  private wrapSource = true;
  /** made the first time a page is shown before its workspace is open */
  private earlyExtensions: Extension | null = null;
  private outlineLists = false;
  private readonly listCompartment = new Compartment();
  /** `cm-wrapcode` on the editor's element. Set through CodeMirror (not with classList): it rewrites that element's class on every focus change, which used to switch wrapping off again. */
  private readonly wrapCompartment = new Compartment();
  private readonly capsCompartment = new Compartment();
  private fixCaps = true;
  private wrapCode = false;
  private listOptions: Partial<ListConfig>;
  /** Space at the bottom of the editor that something lies over (the children bar): typing near it scrolls the text above it. */
  private bottomInset = 0;
  private lastLine = 1;
  /** Was the title heading's line (the first thing on the page) typed in since the page was shown or this was last cleared? */
  titleTouched = false;

  constructor(opts: EditorOptions) {
    this.opts = opts;
    this.listOptions = opts.lists ?? {};
    this.fixCaps = opts.fixCapitals !== false;
    this.extensions = this.buildExtensions();
    this.plainExtensions = this.buildPlainExtensions();
    this.view = new EditorView({ state: this.createState(''), parent: opts.parent });
    this.tuneAndroidInput(this.view);
    // a drag over the empty part of the pane (below a short page, beside the text) is a drop target too: the handlers on the
    // text itself only see what is over the text
    const outside = (e: Event): boolean => !this.view.contentDOM.contains(e.target as Node | null) && !this.view.state.facet(earlyMode);
    this.hostDrag = (e: DragEvent): void => {
      if (outside(e)) this.dragOver(e, this.view);
    };
    this.hostDrop = (e: DragEvent): void => {
      if (outside(e)) this.dropped(e, this.view);
    };
    opts.parent.addEventListener('dragover', this.hostDrag);
    opts.parent.addEventListener('dragleave', this.hostLeave);
    document.addEventListener('dragend', this.clearDropReady, true);
    document.addEventListener('drop', this.clearDropReady, true);
    opts.parent.addEventListener('drop', this.hostDrop);
  }

  private hostLeave = (e: DragEvent): void => {
    if (!(e.relatedTarget instanceof Node) || !this.opts.parent.contains(e.relatedTarget)) this.clearDropReady();
  };
  private hostDrag: (e: DragEvent) => void = () => {};
  private hostDrop: (e: DragEvent) => void = () => {};

  /** Where a dragged thing would go: a page or a file becomes a link, files from outside the app are added. True when handled. */
  private dragOver(e: DragEvent, view: EditorView): boolean {
    const o = this.opts;
    void view;
    const types = e.dataTransfer?.types;
    // a database view inside the page has its own idea of what a dropped page means
    const inView = (e.target as HTMLElement | null)?.closest?.('.view-block');
    if (!inView && types && ((o.onDropPage && types.includes(PAGE_DRAG)) || (o.onDropFile && types.includes(FILE_DRAG)))) {
      e.preventDefault();
      // 'copy', not 'link': it is the one the system's drag always accepts, and the page is only being given a link to the source
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      this.showDropReady();
      return true;
    }
    if (!o.onDropFiles || !types?.includes('Files')) return false;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    return true;
  }

  /** Outline the page while a page or file is dragged over it, so it is clear that it takes the drop; it stays until the drag leaves, ends or drops. */
  private showDropReady(): void {
    this.opts.parent.classList.add('drop-ready');
  }

  private clearDropReady = (): void => {
    this.opts.parent.classList.remove('drop-ready');
  };

  private dropped(e: DragEvent, view: EditorView): boolean {
    this.opts.parent.classList.remove('drop-ready');
    const o = this.opts;
    const inView = (e.target as HTMLElement | null)?.closest?.('.view-block');
    // the nearest place in the text, also for a drop on empty space beside or below it
    const at = (): number | null => view.posAtCoords({ x: e.clientX, y: e.clientY }, false);
    const workspace = e.dataTransfer?.getData('application/x-cave-workspace') || undefined;
    const page = !inView && o.onDropPage ? e.dataTransfer?.getData(PAGE_DRAG) : '';
    if (page) {
      e.preventDefault();
      o.onDropPage!(page, at(), workspace);
      return true;
    }
    const file = !inView && o.onDropFile ? e.dataTransfer?.getData(FILE_DRAG) : '';
    if (file) {
      e.preventDefault();
      o.onDropFile!(file, at(), workspace);
      return true;
    }
    const files = e.dataTransfer ? [...e.dataTransfer.files] : [];
    if (!o.onDropFiles || files.length === 0) return false;
    e.preventDefault();
    o.onDropFiles(files, at());
    return true;
  }

  private buildExtensions(early = false): Extension {
    const o = early ? withoutWorkspace(this.opts) : this.opts;
    const ctrlClass = (on: boolean, view: EditorView): void => {
      view.dom.classList.toggle('cm-ctrl-held', on);
    };
    return [
      early ? earlyMode.of(true) : [],
      history(),
      drawSelection(),
      fixedSelection(),
      replaceWrappingMark(o.smartQuotes !== false), // a lone quote or bracket that is selected is replaced, not wrapped
      closeBrackets(),
      // curly pairs are brackets too, so Backspace between them removes both; the rest is the Markdown default
      Prec.high(EditorState.languageData.of(() => [{ closeBrackets: { brackets: ['(', '[', '{', "'", '"', '`', LEFT_DOUBLE, LEFT_SINGLE] } }])),
      o.smartQuotes === false ? [] : smartQuotes(),
      pairOnlyBesideSpace(), // after the smart quotes, which write their own pairs
      commentAutoClose(), // `<!--` closes with ` -->`
      criticAutoClose(), // `{>>` closes with `<<}`, `{==` with `==}`
      o.dashes === false ? [] : [dashes(), spacedEllipsis()],
      this.capsCompartment.of(this.fixCaps ? fixDoubleCapitals() : []),
      listPaste(),
      // right-click on a link: the host's own menu first; a drag of files over the text is a drop target
      Prec.highest(
        EditorView.domEventHandlers({
          contextmenu: (e, view) => {
            if (!o.onLinkMenu) return false;
            const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
            if (pos === null) return false;
            const link = linkAt(view.state, pos);
            if (!link || /^[a-z][a-z0-9+.-]+:/i.test(link.target) || link.target.startsWith('//')) return false;
            if (!o.onLinkMenu(link, e)) return false;
            e.preventDefault();
            return true;
          },
          paste: (e, view) => {
            if (early || !o.onPasteImages || view.state.readOnly) return false;
            const images = pastedImages(e);
            if (images.length === 0) return false;
            e.preventDefault();
            const { from, to } = view.state.selection.main;
            o.onPasteImages(images, from, to);
            return true;
          },
          dragover: (e, view) => !early && this.dragOver(e, view),
          drop: (e, view) => !early && this.dropped(e, view),
        }),
      ),
      o.formatMenu === false ? [] : formatMenu({ onSelection: o.selectionMenu !== false, ...(o.spell ? { spell: o.spell } : {}), ...(o.thesaurus ? { thesaurus: o.thesaurus } : {}), ...(o.savedViews ? { savedViews: o.savedViews } : {}), ...(o.onMakeSnippet ? { makeSnippet: o.onMakeSnippet } : {}) }),
      selectAll(o.renderHtml),
      fenceAutoClose(),
      footnotes(o.onFootnoteOrphan),
      listEnterKeepsSpace(),
      this.listCompartment.of(listConfig.of(this.listOptions)),
      this.wrapCompartment.of(wrapAttributes(this.wrapCode)),
      EditorView.scrollMargins.of(() => ({ bottom: this.bottomInset })),
      // the phone keyboard's own Undo and Redo arrive as input events, which CodeMirror does not turn into its history
      EditorView.domEventHandlers({
        beforeinput: (e, view) => {
          const t = (e as InputEvent).inputType;
          if (t !== 'historyUndo' && t !== 'historyRedo') return false;
          e.preventDefault();
          (t === 'historyUndo' ? undo : redo)(view);
          return true;
        },
      }),
      listSupport(),
      indentGuide(),
      criticMarkup(),
      o.attributeBar === false ? [] : attributeBar(),
      yamlHints(o.schemaAttributes, { ...(o.savedQueryNames ? { savedQueries: o.savedQueryNames } : {}), ...(o.viewProblem ? { viewProblem: o.viewProblem } : {}), ...(o.knownNames ?? {}) }),
      // Ctrl+F finds, Ctrl+H finds and replaces (the panel has both fields); F3 / Ctrl+G step through the matches
      search({ top: true, createPanel: createSearchPanel }),
      EditorView.lineWrapping,
      markdownSupport(),
      livePreview({
        ...(o.linkStatus ? { linkStatus: o.linkStatus } : {}),
        ...(o.resolveAsset ? { resolveAsset: o.resolveAsset } : {}),
      }),
      toc(),
      noteTheme,
      codeScroll,
      codeActions(),
      codeActionsTheme,
      divs({ slidePreview: !!o.onPreviewSlide }),
      conflicts(),
      o.slashMenu && o.slashItems?.length ? slashExtras.of(o.slashItems) : [],
      o.codeRun ? codeRunHost.of(o.codeRun) : [],
      o.viewBlock ? viewBlockHost.of(o.viewBlock) : [],
      htmlDrawHost.of({
        ...(o.resolveAsset ? { resolveAsset: o.resolveAsset } : {}),
        ...(o.onOpenLink ? { openLink: (href: string) => o.onOpenLink?.({ syntax: 'md', target: href, fragment: null, text: null, from: 0, to: 0 }, new MouseEvent('click', { ctrlKey: true })) } : {}),
      }),
      o.onExportTable ? tableExportHost.of(o.onExportTable) : [],
      o.embed ? [embedHost.of(o.embed), embeds(), queryLinks(), expressions()] : [],
      o.wikilinkCompletions || o.schemaAttributes || o.slashMenu
        ? autocompletion({
            override: [
              ...(o.wikilinkCompletions ? [wikilinkSource(o.wikilinkCompletions, o.createLinkedPage)] : []),
              ...(o.slashMenu ? [slashCompletionSource()] : []),
              ...(o.schemaAttributes ? [yamlCompletionSource({ attributes: o.schemaAttributes, savedQueries: o.savedQueryNames ?? (() => []), ...(o.dataFiles ? { dataFiles: o.dataFiles } : {}) })] : []),
            ],
            icons: false,
            defaultKeymap: false,
          })
        : [],
      keymap.of([
        { key: 'Mod-s', preventDefault: true, run: () => (o.onSave?.(), true) },
        { key: 'Mod-b', run: toggleWrap('**') },
        { key: 'Mod-i', run: toggleWrap('*') },
        { key: 'Mod-e', run: toggleWrap('`') },
        { key: 'Mod-Shift-x', run: toggleWrap('~~') },
        // (Ctrl+= and Ctrl+Shift+= are the window's zoom, as in a browser, and Ctrl+, is Preferences)
        { key: 'Mod-.', run: (v) => toggleInline(v, 'sup') },
        { key: 'Mod-Shift-.', run: (v) => toggleInline(v, 'sub') },
        { key: 'Mod-k', run: insertLink },
        { key: 'Mod-Alt-v', run: insertViewBlock },
        {
          key: 'Mod-h',
          preventDefault: true,
          run: (view) => {
            openSearchPanel(view);
            requestAnimationFrame(() => view.dom.querySelector<HTMLInputElement>('.cm-findbar input[name=replace]')?.focus());
            return true;
          },
        },
        ...searchKeymap,
        ...closeBracketsKeymap,
        ...completionKeymap,
        ...undoRedoKeymap,
        ...historyKeymap,
        indentWithTab,
        ...defaultKeymap,
      ]),
      EditorView.updateListener.of((u) => {
        if (u.selectionSet || u.docChanged) {
          const line = u.state.doc.lineAt(u.state.selection.main.head).number;
          if (line !== this.lastLine) {
            this.lastLine = line;
            o.onLineChange?.();
          }
        }
        if (o.onSelection && (u.selectionSet || (u.docChanged && this.hadSelection))) {
          const ranges = u.state.selection.ranges.filter((r) => !r.empty);
          if (ranges.length > 0 || this.hadSelection) {
            this.hadSelection = ranges.length > 0;
            o.onSelection(ranges.map((r) => u.state.sliceDoc(r.from, r.to)).join('\n'));
          }
        }
        if (u.docChanged) {
          this.noteTitleEdit(u);
          o.onChange?.(u.state.doc.toString());
          o.onOutline?.(extractOutline(u.state, { orderedLists: this.outlineLists }));
        }
      }),
      EditorView.domEventHandlers({
        mousedown: (e, view) => {
          // the preview button of a slide block
          const prev = e.button === 0 ? (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-slide-preview]') : null;
          if (prev?.dataset.slidePreview) {
            e.preventDefault();
            o.onPreviewSlide?.(Number(prev.dataset.slidePreview), e);
            return true;
          }
          // a button that runs an automation rule: a plain click runs it (nothing is opened)
          const auto = e.button === 0 ? (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-automation]') : null;
          if (auto?.dataset.automation) {
            e.preventDefault();
            o.onRunAutomation?.(auto.dataset.automation, e);
            return true;
          }
          // a link written as a button goes to its page on a plain click
          if (e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.target as HTMLElement | null)?.closest?.('[data-wikilink-button]')) {
            const at = view.posAtCoords({ x: e.clientX, y: e.clientY });
            const btn = at === null ? null : linkAt(view.state, at);
            if (btn) {
              e.preventDefault();
              o.onOpenLink?.(btn, e);
              return true;
            }
          }
          if (e.button !== 0 || !(e.ctrlKey || e.metaKey)) return false;
          const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
          if (pos === null) return false;
          const link = linkAt(view.state, pos);
          if (!link) return false;
          e.preventDefault();
          o.onOpenLink?.(link, e);
          return true;
        },
        keydown: (e, view) => {
          if (e.key === 'Control' || e.key === 'Meta') ctrlClass(true, view);
          return false;
        },
        keyup: (e, view) => {
          if (e.key === 'Control' || e.key === 'Meta') ctrlClass(false, view);
          return false;
        },
        blur: (_e, view) => {
          ctrlClass(false, view);
          o.onBlur?.();
          return false;
        },
      }),
      // CodeMirror turns the keyboard's capital letters off for code; this is prose, so the keyboard capitalizes after a full stop
      EditorView.contentAttributes.of({ spellcheck: 'true', autocapitalize: 'sentences', 'aria-label': 'Note text' }),
    ];
  }

  /**
   * Android (Chrome's EditContext): the keyboard asks the edit context, not the element, whether to capitalize, so say it there
   * too. And when CodeMirror's own handler for the keyboard's text update throws because the context and the document have
   * drifted apart (the page was replaced while the app was busy), put the context back in step with the document rather than
   * leave the keyboard talking about text that is no longer there.
   */
  private tuneAndroidInput(view: EditorView): void {
    const ctx = (view.contentDOM as HTMLElement & { editContext?: { autocapitalize?: string; addEventListener(t: string, f: () => void): void } | null }).editContext;
    if (!ctx) return;
    try {
      ctx.autocapitalize = 'sentences';
    } catch {
      /* an older WebView: the attribute above is all there is */
    }
    window.addEventListener('error', (e) => {
      if (!(e.error instanceof RangeError) || !/Selection points outside of document/.test(e.error.message)) return;
      const mgr = (view as unknown as { observer?: { editContext?: { reset(state: unknown): void } } }).observer?.editContext;
      try {
        mgr?.reset(view.state);
      } catch {
        /* nothing more to do */
      }
      e.preventDefault();
    });
  }

  /**
   * What a settings file gets instead of the Markdown editor: text with find and replace, undo and indenting, nothing else.
   * `source`: the same for a Markdown page shown as its source, coloured as Markdown, with its own wrapping.
   */
  private buildPlainExtensions(source = false): Extension {
    const o = this.opts;
    return [
      source ? [sourceMode.of(true), markdownSupport(), syntaxHighlighting(sourceHighlight), EditorView.contentAttributes.of({ class: 'cm-plain cm-source' })] : [plainMode.of(true), yamlDocument(), EditorView.contentAttributes.of({ class: 'cm-plain' })],
      history(),
      drawSelection(),
      fixedSelection(),
      pairOnlyBesideSpace(),
      closeBrackets(),
      this.listCompartment.of(listConfig.of(this.listOptions)),
      source ? this.sourceWrapCompartment.of(wrapAttributes(this.wrapSource)) : this.wrapCompartment.of(wrapAttributes(this.wrapCode)),
      EditorView.scrollMargins.of(() => ({ bottom: this.bottomInset })),
      // the phone keyboard's own Undo and Redo arrive as input events, which CodeMirror does not turn into its history
      EditorView.domEventHandlers({
        beforeinput: (e, view) => {
          const t = (e as InputEvent).inputType;
          if (t !== 'historyUndo' && t !== 'historyRedo') return false;
          e.preventDefault();
          (t === 'historyUndo' ? undo : redo)(view);
          return true;
        },
      }),
      search({ top: true, createPanel: createSearchPanel }),
      EditorView.lineWrapping,
      noteTheme,
      plainTheme,
      keymap.of([
        { key: 'Mod-s', preventDefault: true, run: () => (o.onSave?.(), true) },
        {
          key: 'Mod-h',
          preventDefault: true,
          run: (view) => {
            openSearchPanel(view);
            requestAnimationFrame(() => view.dom.querySelector<HTMLInputElement>('.cm-findbar input[name=replace]')?.focus());
            return true;
          },
        },
        ...searchKeymap,
        ...closeBracketsKeymap,
        ...undoRedoKeymap,
        ...historyKeymap,
        indentWithTab,
        ...defaultKeymap,
      ]),
      EditorView.updateListener.of((u) => {
        if (u.selectionSet || u.docChanged) {
          const line = u.state.doc.lineAt(u.state.selection.main.head).number;
          if (line !== this.lastLine) {
            this.lastLine = line;
            o.onLineChange?.();
          }
        }
        if (u.docChanged) {
          this.noteTitleEdit(u);
          o.onChange?.(u.state.doc.toString());
          o.onOutline?.(u.state.facet(sourceMode) ? extractOutline(u.state, { orderedLists: this.outlineLists }) : []);
        }
      }),
      EditorView.domEventHandlers({ blur: () => (o.onBlur?.(), false) }),
      EditorView.contentAttributes.of({ spellcheck: 'false', 'aria-label': 'File text' }),
    ];
  }

  /**
   * A fresh editor state (own undo history) for a document. Keep it to restore the page later. `plain`: show it as plain text.
   * `early`: a Markdown page shown before its workspace is open (see `earlyMode`).
   */
  createState(doc: string, plain = false, readOnly = false, canvas = false, viewFile = false, early = false, source = false): EditorState {
    return EditorState.create({ doc, extensions: this.stateExtensions(doc, plain, readOnly, canvas, viewFile, early, source) });
  }

  /** What a state made by `createState` is configured with. */
  private stateExtensions(doc: string, plain: boolean, readOnly: boolean, canvas: boolean, viewFile: boolean, early: boolean, source: boolean): Extension {
    if (source && !plain) {
      this.sourceExtensions ??= this.buildPlainExtensions(true);
      return readOnly ? [this.sourceExtensions, EditorState.readOnly.of(true)] : this.sourceExtensions;
    }
    if (early && !plain && !canvas && !viewFile) {
      this.earlyExtensions ??= this.buildExtensions(true);
      // read-only here is only the moment the workspace takes over: no typing, but it looks the same (no full render, no link clicks)
      return readOnly ? [this.earlyExtensions, EditorState.readOnly.of(true), EditorView.editable.of(false)] : this.earlyExtensions;
    }
    // a file that is not a canvas (not JSON, say) stays text: drawing on it would overwrite what someone wrote
    const asCanvas = canvas && !!this.opts.canvas && parseCanvas(doc).ok;
    const asViewFile = viewFile && !!this.opts.viewFile;
    const base = plain || canvas || viewFile ? this.plainExtensions : this.extensions; // a canvas file is never Markdown: a canvas, or (if broken) plain text
    const extra: Extension[] = [];
    if (asCanvas) extra.push(canvasTheme, canvasMode({ host: this.opts.canvas as CanvasEditorHost, readOnly, onSave: this.opts.onSave, ...(this.opts.onCanvas ? { onCanvas: this.opts.onCanvas } : {}) }));
    if (asViewFile) extra.push(viewFileTheme, viewFileMode({ host: this.opts.viewFile as ViewFileEditorHost, readOnly, onSave: this.opts.onSave }));
    if (readOnly) extra.push(this.readOnlyExtensions());
    return extra.length > 0 ? [base, ...extra] : base;
  }

  /** Is the document on screen shown as a canvas? */
  isCanvas(): boolean {
    return this.view.state.facet(canvasFlag);
  }

  /**
   * A page that can be read and followed but not changed, shown fully rendered (the built-in documentation). Every change is
   * refused, including the ones a widget makes (a task checkbox), and a plain click follows a link.
   */
  private readOnlyExtensions(): Extension {
    const o = this.opts;
    return [
      EditorState.readOnly.of(true),
      EditorView.editable.of(false),
      // not editable, so not focusable by default: it must be, or Ctrl+F (find in page) and F3 never reach the page
      EditorView.contentAttributes.of({ tabindex: '0' }),
      fullRender.of(true),
      EditorState.transactionFilter.of((tr) => (tr.docChanged ? [] : tr)),
      EditorView.domEventHandlers({
        click: (e, view) => {
          if (e.button !== 0 || !view.state.selection.main.empty) return false;
          const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
          const link = pos === null ? null : linkAt(view.state, pos);
          if (!link) return false;
          e.preventDefault();
          o.onOpenLink?.(link, e);
          return true;
        },
      }),
    ];
  }

  /** Change the hierarchical list styles; takes effect at once in the page on screen. */
  /** Wrap long lines in code blocks and plain-text documents (off: they scroll sideways). */
  /** Turn the correction of accidental double capitals on or off. */
  setFixCapitals(on: boolean): void {
    this.fixCaps = on;
    this.view.dispatch({ effects: this.capsCompartment.reconfigure(on ? fixDoubleCapitals() : []), annotations: Transaction.addToHistory.of(false) });
  }

  setWrapCode(on: boolean): void {
    this.wrapCode = on;
    this.view.dispatch({ effects: this.wrapCompartment.reconfigure(wrapAttributes(on)), annotations: Transaction.addToHistory.of(false) }); // and the code blocks measure again
  }

  setListOptions(options: Partial<ListConfig>): void {
    this.listOptions = options;
    this.view.dispatch({ effects: this.listCompartment.reconfigure(listConfig.of(options)), annotations: Transaction.addToHistory.of(false) });
  }

  /** Draw the hints again (the schema they show changed). */
  refreshHints(): void {
    this.view.dispatch({ effects: refreshHints.of(null) });
  }

  /** Remember whether a change reached the title heading's line (as it was before the change). */
  private noteTitleEdit(u: { startState: EditorState; changes: { iterChangedRanges: (f: (fromA: number, toA: number) => void) => void } }): void {
    if (this.titleTouched || this.isPlain) return;
    const before = u.startState.doc;
    const h = findFirstH1({ *[Symbol.iterator]() { for (let i = 1; i <= Math.min(before.lines, 400); i++) yield before.line(i).text; } });
    if (!h) {
      // no title yet: typing one in is an edit of the title when a heading line is there now
      if (this.firstH1()) this.titleTouched = true;
      return;
    }
    const line = before.line(h.line);
    u.changes.iterChangedRanges((fromA, toA) => {
      if (fromA <= line.to && toA >= line.from) this.titleTouched = true;
    });
  }

  /**
   * Show a document in a fresh state; `plain` shows it as plain text, as a settings file is shown. `early`: a Markdown page
   * whose workspace is not open yet, drawn without the parts the workspace draws (see `earlyMode`).
   */
  load(text: string, opts: { plain?: boolean; readOnly?: boolean; canvas?: boolean; viewFile?: boolean; early?: boolean; source?: boolean; keepHistory?: boolean } = {}): void {
    const ext = this.stateExtensions(text, opts.plain === true, opts.readOnly === true, opts.canvas === true, opts.viewFile === true, opts.early === true, opts.source === true);
    const old = this.view.state;
    // the same text shown another way (the page and its source): what can be undone goes along, so Undo goes on back past the switch
    const keep = opts.keepHistory === true && old.field(historyField, false) !== undefined && old.doc.toString() === text;
    const state = keep
      ? EditorState.fromJSON({ ...old.toJSON({ history: historyField }), selection: { ranges: [{ anchor: 0, head: 0 }], main: 0 } }, { extensions: ext }, { history: historyField })
      : EditorState.create({ doc: text, extensions: ext });
    this.setState(state);
    // footnotes that are out of order are put in order when a page is opened (not before the workspace is open: that would be a change to save)
    const fixes = opts.plain || opts.readOnly || opts.viewFile || opts.early || opts.source ? [] : openingFixes(text);
    if (fixes.length > 0) this.applyChanges(fixes);
    this.titleTouched = false;
  }

  /** Is the document on screen shown as plain text? */
  get isPlain(): boolean {
    return this.view.state.facet(plainMode);
  }

  /** Is the page on screen shown as its Markdown source? */
  get isSource(): boolean {
    return this.view.state.facet(sourceMode);
  }

  /** Wrap long lines of a page shown as its source (off: they scroll sideways). Separate from the wrapping of code. */
  setWrapSource(on: boolean): void {
    this.wrapSource = on;
    if (this.isSource) this.view.dispatch({ effects: this.sourceWrapCompartment.reconfigure(wrapAttributes(on)), annotations: Transaction.addToHistory.of(false) });
  }

  /** Swap in a previously saved state (keeps its undo history and cursor). */
  setState(state: EditorState): void {
    this.titleTouched = false;
    this.view.setState(state);
    this.view.dispatch({ effects: [this.listCompartment.reconfigure(listConfig.of(this.listOptions)), state.facet(sourceMode) ? this.sourceWrapCompartment.reconfigure(wrapAttributes(this.wrapSource)) : this.wrapCompartment.reconfigure(wrapAttributes(this.wrapCode)), this.capsCompartment.reconfigure(this.fixCaps ? fixDoubleCapitals() : [])], annotations: Transaction.addToHistory.of(false) });
    this.opts.onOutline?.(state.facet(plainMode) ? [] : extractOutline(state, { orderedLists: this.outlineLists }));
  }

  get state(): EditorState {
    return this.view.state;
  }

  text(): string {
    return this.view.state.doc.toString();
  }

  /** The first level-1 heading (text, line) as it is now in the editor. */
  firstH1(): { text: string; line: number } | null {
    if (this.isPlain) return null;
    const doc = this.view.state.doc;
    return findFirstH1({ *[Symbol.iterator]() { for (let i = 1; i <= Math.min(doc.lines, 400); i++) yield doc.line(i).text; } });
  }

  /** Line (1-based) the cursor is on. */
  cursorLine(): number {
    return this.view.state.doc.lineAt(this.view.state.selection.main.head).number;
  }

  hasFocus(): boolean {
    return this.view.hasFocus;
  }

  /**
   * Replace the text by editing it in place with these changes (as `textChanges` of core-sync gives them), so the
   * cursor, scroll position and undo history stay where they were. Not undoable as a separate step by default.
   */
  applyChanges(changes: Array<{ from: number; to: number; insert: string }>, opts: { undoable?: boolean } = {}): void {
    if (changes.length === 0) return;
    this.view.dispatch({ changes, ...(opts.undoable ? {} : { annotations: Transaction.addToHistory.of(false) }) });
  }

  /** Move the cursor to a character offset and scroll to it, centred. */
  scrollToCentered(pos: number): void {
    const p = Math.max(0, Math.min(pos, this.view.state.doc.length));
    this.view.dispatch({ selection: { anchor: p }, effects: EditorView.scrollIntoView(p, { y: 'center' }) });
  }

  /** Insert a database view block at the cursor (an empty table by default, or with the given settings). */
  insertViewBlock(template?: string): void {
    insertViewBlock(this.view, template);
    this.view.focus();
  }

  /** Scroll to where the cursor is (after the reader has scrolled away from it). */
  revealCursor(): void {
    this.view.dispatch({ effects: EditorView.scrollIntoView(this.view.state.selection.main.head, { y: 'center' }) });
  }

  focus(): void {
    const cv = canvasViewOf(this.view);
    if (cv) cv.root.focus({ preventScroll: true });
    else this.view.focus();
  }

  /** Tell the editor how much of its bottom edge is covered, so the cursor is scrolled into the part that can be seen. */
  setBottomInset(px: number): void {
    const v = Math.max(0, Math.round(Math.min(px, this.view.dom.clientHeight * 0.6)));
    if (v === this.bottomInset) return;
    this.bottomInset = v;
    if (this.view.hasFocus) this.view.dispatch({ effects: EditorView.scrollIntoView(this.view.state.selection.main.head, { y: 'nearest', yMargin: 8 }) });
  }

  /** Undo / redo from outside the keyboard (a menu button). The page's own history; focus goes back to the text. */
  undo(): boolean {
    const done = undo(this.view);
    this.view.focus();
    return done;
  }

  redo(): boolean {
    const done = redo(this.view);
    this.view.focus();
    return done;
  }

  /** Is there something to undo / redo? */
  canUndo(): boolean {
    return undoDepth(this.view.state) > 0;
  }

  canRedo(): boolean {
    return redoDepth(this.view.state) > 0;
  }

  /** Scroll to the very top of the page (see `jumpTo`: a smooth scroll falls short on a long page). */
  scrollToTop(): void {
    void this.jumpTo('top');
  }

  /**
   * Jump (at once) to the very top or the very bottom of the page; the cursor stays where it is. Resolves once the page has
   * settled there. The editor only guesses the height of the lines it has not drawn yet: as the ones that come into view are
   * measured, it moves the scroll to keep what is shown in place, and a single jump falls short on a long page. So the jump is
   * made again each frame until the place holds for a few frames running. A wheel, a key or a press stops it (the person scrolls).
   */
  jumpTo(where: 'top' | 'bottom'): Promise<void> {
    const el = this.view.scrollDOM;
    return new Promise((resolve) => {
      let steady = 0;
      let frames = 0;
      let lastHeight = -1;
      let stopped = false;
      const stop = (): void => { stopped = true; };
      const events = ['wheel', 'keydown', 'pointerdown', 'touchstart'] as const;
      for (const ev of events) el.addEventListener(ev, stop, { passive: true, once: true });
      const done = (): void => {
        for (const ev of events) el.removeEventListener(ev, stop);
        resolve();
      };
      const step = (): void => {
        if (stopped || !el.isConnected) return done();
        const max = el.scrollHeight - el.clientHeight;
        const target = where === 'top' ? 0 : max;
        const there = Math.abs(el.scrollTop - target) <= 1 && el.scrollHeight === lastHeight;
        lastHeight = el.scrollHeight;
        if (!there) el.scrollTop = target;
        steady = there ? steady + 1 : 0;
        if (steady >= 3 || ++frames > 120) return done();
        requestAnimationFrame(step);
      };
      step();
    });
  }

  /** Be told whenever the page is scrolled (for the return-to-top button); returns a function that stops it. */
  onScrolled(fn: (top: number) => void): () => void {
    const el = this.view.scrollDOM;
    const h = (): void => fn(el.scrollTop);
    el.addEventListener('scroll', h, { passive: true });
    return () => el.removeEventListener('scroll', h);
  }

  /** Open the find panel (as Ctrl+F does inside the editor), selecting what is typed in it. */
  openFind(): void {
    openSearchPanel(this.view);
    requestAnimationFrame(() => this.view.dom.querySelector<HTMLInputElement>('.cm-findbar input[name=search]')?.select());
  }

  /** Put the cursor at the very end of the document (e.g. under the title of a new page) and focus. */
  focusEnd(): void {
    const end = this.view.state.doc.length;
    this.view.dispatch({ selection: { anchor: end }, scrollIntoView: true });
    this.view.focus();
  }

  /** Insert text at `pos` (default: the cursor), leave the cursor after it and focus the editor. */
  insertText(text: string, pos?: number): void {
    const at = Math.max(0, Math.min(pos ?? this.view.state.selection.main.head, this.view.state.doc.length));
    this.view.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length }, scrollIntoView: true, userEvent: 'input.drop' });
    this.view.focus();
  }

  /** Put text in place of `from`…`to` (as they are now), leave the cursor after it and focus the editor. */
  replaceRange(from: number, to: number, text: string): void {
    const len = this.view.state.doc.length;
    const a = Math.max(0, Math.min(from, len));
    const b = Math.max(a, Math.min(to, len));
    this.view.dispatch({ changes: { from: a, to: b, insert: text }, selection: { anchor: a + text.length }, scrollIntoView: true, userEvent: 'input.paste' });
    this.view.focus();
  }

  /** Put the cursor at the end of a link's target (the page name in `[[…]]`, the path in `[text](…)`) so it can be corrected. */
  cursorIntoLink(link: FollowableLink): void {
    const raw = this.view.state.doc.sliceString(link.from, link.to);
    let at = link.to;
    if (link.syntax === 'wiki') {
      const start = raw.startsWith('!') ? 3 : 2;
      const inner = raw.slice(start, raw.length - 2);
      const head = inner.split('|')[0]!.split('#')[0]!;
      at = link.from + start + head.trimEnd().length;
    } else {
      const open = raw.indexOf('](');
      if (open >= 0) {
        const dest = raw.slice(open + 2, raw.length - 1);
        const hash = dest.indexOf('#');
        const path = hash < 0 ? dest : dest.slice(0, hash);
        at = link.from + open + 2 + path.replace(/>$/, '').length;
      }
    }
    this.view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: 'center' }) });
    this.view.focus();
  }

  /** The same for a link found on a line (1-based) by what its target says. False if it is not there any more. */
  cursorIntoLinkOnLine(lineNumber: number, target: string, syntax: 'md' | 'wiki'): boolean {
    const doc = this.view.state.doc;
    if (lineNumber < 1 || lineNumber > doc.lines) return false;
    const line = doc.line(lineNumber);
    for (let p = line.from; p <= line.to; p++) {
      const l = linkAt(this.view.state, p);
      if (l && l.syntax === syntax && [l.target, safeDecode(l.target)].some((t) => t.trim() === target.trim())) {
        this.cursorIntoLink(l);
        return true;
      }
    }
    return false;
  }

  /** Add an empty frontmatter block at the top, with the cursor in it. No effect if there is one. */
  addAttributes(): boolean {
    return addFrontmatter(this.view);
  }

  hasAttributes(): boolean {
    return hasFrontmatter(this.view.state);
  }

  /** Scroll position, to bring a page back where the reader left it. */
  get scrollTop(): number {
    return this.view.scrollDOM.scrollTop;
  }

  set scrollTop(v: number) {
    this.view.scrollDOM.scrollTop = v;
  }

  /**
   * Where the page is scrolled to, as "this line at the top", not as a number of pixels: the heights of tables, views,
   * embeds and images are only estimated until they have been drawn, so pixels do not mean the same thing when the page
   * is shown again. Give it back to `restoreScroll`.
   */
  scrollSnapshot(): StateEffect<unknown> {
    return this.view.scrollSnapshot();
  }

  /** The line (1-based) at the top of the screen. */
  topLine(): number {
    const v = this.view;
    return v.state.doc.lineAt(v.lineBlockAtHeight(v.scrollDOM.scrollTop + 12).from).number;
  }

  /** Scroll so that this line is at the top, leaving the cursor where it is (a line past the end counts as the last). */
  scrollToLine(n: number): void {
    const doc = this.view.state.doc;
    const line = doc.line(Math.max(1, Math.min(n, doc.lines)));
    this.view.dispatch({ effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 12 }) });
  }

  /** Scroll back to a `scrollSnapshot`. The editor keeps the place while the heights of what is above it settle. */
  restoreScroll(snapshot: StateEffect<unknown>): void {
    this.view.dispatch({ effects: snapshot });
  }

  /** List the items of numbered lists in outline() too (off by default). Call outline() again afterwards. */
  setOutlineLists(on: boolean): void {
    this.outlineLists = on;
  }

  /** The CriticMarkup highlights and comments of the page, in order. */
  annotations(): Annotation[] {
    return this.isPlain ? [] : annotationsOf(this.view.state);
  }

  /** Put the cursor at the start of an annotation (its highlighted text, or its comment) and scroll to it. */
  goToAnnotation(a: Annotation): void {
    const pos = a.text !== '' ? a.hlFrom : a.cFrom;
    this.view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
    this.view.focus();
  }

  /** Take the annotation that starts at `from` away (a highlight goes back to plain text; a lone comment is deleted). */
  removeAnnotationAt(from: number): void {
    const a = annotationsOf(this.view.state).find((x) => x.from === from);
    if (a) removeAnnotation(this.view, a);
  }

  outline(): OutlineItem[] {
    if (this.isPlain) return [];
    return extractOutline(this.view.state, { orderedLists: this.outlineLists });
  }

  /** Move the cursor to `pos` and scroll it near the top. */
  scrollToPos(pos: number): void {
    const p = Math.max(0, Math.min(pos, this.view.state.doc.length));
    this.view.dispatch({
      selection: { anchor: p },
      effects: EditorView.scrollIntoView(p, { y: 'start', yMargin: 24 }),
    });
    // The jump is first made with estimated line heights; once the lines near the target are measured the heading may sit
    // elsewhere, and a later click would then make the page spring to the corrected place. Settle it now, before any click.
    const settle = (left: number): void => {
      requestAnimationFrame(() => {
        if (!this.view.dom.isConnected) return;
        this.view.requestMeasure();
        const at = Math.min(p, this.view.state.doc.length);
        this.view.dispatch({ effects: EditorView.scrollIntoView(at, { y: 'start', yMargin: 24 }) });
        if (left > 1) settle(left - 1);
      });
    };
    settle(3);
  }

  /** Scroll to the heading named by a link fragment. Returns false if there is none. */
  scrollToHeading(fragment: string): boolean {
    const h = findHeading(this.outline(), fragment);
    if (!h) return false;
    this.scrollToPos(h.from);
    return true;
  }

  /** Index (into outline()) of the heading the reader is currently in, by scroll position. */
  activeHeadingIndex(): number {
    const items = this.outline();
    if (!items.length) return -1;
    const scroller = this.view.scrollDOM;
    // the heading the cursor is under, when the cursor is in view; otherwise the one at the top of the view
    const head = this.view.state.selection.main.head;
    const block = this.view.lineBlockAt(head);
    const y = block.top + this.view.documentTop - scroller.getBoundingClientRect().top;
    let at = this.view.lineBlockAtHeight(scroller.scrollTop + 12).from;
    if (y >= -block.height && y <= scroller.clientHeight) at = head;
    let idx = -1;
    for (let i = 0; i < items.length; i++) if (isHeading(items[i] as OutlineItem) && (items[i] as OutlineItem).from <= at) idx = i;
    return idx;
  }

  /** Re-style links after their statuses changed. */
  refreshLinks(): void {
    this.view.dispatch({ effects: refreshPreview.of(null) });
  }

  destroy(): void {
    this.opts.parent.removeEventListener('dragover', this.hostDrag);
    this.opts.parent.removeEventListener('dragleave', this.hostLeave);
    document.removeEventListener('dragend', this.clearDropReady, true);
    document.removeEventListener('drop', this.clearDropReady, true);
    this.opts.parent.removeEventListener('drop', this.hostDrop);
    this.view.destroy();
  }
}

/**
 * The pictures of a paste that is only pictures: a screenshot, or an image copied in a program or a browser. When there is text
 * to paste as well (cells from a spreadsheet, which also come as a picture of them; a part of a web page), the text wins.
 */
export function pastedImages(e: ClipboardEvent): File[] {
  const data = e.clipboardData;
  if (!data) return [];
  if ((data.getData('text/plain') ?? '').trim() !== '') return [];
  const html = data.getData('text/html') ?? '';
  // a browser's copied image comes with HTML that is that one <img>; other HTML is text
  if (html && html.replace(/<img\b[^>]*>|<\/?(?:meta|html|body|head|span|div|p|br)\b[^>]*>|<!--[^]*?-->|\s+/gi, '') !== '') return [];
  const files: File[] = [];
  for (const item of [...data.items]) {
    if (item.kind !== 'file' || !/^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(item.type)) continue;
    const f = item.getAsFile();
    if (f) files.push(f);
  }
  return files;
}
