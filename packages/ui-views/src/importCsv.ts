import YAML from 'yaml';

/**
 * Importing a CSV file into a view: what each column holds is guessed from its values (exports from Notion in mind), each
 * column is matched to a property the workspace has already where one fits, and the values are turned into what a page's
 * front matter holds. The import dialog shows the guesses for the person to change; this module has no UI.
 */

export type ImportKind = 'text' | 'number' | 'date' | 'checkbox' | 'select' | 'multiselect' | 'links';

export const IMPORT_KINDS: Array<{ id: ImportKind; label: string }> = [
  { id: 'text', label: 'Text' },
  { id: 'number', label: 'Number' },
  { id: 'date', label: 'Date' },
  { id: 'checkbox', label: 'Checkbox' },
  { id: 'select', label: 'Select' },
  { id: 'multiselect', label: 'Multi-select' },
  { id: 'links', label: 'Links to pages' },
];

/** Where a column goes: the page title, a property (new, or one the workspace has), or nowhere. */
export type ImportTarget =
  | { to: 'title' }
  | { to: 'skip' }
  | { to: 'new'; name: string }
  /** `sure`: the names are the same but for case, spaces and the like; else a guess from a close spelling or the values */
  | { to: 'existing'; name: string; sure: boolean; why?: string };

export interface ColumnPlan {
  column: string;
  target: ImportTarget;
  kind: ImportKind;
  /** the choices of a select or multi-select */
  choices: string[];
  /** a few values, as they are in the file */
  samples: string[];
  /** filled cells, and how many of them do not fit the kind (they are kept as text) */
  filled: number;
  misfits: number;
  /** for a date column with ranges (`a → b`): how many; the end dates can go to a property of their own */
  ranges: number;
  endTo: string | null;
}

/** A property the workspace has (from the index): its name, what the schema says, and its choices. */
export interface KnownProperty {
  key: string;
  type: string;
  /** declared in the workspace's schema: then its kind is the schema's, and an import keeps to it */
  declared?: boolean;
  schemaType?: string;
  list?: boolean;
  values?: string[];
}

export type PlainValue = string | number | boolean | string[];

// ---------------------------------------------------------------- reading values

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const monthOf = (s: string): number => {
  const t = s.toLowerCase().replace(/\.$/, '');
  return MONTHS.findIndex((m) => m === t || (t.length >= 3 && m.startsWith(t)));
};
const pad = (n: number): string => String(n).padStart(2, '0');

/** `3:30 PM`, `15:30`, `15:30:00`: as `HH:MM`, or null. */
function timeOf(s: string | undefined): string | null {
  if (!s) return null;
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]\.?m\.?)?$/i.exec(s.trim());
  if (!m) return null;
  let h = Number(m[1]);
  const pm = m[3]?.toLowerCase().startsWith('p');
  if (m[3]) h = (h % 12) + (pm ? 12 : 0);
  return h < 24 ? `${pad(h)}:${m[2]}` : null;
}

/**
 * A date as `YYYY-MM-DD` (with ` HH:MM` when it has a time), or null: ISO dates, Notion's `December 14, 2026` (with a
 * time, `December 14, 2026 3:30 PM`), `Dec 14 2026`, `14 December 2026`, `12/14/2026` and `2026/12/14`.
 */
