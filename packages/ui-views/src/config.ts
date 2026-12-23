import YAML from 'yaml';
import { mergeViewSchema, readViewSchema, type ViewPropertyDef } from './viewSchema';

export const VIEW_TYPES = ['table', 'list', 'gallery', 'kanban', 'calendar'] as const;
export type ViewType = (typeof VIEW_TYPES)[number];

/**
 * A database view lives in a fenced block:
 *
 *     ```view
 *     type: kanban
 *     query: under:$this status:todo,doing
 *     group: status
 *     ```
 */
export interface ComputedColumn {
  name: string;
  /** an expression as written in `${ }` (without the `${ }`) */
  expr: string;
}

export interface ViewConfig {
  type: ViewType;
  /** `open: true` in one view of a block of several: the tab that shows when the page opens (the app moves it as tabs are chosen) */
  open?: boolean;
  title?: string;
  /** a data file (CSV, TSV, JSON, JSON Lines, YAML) whose records the view shows in place of pages: its path, seen from the page */
  source?: string;
  /** with `source`: where the list of records is in a JSON or YAML file that holds more (`library.books`) */
  records?: string;
  /** with `source`: the column that names a record (without it: Title, Name, or the first column of text) */
  titleColumn?: string;
  /** the same query language as the search bar; `$this` and `$parent` stand for the page holding the block */
  query: string;
  sort?: string;
  /** kanban: the attribute whose values become columns */
  group?: string;
  /** the order of the groups of a table or list: `desc` puts the last value first */
  groupDir?: 'asc' | 'desc';
  /** calendar: the date attribute */
  date?: string;
  /** gallery: an attribute holding an image path (relative to each page) */
  cover?: string;
  /** table and cards: which properties to show (`title`, `path`, `modified`, or any attribute) */
  columns?: string[];
  /** the fields the + New row asks for, in order (without it: the shown properties) */
  newFields?: string[];
  /** true: the title is not shown (no title column; the New row does not ask for one and names each new file with the next free number) */
  hideTitle?: boolean;
  /** columns worked out for each row by an expression (`this` is the row's page): rollups over related pages, lookups, formulas. See docs. */
  computed?: ComputedColumn[];
  /** how a column is shown, by column name (lower case): `currency`, `currency:EUR`, `percent`, `number:2`, `url`, `email`, `rating`, `rating:10`, `progress`, `progress:200` */
  formats?: Record<string, string>;
  /** a summary under a table column (and under each group): `sum`, `avg`, `min`, `max`, `median`, `count`, `filled`, `empty`, `unique`, `percent` (filled), by column name (lower case) */
  footer?: Record<string, string>;
  /** table: true lets long text wrap onto more lines instead of being cut off */
  wrap?: boolean;
  /** table: how many columns, from the left, stay in place while the rest scroll sideways (0 to 3) */
  freeze?: number;
  limit?: number;
  /** rows per page of a table, list or gallery; 0 shows everything (up to `limit`) */
  pageSize?: number;
  /** colour rules: the first whose query matches a page colours its row */
  colors?: ColorRule[];
  /** true: creating a page whose name is taken goes ahead (the file gets `.1`, `.2` …) without asking first. Default false: ask */
  noDuplicateWarning?: boolean;
  /** a relation column that names a page or file which cannot name this page back: `link` links it from this side only, `skip` leaves it out. Unset: ask */
  relationFiles?: 'link' | 'skip';
  /** the kinds of properties this view describes itself (`schema:` of the view, over the one beside `views:`) */
  schema?: ViewPropertyDef[];
}

/** `when` is query text (with `$now`, `$this` ...); `color` a name from COLOR_NAMES or #rrggbb */
export interface ColorRule {
  when: string;
  color: string;
}

export const COLOR_NAMES = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'brown', 'gray'] as const;

/** The colour to draw: a hex value as is, a name as its shade, anything else null. */
export function colorValue(c: string): string | null {
  if (/^#[0-9a-f]{6}$/i.test(c)) return c;
  const m: Record<string, string> = { red: '#e5484d', orange: '#f76b15', yellow: '#e2a70f', green: '#30a46c', blue: '#3e63dd', purple: '#8e4ec6', brown: '#a07553', gray: '#8b8d98' };
  return m[c.toLowerCase()] ?? null;
}

export type ParseResult = { ok: true; config: ViewConfig } | { ok: false; error: string };

const asString = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : v instanceof Date ? v.toISOString().slice(0, 10) : undefined);