export function parseDate(raw: string): string | null {
  const s = raw.trim().replace(/\s*\((?:GMT|UTC|EST|EDT|CST|PST)[^)]*\)\s*$/i, '');
  let y = 0;
  let mo = -1;
  let d = 0;
  let rest: string | undefined;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(s);
  if (m) [y, mo, d, rest] = [Number(m[1]), Number(m[2]) - 1, Number(m[3]), m[4]?.replace(/\.\d+$/, '')];
  else if ((m = /^([A-Za-z]{3,}\.?)\s+(\d{1,2}),?\s+(\d{4})(?:,?\s+(?:at\s+)?(.+))?$/.exec(s))) [mo, d, y, rest] = [monthOf(m[1]!), Number(m[2]), Number(m[3]), m[4]];
  else if ((m = /^(\d{1,2})\s+([A-Za-z]{3,}\.?),?\s+(\d{4})(?:,?\s+(.+))?$/.exec(s))) [d, mo, y, rest] = [Number(m[1]), monthOf(m[2]!), Number(m[3]), m[4]];
  else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s+(.+))?$/.exec(s))) [mo, d, y, rest] = [Number(m[1]) - 1, Number(m[2]), Number(m[3]), m[4]];
  else if ((m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})(?:,?\s+(.+))?$/.exec(s))) [y, mo, d, rest] = [Number(m[1]), Number(m[2]) - 1, Number(m[3]), m[4]];
  else return null;
  if (mo < 0 || mo > 11 || d < 1 || d > 31 || y < 1000) return null;
  const check = new Date(Date.UTC(y, mo, d));
  if (check.getUTCMonth() !== mo) return null;
  const date = `${y}-${pad(mo + 1)}-${pad(d)}`;
  if (rest === undefined || rest.trim() === '') return date;
  const t = timeOf(rest);
  if (!t) return null;
  // midnight is how exports write a date that has no time
  return t === '00:00' ? date : `${date} ${t}`;
}

/** Notion writes a date range as `start → end`. */
export function splitRange(raw: string): [string, string] | null {
  const m = /^(.+?)\s*(?:→|->|–)\s*(.+)$/.exec(raw.trim());
  return m ? [m[1]!, m[2]!] : null;
}

/** A number written as people write them (`$1,200.50`, `12%`, `(3)`, `−4`), or null. */
export function parseNumber(raw: string): number | null {
  let s = raw.trim().replace(/[−‒–]/g, '-');
  if (s === '') return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/^[$€£¥₹]\s?|\s?(?:[$€£¥₹]|%|USD|EUR|GBP)$/gi, '').replace(/^([+-])[$€£¥₹]/, '$1');
  if (!/^[+-]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$|^[+-]?\.\d+$/.test(s)) return null;
  const n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

const YES = new Set(['yes', 'true', 'y', '✓', '✔', '☑', 'x', 'checked', '1']);
const NO = new Set(['no', 'false', 'n', '☐', 'unchecked', '0']);
/** Yes or no (Notion writes `Yes` and `No`), or null. */
export function parseCheckbox(raw: string): boolean | null {
  const t = raw.trim().toLowerCase();
  return YES.has(t) ? true : NO.has(t) ? false : null;
}

/** Notion's relations: `Page name (https://www.notion.so/…)`, several separated by commas. */
const NOTION_LINK = /([^,()]+?)\s*\((https?:\/\/(?:www\.)?notion\.so\/[^)]*|[^()]*?\.md)\)/g;
/** The pages a cell names (Notion relations, `[[links]]`), or null when it names none. */
export function parseLinks(raw: string): string[] | null {
  const out: string[] = [];
  for (const m of raw.matchAll(NOTION_LINK)) out.push(decodeURIComponent(m[1]!.trim()));
  for (const m of raw.matchAll(/\[\[([^\]|#]+)(?:[^\]]*)\]\]/g)) out.push(m[1]!.trim());
  return out.length > 0 ? [...new Set(out)] : null;
}

/** The items of a multi-select cell (Notion separates them with commas). */
export const splitItems = (raw: string): string[] => raw.split(',').map((x) => x.trim()).filter(Boolean);

// ---------------------------------------------------------------- guessing

/** Notion's columns of who and when that few people want as properties. */
const BOOKKEEPING = /^(created|last edited)( time| by)?$/i;

/** What a column holds, guessed from its values. */
export function guessKind(values: string[]): { kind: ImportKind; choices: string[] } {
  const filled = values.map((v) => v.trim()).filter(Boolean);
  if (filled.length === 0) return { kind: 'text', choices: [] };
  const all = (f: (v: string) => boolean): boolean => filled.every(f);
  if (all((v) => parseLinks(v) !== null)) return { kind: 'links', choices: [] };
  if (all((v) => parseCheckbox(v) !== null) && filled.some((v) => !/^[01]$/.test(v))) return { kind: 'checkbox', choices: [] };
  if (all((v) => parseNumber(v) !== null)) return { kind: 'number', choices: [] };
  if (all((v) => parseDate(splitRange(v)?.[0] ?? v) !== null)) return { kind: 'date', choices: [] };
  // choices: short values that come back again and again
  const short = all((v) => v.length <= 40 && !/\n/.test(v) && !/^https?:\/\//i.test(v) && !/@\w+\.\w/.test(v));
  if (!short || filled.length < 3) return { kind: 'text', choices: [] };
  const items = filled.flatMap(splitItems);
  const distinctItems = [...new Set(items)];
  const hasLists = filled.some((v) => v.includes(','));
  if (hasLists && distinctItems.length <= 40 && distinctItems.length <= items.length * 0.6 && distinctItems.every((i) => i.length <= 30)) {
    return { kind: 'multiselect', choices: distinctItems.sort((a, b) => a.localeCompare(b)) };
  }
  const distinct = [...new Set(filled)];
  if (!hasLists && distinct.length <= 25 && distinct.length <= filled.length * 0.6) return { kind: 'select', choices: distinct.sort((a, b) => a.localeCompare(b)) };
  return { kind: 'text', choices: [] };
}

/** A column name made into a property name: lower case, words joined with `_` (`Due Date` → `due_date`). */
export function propertyName(column: string): string {
  const n = column.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '');
  return n || 'property';
}

/** The kind a property the workspace has already takes. */
export function kindOfProperty(p: KnownProperty): ImportKind {
  const t = (p.schemaType ?? p.type).toLowerCase();
  if (t === 'number') return 'number';
  if (t === 'date' || t === 'datetime') return 'date';
  if (t === 'bool' || t === 'boolean') return 'checkbox';
  if (t === 'enum' || t === 'select') return 'select';
  if (t === 'multiselect' || t === 'multi') return 'multiselect';
  if (t === 'list') return p.values?.length ? 'multiselect' : p.list ? 'links' : 'multiselect';
  if (p.list) return p.values?.length ? 'multiselect' : 'links';
  return 'text';
}

const squash = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const singular = (s: string): string => (s.length > 3 && s.endsWith('s') && !s.endsWith('ss') ? s.slice(0, -1) : s);
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length]![b.length]!;
}

/**
 * The property of the workspace a column most likely goes to: the same name but for case, spaces, `_`, `-` and a plural
 * (sure); a close spelling; or a select or multi-select whose choices hold most of the column's values (both guesses).
 */
export function matchProperty(column: string, values: string[], known: KnownProperty[], taken: Set<string> = new Set()): ImportTarget | null {
  const free = known.filter((k) => !taken.has(k.key));
  const c = singular(squash(column));
  if (!c) return null;
  const same = free.find((k) => singular(squash(k.key)) === c);
  if (same) return { to: 'existing', name: same.key, sure: true };
  const close = free
    .map((k) => ({ k, d: distance(singular(squash(k.key)), c) }))
    .filter((x) => x.d <= (c.length >= 8 ? 2 : 1) && c.length >= 4)
    .sort((a, b) => a.d - b.d)[0];
  if (close) return { to: 'existing', name: close.k.key, sure: false, why: 'a similar name' };
  const filled = values.map((v) => v.trim()).filter(Boolean);
  if (filled.length >= 3) {
    for (const k of free) {
      if (!k.values?.length) continue;
      const choices = new Set(k.values.map((v) => v.toLowerCase()));
      const items = filled.flatMap((v) => (kindOfProperty(k) === 'multiselect' ? splitItems(v) : [v]));
      const hits = items.filter((v) => choices.has(v.toLowerCase())).length;
      if (items.length > 0 && hits / items.length >= 0.8) return { to: 'existing', name: k.key, sure: false, why: 'its values are this property’s choices' };
    }
  }
  return null;
}

/** The title column: Notion's first column (`Name`), or one called title or name, or the first. */
function titleColumn(columns: string[]): number {
  const i = columns.findIndex((c) => /^(title|name|page|page name)$/i.test(c.trim()));
  return i >= 0 ? i : 0;
}

/** A plan for every column of a file: where it goes and as what kind, with what the dialog shows. */
export function planImport(columns: string[], records: Array<Record<string, string>>, known: KnownProperty[], opts: { hideTitle?: boolean } = {}): ColumnPlan[] {
  const titleAt = opts.hideTitle ? -1 : titleColumn(columns);
  const taken = new Set<string>();
  const names = new Set<string>();
  return columns.map((column, i) => {
    const values = records.map((r) => r[column] ?? '');
    const filled = values.filter((v) => v.trim() !== '');
    const samples = [...new Set(filled)].slice(0, 3);
    const ranges = filled.filter((v) => splitRange(v) && parseDate(splitRange(v)![0]) !== null).length;
    const base = { column, samples, filled: filled.length, misfits: 0, ranges, endTo: null };
    if (i === titleAt) return { ...base, target: { to: 'title' }, kind: 'text', choices: [] };
    const match = matchProperty(column, values, known, taken);
    if (match && match.to === 'existing') {
      taken.add(match.name);
      const k = known.find((x) => x.key === match.name)!;
      // a declared property keeps its kind; one that pages merely have is read from the file's values like a new one
      const g = k.declared ? null : guessKind(values);
      // (a few rows say little: a property the pages hold as a list stays one)
      const kind = g ? (g.kind === 'text' && k.list ? 'multiselect' : g.kind) : kindOfProperty(k);
      const known0 = g ? [...new Set([...(k.values ?? []), ...g.choices])] : [...(k.values ?? [])];
      const choices = (kind === 'select' || kind === 'multiselect') && g ? choicesAfter({ ...base, target: match, kind, choices: known0 }, values) : known0;
      return withMisfits({ ...base, target: match, kind, choices }, values);
    }
    const g = guessKind(values);
    let name = propertyName(column);
    while (names.has(name) || known.some((k) => k.key === name)) name = `${name}_2`;
    names.add(name);
    const target: ImportTarget = BOOKKEEPING.test(column.trim()) || filled.length === 0 ? { to: 'skip' } : { to: 'new', name };
    return withMisfits({ ...base, target, kind: g.kind, choices: g.choices }, values);
  });
}

/** Count the values that do not fit the column's kind (they are kept as text). */
export function withMisfits(plan: ColumnPlan, values: string[]): ColumnPlan {
  const misfits = values.filter((v) => v.trim() !== '' && !convertValue(plan, v).fits).length;
  return { ...plan, misfits };
}

/**
 * One cell as a property value of its column's kind. A value that does not fit stays as its text (`fits: false`); a
 * select's value that is not among the choices fits only when `addChoices` (it is added to them).
 */
export function convertValue(plan: Pick<ColumnPlan, 'kind' | 'choices'>, raw: string, addChoices = true): { value: PlainValue | null; end: string | null; fits: boolean } {
  const t = raw.trim();
  if (t === '') return { value: null, end: null, fits: true };
  switch (plan.kind) {
    case 'number': {
      const n = parseNumber(t);
      return n === null ? { value: t, end: null, fits: false } : { value: n, end: null, fits: true };
    }
    case 'date': {
      const r = splitRange(t);
      const d = parseDate(r ? r[0] : t);
      if (d === null) return { value: t, end: null, fits: false };
      return { value: d, end: r ? parseDate(r[1]) : null, fits: true };
    }
    case 'checkbox': {
      const b = parseCheckbox(t);
      return b === null ? { value: t, end: null, fits: false } : { value: b, end: null, fits: true };
    }
    case 'select': {
      const hit = plan.choices.find((c) => c.toLowerCase() === t.toLowerCase());
      return { value: hit ?? t, end: null, fits: !!hit || addChoices };
    }
    case 'multiselect': {
      const items = splitItems(t).map((i) => plan.choices.find((c) => c.toLowerCase() === i.toLowerCase()) ?? i);
      return { value: items, end: null, fits: addChoices || items.every((i) => plan.choices.includes(i)) };
    }
    case 'links': {
      const pages = parseLinks(t) ?? splitItems(t);
      return { value: pages.map((p) => `[[${p}]]`), end: null, fits: parseLinks(t) !== null };
    }
    default:
      // a Notion link in a text column is kept as the page's name
      return { value: t, end: null, fits: true };
  }
}

/** The schema entry for a new property of a kind (`choices` for a select or multi-select). */
export function schemaDefForImport(kind: ImportKind, choices: string[]): Record<string, unknown> {
  switch (kind) {
    case 'number': return { type: 'number' };
    case 'date': return { type: 'date' };
    case 'checkbox': return { type: 'bool' };
    case 'select': return { type: 'enum', values: choices };
    case 'multiselect': return { type: 'multiselect', values: choices };
    case 'links': return { type: 'list' };
    default: return { type: 'string' };
  }
}

/** The choices of a select or multi-select column once its values are in: its own and any new ones met. */
export function choicesAfter(plan: ColumnPlan, values: string[]): string[] {
  if (plan.kind !== 'select' && plan.kind !== 'multiselect') return plan.choices;
  const out = [...plan.choices];
  const has = new Set(out.map((c) => c.toLowerCase()));
  for (const v of values) for (const i of plan.kind === 'select' ? [v.trim()] : splitItems(v)) if (i && !has.has(i.toLowerCase())) { has.add(i.toLowerCase()); out.push(i); }
  return out;
}

/** One row as the properties of its page, by the plans: the title and the values (left out when empty). */
export function recordValues(plans: ColumnPlan[], record: Record<string, string>, addChoices = true): { title: string; values: Record<string, PlainValue> } {
  let title = '';
  const values: Record<string, PlainValue> = {};
  for (const p of plans) {
    const raw = record[p.column] ?? '';
    if (p.target.to === 'title') {
      // a Notion link as a title is its name
      title = (parseLinks(raw)?.[0] ?? raw).trim();
      continue;
    }
    if (p.target.to === 'skip') continue;
    const c = convertValue(p, raw, addChoices);
    if (c.value === null || (Array.isArray(c.value) && c.value.length === 0)) continue;
    values[p.target.name] = c.value;
    if (c.end && p.endTo) values[p.endTo] = c.end;
  }
  return { title, values };
}

/** A value as YAML in front matter, on one line (lists in brackets). */
export function yamlInline(v: PlainValue): string {
  if (Array.isArray(v)) return `[${v.map((x) => yamlInline(x)).join(', ')}]`;
  if (typeof v !== 'string') return String(v);
  if (/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/.test(v)) return v;
  return YAML.stringify(v, { lineWidth: 0 }).trim();
}

/** The text of a new page with these properties (and its title as a heading, unless the view has no titles). */
export function importedPageText(title: string, values: Record<string, PlainValue>, heading = true): string {
  const lines = Object.entries(values).map(([k, v]) => `${/^[\p{L}\p{N}_-]+$/u.test(k) ? k : JSON.stringify(k)}: ${yamlInline(v)}`);
  const front = lines.length > 0 ? `---\n${lines.join('\n')}\n---\n` : '';
  return heading ? `${front}# ${title}\n\n` : front;
}