/**
 * `query: !Projects status:done` is a shortcode: YAML would read `!Projects` as a tag and lose it, so the value is quoted
 * before parsing (a comment after it stays where it is). A value that is quoted already is left alone.
 */
export function protectShortcodes(text: string): string {
  return text.replace(/^(\s*(?:-[ \t]+)?query:[ \t]*)(!.*?)([ \t]+#.*)?$/gm, (_m, head: string, value: string, comment?: string) => `${head}${JSON.stringify(value.trim())}${comment ?? ''}`);
}

/** The reverse, after YAML has written a block out again: a plain query that starts with ! goes back to being bare. */
function restoreShortcodes(text: string): string {
  return text.replace(/^(\s*(?:-[ \t]+)?query:[ \t]*)"(![^"\\#]*)"/gm, (_m, head: string, value: string) => `${head}${value}`);
}

export function parseViewConfig(source: string): ParseResult {
  const doc = YAML.parseDocument(protectShortcodes(source));
  if (doc.errors.length > 0) return { ok: false, error: yamlErrorText(doc.errors[0]!) };
  return readViewObject(doc.toJS() as unknown);
}

function yamlErrorText(e: YAML.YAMLError): string {
  const line = e.linePos?.[0]?.line;
  return `${e.message.split('\n')[0]}${line ? ` (line ${line})` : ''}`;
}

/** Read one view from its settings, already parsed from YAML. */
function readViewObject(raw: unknown): ParseResult {
  const obj = raw === null || raw === undefined ? {} : raw;
  if (typeof obj !== 'object' || Array.isArray(obj)) return { ok: false, error: 'A view needs settings like "type: table" and "query: ...".' };
  const o = obj as Record<string, unknown>;
  const type = o.type === undefined ? 'table' : String(o.type).toLowerCase();
  if (!(VIEW_TYPES as readonly string[]).includes(type)) return { ok: false, error: `Unknown view type "${String(o.type)}". Use ${VIEW_TYPES.join(', ')}.` };
  const config: ViewConfig = { type: type as ViewType, query: typeof o.query === 'string' ? o.query.trim() : '' };
  const title = asString(o.name) ?? asString(o.title);
  if (title) config.title = title;
  if (Array.isArray(o.sort)) o.sort = o.sort.map(String).join(',');
  if (Array.isArray(o.source) && Array.isArray(o.source[0])) o.source = `[[${String(o.source[0][0])}]]`; // source: [[books.csv]], which YAML reads as a list in a list
  for (const k of ['sort', 'group', 'date', 'cover', 'source', 'records', 'titleColumn'] as const) {
    const v = asString(o[k]);
    if (v) config[k] = v;
  }
  if (o.open === true || (typeof o.open === 'string' && o.open.trim().toLowerCase() === 'true')) config.open = true;
  if (o.hideTitle === true || (typeof o.hideTitle === 'string' && o.hideTitle.trim().toLowerCase() === 'true')) config.hideTitle = true;
  if (o.noDuplicateWarning === true || (typeof o.noDuplicateWarning === 'string' && o.noDuplicateWarning.trim().toLowerCase() === 'true')) config.noDuplicateWarning = true;
  if (typeof o.relationFiles === 'string' && ['link', 'skip'].includes(o.relationFiles.trim().toLowerCase())) config.relationFiles = o.relationFiles.trim().toLowerCase() as 'link' | 'skip';
  if (typeof o.groupDir === 'string' && o.groupDir.trim().toLowerCase() === 'desc') config.groupDir = 'desc';
  if (o.columns !== undefined) {
    const cols = Array.isArray(o.columns) ? o.columns.map(String) : typeof o.columns === 'string' ? o.columns.split(',') : null;
    if (!cols) return { ok: false, error: '"columns" should be a list, like [title, status, due].' };
    const clean = cols.map((c) => c.trim()).filter(Boolean);
    if (clean.length) config.columns = clean;
  }
  if (o.newFields !== undefined) {
    const cols = Array.isArray(o.newFields) ? o.newFields.map(String) : typeof o.newFields === 'string' ? o.newFields.split(',') : null;
    if (!cols) return { ok: false, error: '"newFields" should be a list, like [title, status, due].' };
    const clean = cols.map((c) => c.trim()).filter(Boolean);
    if (clean.length) config.newFields = clean;
  }
  if (o.computed !== undefined) {
    const bare = (s: string): string => { const m = /^\s*\$\{([\s\S]*)\}\s*$/.exec(s); return (m ? m[1]! : s).trim(); };
    const list: ComputedColumn[] = [];
    const src = o.computed;
    const entries: Array<[unknown, unknown]> = Array.isArray(src)
      ? src.map((x) => (x && typeof x === 'object' ? [(x as Record<string, unknown>).name, (x as Record<string, unknown>).expr ?? (x as Record<string, unknown>).formula] : [undefined, undefined]))
      : src && typeof src === 'object' ? Object.entries(src as Record<string, unknown>) : [];
    for (const [n, e] of entries) {
      const name = asString(n);
      const expr = typeof e === 'string' ? bare(e) : '';
      if (!name || !expr) return { ok: false, error: '"computed" needs a name and an expression for each column, like  Total: ${sum("project:$this", "cost")}' };
      list.push({ name, expr });
    }
    if (list.length) config.computed = list;
  }
  for (const k of ['formats', 'footer'] as const) {
    const v = o[k];
    if (v === undefined) continue;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return { ok: false, error: `"${k}" should list a column and its ${k === 'formats' ? 'format' : 'summary'}, like  cost: ${k === 'formats' ? 'currency' : 'sum'}` };
    const m: Record<string, string> = {};
    for (const [col, val] of Object.entries(v as Record<string, unknown>)) if (typeof val === 'string' && val.trim()) m[col.trim().toLowerCase()] = val.trim().toLowerCase();
    if (Object.keys(m).length) config[k] = m;
  }
  if (o.wrap === true || (typeof o.wrap === 'string' && o.wrap.trim().toLowerCase() === 'true')) config.wrap = true;
  if (o.freeze !== undefined) {
    const n = Number(o.freeze === true ? 1 : o.freeze);
    if (Number.isFinite(n) && n >= 1) config.freeze = Math.min(3, Math.floor(n));
  }
  if (o.limit !== undefined) {
    const n = Number(o.limit);
    if (!Number.isFinite(n) || n < 1) return { ok: false, error: '"limit" should be a number, like 100.' };
    config.limit = Math.min(1000, Math.floor(n));
  }
  if (o.pageSize !== undefined) {
    const n = Number(o.pageSize);
    if (!Number.isFinite(n) || n < 0) return { ok: false, error: '"pageSize" should be a number, like 25 (0 shows everything).' };
    config.pageSize = Math.min(1000, Math.floor(n));
  }
  if (o.colors !== undefined) {
    if (!Array.isArray(o.colors)) return { ok: false, error: '"colors" should be a list of rules, each with "when" and "color".' };
    const rules: ColorRule[] = [];
    for (const r of o.colors) {
      const when = r && typeof r === 'object' ? asString((r as Record<string, unknown>).when) : undefined;
      const color = r && typeof r === 'object' ? asString((r as Record<string, unknown>).color) : undefined;
      if (!when || !color || !colorValue(color)) return { ok: false, error: `A colour rule needs "when" (a query) and "color" (${COLOR_NAMES.join(', ')} or #rrggbb).` };
      rules.push({ when, color });
    }
    if (rules.length) config.colors = rules;
  }
  return { ok: true, config };
}

type Patch = Partial<Record<keyof ViewConfig, string | number | boolean | string[] | ColorRule[] | null>>;

function applyPatch(doc: YAML.Document, map: YAML.YAMLMap, patch: Patch): void {
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined || (Array.isArray(v) && v.length === 0) || v === '' || v === false) map.delete(k);
    else if (Array.isArray(v) && v.length > 0 && typeof v[0] === 'object') map.set(k, doc.createNode(v));
    else if (Array.isArray(v)) {
      const seq = doc.createNode(v) as YAML.YAMLSeq;
      seq.flow = true;
      map.set(k, seq);
    } else map.set(k, v);
  }
}

const dump = (doc: YAML.Document): string => restoreShortcodes(doc.toString({ lineWidth: 0, flowCollectionPadding: false }).trimEnd());

/** Change settings in the block's YAML text, keeping comments and the order of the other lines. null removes a setting. */
export function updateConfigSource(source: string, patch: Patch): string {
  const doc = YAML.parseDocument(protectShortcodes(source));
  if (doc.errors.length > 0) return source;
  if (!YAML.isMap(doc.contents)) doc.contents = doc.createNode({}) as never;
  applyPatch(doc, doc.contents as YAML.YAMLMap, patch);
  return dump(doc);
}

/** The settings of a new view of a data file. */
export const dataViewTemplate = (file: string): string => `type: table\nsource: ${/^[\w][\w ./-]*$/.test(file) ? file : JSON.stringify(file)}\n`;

export const NEW_VIEW_TEMPLATE = 'type: table\nquery: under:$this\n';

/** The settings of a new view that shows a saved query. */
export const savedViewTemplate = (name: string): string => `type: table\nquery: ${/^[\w-]+$/.test(name) ? `saved:${name}` : `saved:"${name.replace(/"/g, '')}"`}\n`;

// ---------------------------------------------------------------- several views in one block

/**
 * A block can hold several views as a YAML list under `views:`:
 *
 *     views:
 *       - name: Projects
 *         type: table
 *         query: under:$this type:project
 *       - type: gallery
 *         query: !Projects
 *
 * A block without `views:` is one view whose settings stand at the top.
 */
export interface ViewSet {
  /** every view of the block, in order; a `!Name` query shortcode is already worked out in `query` */
  views: ViewConfig[];
  segmented: boolean;
  /** the view that shows first: the first with `open: true`, else the first */
  openIndex: number;
  /** the problems with shortcodes (a name nobody has), for a note under the toolbar */
  warnings: string[];
}

/** Split off a leading `!Name` (or `!"Two words"`) shortcode from a query. */
export function shortcodeOf(query: string): { name: string; rest: string } | null {
  const m = /^\s*!(?:"([^"]+)"|(\S+))\s*(.*)$/s.exec(query);
  return m ? { name: (m[1] ?? m[2])!, rest: m[3] ?? '' } : null;
}

/** The `views:` list of a block, when it has one. */
function viewsSeq(doc: YAML.Document): YAML.YAMLSeq | null {
  if (!YAML.isMap(doc.contents)) return null;
  const v = doc.contents.get('views', true);
  return YAML.isSeq(v) ? v : null;
}

const OLD_FORMAT_HINT = 'Several views are written as a list now: put them under "views:" and start each with "- " (see the queries help).';

export function parseViewSet(source: string): { ok: true; set: ViewSet } | { ok: false; error: string } {
  const doc = YAML.parseDocument(protectShortcodes(source));
  if (doc.errors.length > 0) {
    const old = /^view[ \t]*:/m.test(source) && doc.errors.some((e) => e.code === 'DUPLICATE_KEY');
    return { ok: false, error: old ? OLD_FORMAT_HINT : yamlErrorText(doc.errors[0]!) };
  }
  const seq = viewsSeq(doc);
  const views: ViewConfig[] = [];
  // `schema:` beside `views:` is for all of them; a view can have one of its own, which wins
  const problems: string[] = [];
  const schemaOf = (node: unknown): ViewPropertyDef[] => {
    const raw = YAML.isMap(node) ? node.get('schema', true) : undefined;
    const r = readViewSchema(YAML.isNode(raw) ? raw.toJS(doc) : raw);
    problems.push(...r.problems);
    return r.defs;
  };
  const shared = schemaOf(doc.contents);
  const push = (config: ViewConfig, own: ViewPropertyDef[]): void => {
    const schema = mergeViewSchema(shared, own);
    views.push(schema.length > 0 ? { ...config, schema } : config);
  };
  if (seq) {
    if (seq.items.length === 0) return { ok: false, error: '"views:" needs at least one item, starting with "- ".' };
    for (const [i, item] of seq.items.entries()) {
      const r = readViewObject(YAML.isNode(item) ? item.toJS(doc) : item);
      if (!r.ok) return { ok: false, error: `View ${i + 1}: ${r.error}` };
      push(r.config, schemaOf(item));
    }
  } else {
    const r = readViewObject(doc.toJS() as unknown);
    if (!r.ok) return r;
    push(r.config, []);
  }
  // `!Name` takes the query of the view of that name, then adds its own filters
  const warnings: string[] = [...problems];
  const byName = new Map<string, number>();
  views.forEach((v, i) => {
    if (v.title && !byName.has(v.title.toLowerCase())) byName.set(v.title.toLowerCase(), i);
  });
  const resolved = new Map<number, string>();
  const work = (i: number, stack: number[]): string => {
    if (resolved.has(i)) return resolved.get(i)!;
    const q = views[i]!.query;
    const sc = shortcodeOf(q);
    let out = q;
    if (sc) {
      const j = byName.get(sc.name.toLowerCase());
      if (j === undefined) {
        warnings.push(`There is no view called \u201c${sc.name}\u201d to take the query from.`);
        out = sc.rest;
      } else if (stack.includes(j) || j === i) {
        warnings.push(`The view \u201c${sc.name}\u201d takes its query from itself.`);
        out = sc.rest;
      } else out = `${work(j, [...stack, i])} ${sc.rest}`.trim();
    }
    resolved.set(i, out);
    return out;
  };
  const full = views.map((v, i) => ({ ...v, query: work(i, []) }));
  return { ok: true, set: { views: full, segmented: seq !== null, openIndex: Math.max(0, views.findIndex((v) => v.open === true)), warnings: [...new Set(warnings)] } };
}

/** The settings map of view `index` (a flat block is view 0), or null. */
function viewMap(doc: YAML.Document, index: number): YAML.YAMLMap | null {
  const seq = viewsSeq(doc);
  if (seq) {
    const item = seq.items[index];
    return YAML.isMap(item) ? item : null;
  }
  return index === 0 && YAML.isMap(doc.contents) ? doc.contents : null;
}

/** What a view's own `query:` says (the `!Name` shortcode not worked out), for editing. */
export function ownQueryOf(source: string, index: number): string {
  const doc = YAML.parseDocument(protectShortcodes(source));
  if (doc.errors.length > 0) return '';
  const q = viewMap(doc, index)?.get('query');
  return typeof q === 'string' ? q.trim() : '';
}

/** Change settings of one view of the block (index 0 of a block with a single flat view is that view). */
export function updateViewSource(source: string, index: number, patch: Patch): string {
  const doc = YAML.parseDocument(protectShortcodes(source));
  if (doc.errors.length > 0) return source;
  let map = viewMap(doc, index);
  if (!map) {
    if (index !== 0 || doc.contents) return source;
    map = doc.createNode({}) as YAML.YAMLMap;
    doc.contents = map as never;
  }
  const p = viewsSeq(doc) && 'title' in patch ? (Object.fromEntries(Object.entries(patch).map(([k, v]) => [k === 'title' ? 'name' : k, v])) as Patch) : patch;
  applyPatch(doc, map, p);
  return dump(doc);
}

/**
 * Remember which view of a block of several is open: `open: true` goes on that view and comes off the others, so the block opens
 * on it next time. A block of one view, and a block that already says so, come back unchanged.
 */
export function setOpenView(source: string, index: number): string {
  const doc = YAML.parseDocument(protectShortcodes(source));
  if (doc.errors.length > 0) return source;
  const seq = viewsSeq(doc);
  if (!seq || seq.items.length < 2 || index < 0 || index >= seq.items.length) return source;
  const isOpen = (m: YAML.YAMLMap): boolean => {
    const v = m.get('open');
    return v === true || (typeof v === 'string' && v.trim().toLowerCase() === 'true');
  };
  const maps = seq.items.map((it) => (YAML.isMap(it) ? it : null));
  // already right: this one is the first open view and no later one claims to be open too
  const firstOpen = maps.findIndex((m) => m && isOpen(m));
  if ((firstOpen === index || (firstOpen === -1 && index === 0)) && maps.filter((m, i) => m && isOpen(m) && i !== index).length === 0) return source;
  maps.forEach((m, i) => {
    if (!m) return;
    if (i === index) m.set('open', true);
    else m.delete('open');
  });
  // the first view is the default: it needs no mark
  if (index === 0) maps[0]?.delete('open');
  return dump(doc);
}

/** Rename one key of a map, keeping its place (and comment) among the others. */
function renameKey(map: YAML.YAMLMap, from: string, to: string): void {
  if (map.has(to)) return;
  for (const pair of map.items) if (YAML.isScalar(pair.key) && pair.key.value === from) pair.key.value = to;
}

/** Add a view at the end of the block (the block becomes a block of several views when it was one flat view). */
export function addViewToSource(source: string, view: { name?: string; type: ViewType; query: string; source?: string; records?: string; titleColumn?: string }): string {
  const doc = YAML.parseDocument(protectShortcodes(source));
  if (doc.errors.length > 0) return source;
  let seq = viewsSeq(doc);
  if (!seq) {
    const flat = YAML.isMap(doc.contents) ? doc.contents : (doc.createNode({}) as YAML.YAMLMap);
    renameKey(flat, 'title', 'name');
    seq = new YAML.YAMLSeq();
    seq.items.push(flat);
    const root = new YAML.YAMLMap();
    root.set('views', seq);
    doc.contents = root as never;
  }
  const item = doc.createNode({
    ...(view.name ? { name: view.name } : {}), type: view.type,
    ...(view.source ? { source: view.source } : {}), ...(view.records ? { records: view.records } : {}), ...(view.titleColumn ? { titleColumn: view.titleColumn } : {}),
    ...(view.query || !view.source ? { query: view.query } : {}),
  }) as YAML.YAMLMap;
  seq.items.push(item);
  return dump(doc);
}

/** Copy view number `index` (all its settings) to the end of the block, named "<name> copy". The block becomes a block of several views when it was one flat view. */
export function duplicateViewInSource(source: string, index: number): string {
  const doc = YAML.parseDocument(protectShortcodes(source));
  if (doc.errors.length > 0) return source;
  let seq = viewsSeq(doc);
  if (!seq) {
    const flat = YAML.isMap(doc.contents) ? doc.contents : (doc.createNode({}) as YAML.YAMLMap);
    renameKey(flat, 'title', 'name');
    seq = new YAML.YAMLSeq();
    seq.items.push(flat);
    const root = new YAML.YAMLMap();
    root.set('views', seq);
    doc.contents = root as never;
  }
  const from = seq.items[index];
  if (!YAML.isMap(from)) return source;
  const copy = from.clone() as YAML.YAMLMap;
  copy.delete('open'); // the copy is not the one the block opens on
  const name = from.get('name');
  copy.set('name', typeof name === 'string' && name ? `${name} copy` : 'Copy');
  seq.items.splice(index + 1, 0, copy);
  return dump(doc);
}

/** Take a view out of a block of several (the last one stays; a block of one view turns flat again). */
export function removeViewFromSource(source: string, index: number): string {
  const doc = YAML.parseDocument(protectShortcodes(source));
  const seq = doc.errors.length > 0 ? null : viewsSeq(doc);
  if (!seq || seq.items.length < 2) return source;
  seq.items.splice(index, 1);
  if (seq.items.length === 1 && YAML.isMap(seq.items[0])) {
    renameKey(seq.items[0], 'name', 'title');
    doc.contents = seq.items[0] as never;
  }
  return dump(doc);
}

/** The extension of a view file: a page that is a database view and nothing else. */
export const VIEW_FILE_EXT = '.view';

/** What a new view file holds: a table of the pages under the view file itself (its children). The settings sit under `views:` so that they are not page attributes. */
export const NEW_VIEW_FILE = '---\nviews:\n  - type: table\n    query: under:$this\n---\n';

/**
 * A view file is a page whose front matter holds the view's settings (the same keys as inside a ```view block, or a `view:`
 * list of several), with any other front matter keys serving as the page's own attributes; text after the front matter is a
 * description. A file with no front matter is read whole as settings. Returns the settings text and where it sits in the file.
 */
export function viewFileConfig(text: string): { config: string; from: number; to: number } {
  const m = /^(---[ \t]*\r?\n)([\s\S]*?)(\r?\n)?^---[ \t]*(?:\r?\n|$)/m.exec(text);
  if (m && m.index === 0) {
    const from = m[1]!.length;
    return { config: m[2]!, from, to: from + m[2]!.length };
  }
  return { config: text, from: 0, to: text.length };
}

/**
 * A view file written without front matter (plain YAML: the settings of one view, or a `views:` list) made into the
 * front matter form, where the file can also have properties of its own and give properties to its sub-pages: the settings
 * go under `views:` between `---` lines. An empty file becomes a new view. Returns null when the file is in that form
 * already, or cannot be read as settings (it is then left alone, to be fixed by hand).
 */
export function viewFileWithFrontmatter(text: string): string | null {
  if (text.trim() === '') return NEW_VIEW_FILE;
  if (viewFileConfig(text).from > 0) return null;
  const doc = YAML.parseDocument(protectShortcodes(text));
  if (doc.errors.length > 0 || !YAML.isMap(doc.contents)) return null;
  const body = text.replace(/\s+$/, '');
  if (doc.contents.has('views')) return `---\n${body}\n---\n`;
  // one view's settings become the first item of the list, each line moved in under its "- "
  const lines = body.split(/\r?\n/);
  const item = lines.map((l, i) => (i === 0 ? `  - ${l}` : l.trim() === '' ? '' : `    ${l}`)).join('\n');
  return `---\nviews:\n${item}\n---\n`;
}

/** The file text with its settings replaced (everything outside them, the description included, stays as it is). */
export function withViewFileConfig(text: string, next: string): string {
  const at = viewFileConfig(text);
  return `${text.slice(0, at.from)}${next.replace(/\n+$/, '')}${at.from === 0 && at.to === text.length ? '\n' : ''}${text.slice(at.to)}`;
}

// ---------------------------------------------------------------- column options (the column menu of a table)

/**
 * Set or remove the format (`formats:`) or the summary (`footer:`) of one column of a view in the block's text. Column
 * names are written in lower case, as the settings are read. `null` removes it, and the setting goes when it is empty.
 */
export function setColumnOption(source: string, index: number, kind: 'formats' | 'footer', column: string, value: string | null): string {
  const doc = YAML.parseDocument(protectShortcodes(source));
  if (doc.errors.length > 0) return source;
  const map = viewMap(doc, index);
  if (!map) return source;
  const key = column.trim().toLowerCase();
  let sub: unknown = map.get(kind, true);
  if (!YAML.isMap(sub)) {
    if (value === null) return source;
    sub = doc.createNode({}) as YAML.YAMLMap;
    map.set(kind, sub);
  }
  const m = sub as YAML.YAMLMap;
  // an entry may be written in another case than the lower-case key: find it either way
  const at = m.items.find((p) => String((p.key as { value?: unknown })?.value ?? p.key).trim().toLowerCase() === key);
  if (value === null) {
    if (at) m.items.splice(m.items.indexOf(at), 1);
    if (m.items.length === 0) map.delete(kind);
  } else if (at) at.value = doc.createNode(value) as never;
  else m.set(key, value);
  return dump(doc);
}

/**
 * Add a formula column to a view, or change or remove one (`expr` null): `computed:` is written as `Name: ${expression}`. The
 * expression is given without the `${ }`.
 */
export function setComputedColumn(source: string, index: number, name: string, expr: string | null): string {
  const doc = YAML.parseDocument(protectShortcodes(source));
  if (doc.errors.length > 0) return source;
  const map = viewMap(doc, index);
  if (!map) return source;
  const parsed = parseViewConfig(dumpOne(doc, map));
  const list: ComputedColumn[] = parsed.ok ? [...(parsed.config.computed ?? [])] : [];
  const at = list.findIndex((c) => c.name.toLowerCase() === name.trim().toLowerCase());
  if (expr === null) {
    if (at >= 0) list.splice(at, 1);
  } else if (at >= 0) list[at] = { name: list[at]!.name, expr: expr.trim() };
  else list.push({ name: name.trim(), expr: expr.trim() });
  if (list.length === 0) map.delete('computed');
  else map.set('computed', doc.createNode(Object.fromEntries(list.map((c) => [c.name, `\${${c.expr}}`]))));
  return dump(doc);
}

/** The settings of one view of a document as text (to read them with `parseViewConfig`). */
function dumpOne(doc: YAML.Document, map: YAML.YAMLMap): string {
  const copy = new YAML.Document(map.toJSON());
  void doc;
  return copy.toString({ lineWidth: 0 });
}

/** What kinds of property the “+” of a table offers. */
export const PROPERTY_TYPES = [
  { id: 'text', label: 'Text', hint: 'Any words' },
  { id: 'number', label: 'Number', hint: 'Can be added up and sorted as numbers' },
  { id: 'date', label: 'Date', hint: 'Picked from a calendar; shows in calendars' },
  { id: 'select', label: 'Select', hint: 'One choice from a list you write' },
  { id: 'checkbox', label: 'Checkbox', hint: 'Yes or no' },
  { id: 'links', label: 'Links to pages', hint: 'A list of pages, written as [[Page]]' },
  { id: 'formula', label: 'Formula', hint: 'Worked out from other properties or related pages' },
] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number]['id'];

/** The schema entry for a property type (`choices` for a select). Formulas are not properties of a page, so they have none. */
export function schemaDefFor(type: PropertyType, choices: string[] = []): Record<string, unknown> | null {
  switch (type) {
    case 'text': return { type: 'string' };
    case 'number': return { type: 'number' };
    case 'date': return { type: 'date' };
    case 'checkbox': return { type: 'bool' };
    case 'links': return { type: 'list' };
    case 'select': return { type: 'enum', values: choices };
    default: return null;
  }
}

/**
 * Add choices to a select or multi-select declared in the text of a workspace's `schema:` section (those it has already
 * stay as they are). Returns the new text, or null when nothing changes (no new choices, or the property is not declared
 * with a list of choices, or the text cannot be read).
 */
export function addSchemaChoices(text: string, name: string, choices: string[]): string | null {
  const doc = YAML.parseDocument(text);
  if (doc.errors.length > 0) return null;
  const inner = YAML.isMap(doc.contents) ? doc.contents.get('schema', true) : null;
  const root = YAML.isMap(inner) ? inner : doc.contents;
  if (!YAML.isMap(root)) return null;
  const entry = root.items.find((it) => String(YAML.isScalar(it.key) ? it.key.value : it.key).toLowerCase() === name.toLowerCase());
  if (!entry || !YAML.isMap(entry.value)) return null;
  const values = entry.value.get('values', true);
  if (!YAML.isSeq(values)) return null;
  const have = new Set(values.items.map((v) => String(YAML.isScalar(v) ? v.value : v).toLowerCase()));
  let added = 0;
  for (const c of choices) {
    if (have.has(c.toLowerCase())) continue;
    values.add(doc.createNode(c));
    have.add(c.toLowerCase());
    added++;
  }
  return added === 0 ? null : doc.toString();
}

/**
 * Declare a property in the text of a workspace's `schema:` section (`name: { type: date }`). Returns the new text, or null
 * when the text cannot be read or the name is already declared.
 */
export function addSchemaEntry(text: string, name: string, def: Record<string, unknown>): string | null {
  const doc = YAML.parseDocument(text);
  if (doc.errors.length > 0) return null;
  if (doc.contents === null || (YAML.isScalar(doc.contents) && doc.contents.value === null)) doc.contents = new YAML.YAMLMap() as never;
  if (!YAML.isMap(doc.contents)) return null;
  const map = doc.contents as YAML.YAMLMap;
  if (map.items.some((p) => String((p.key as { value?: unknown })?.value ?? p.key).toLowerCase() === name.toLowerCase())) return null;
  const node = doc.createNode(def) as YAML.YAMLMap;
  node.flow = true;
  map.set(name, node);
  return doc.toString({ lineWidth: 0, flowCollectionPadding: true }).trimEnd();
}

/**
 * Declare a property in the `schema:` of a view block or view file, beside its `views:` (made when there is none), so that every
 * view there knows it. Null when the text cannot be read or the name is described there already.
 */
export function addViewSchemaEntry(source: string, name: string, def: Record<string, unknown>): string | null {
  const doc = YAML.parseDocument(protectShortcodes(source));
  if (doc.errors.length > 0 || !YAML.isMap(doc.contents)) return null;
  const top = doc.contents as YAML.YAMLMap;
  const have = top.get('schema', true) as unknown;
  if (have !== undefined && !YAML.isMap(have) && !(YAML.isScalar(have) && have.value === null)) return null;
  const schema = YAML.isMap(have) ? (have as YAML.YAMLMap) : new YAML.YAMLMap();
  if (!YAML.isMap(have)) top.set('schema', schema);
  if (schema.items.some((p) => String((p.key as { value?: unknown })?.value ?? p.key).toLowerCase() === name.toLowerCase())) return null;
  const node = doc.createNode(def) as YAML.YAMLMap;
  node.flow = true;
  schema.set(name, node);
  return dump(doc);
}

/** View `index` showing the records of a data file (`source`), or its sub-pages again (null). What was about the other kind of rows goes. */
export function setViewRows(source: string, index: number, file: string | null): string {
  const gone = { query: null, columns: null, newFields: null, records: null, titleColumn: null, sort: null, colors: null, relationFiles: null };
  return updateViewSource(source, index, file === null ? { ...gone, source: null, query: 'under:$this' } : { ...gone, source: file });
}
