/**
 * The kinds of properties a view describes itself: `schema:` beside its `views:` (or its other settings), written like the
 * workspace's own `schema:`. It says how this view shows and edits its properties (dropdowns, date pickers, checkboxes) and
 * nothing else: other views and the pages themselves do not know about it.
 */
import YAML from 'yaml';

export interface ViewPropertyDef {
  key: string;
  /** the kind of each value */
  type: 'string' | 'number' | 'date' | 'bool';
  /** the choices of a select or multi-select */
  values?: string[];
  /** several values */
  list?: true;
  /** as the workspace's schema names it: string, number, date, bool, enum (a select) or list */
  schemaType: string;
}

const KINDS: Record<string, string> = {
  text: 'string', string: 'string', number: 'number', date: 'date',
  bool: 'bool', boolean: 'bool', checkbox: 'bool',
  select: 'enum', enum: 'enum',
  list: 'list', multi: 'list', multiselect: 'list', 'multi-select': 'list',
};
const SCALARS = new Set(['string', 'number', 'date', 'bool']);

/** Read a `schema:` map. What cannot be used is left out and said in `problems`. */
export function readViewSchema(raw: unknown): { defs: ViewPropertyDef[]; problems: string[] } {
  const defs: ViewPropertyDef[] = [];
  const problems: string[] = [];
  if (raw === undefined || raw === null) return { defs, problems };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { defs, problems: ['“schema” should list properties, each with a type, like  status: { type: select, values: [todo, done] }'] };
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    // `due: date` is short for `due: { type: date }`
    const def = (typeof value === 'string' ? { type: value } : value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
    const said = typeof def.type === 'string' ? def.type.trim().toLowerCase() : '';
    const kind = Object.hasOwn(KINDS, said) ? KINDS[said]! : undefined;
    if (!kind) {
      problems.push(`“${key}” in the schema of this view needs a type: text, number, date, checkbox, select or multiselect.`);
      continue;
    }
    const given = def.values ?? def.options ?? def.choices;
    const values = Array.isArray(given) ? [...new Set(given.filter((v) => v !== null && typeof v !== 'object').map((v) => String(v)))] : [];
    if (values.length === 0 && (kind === 'enum' || said.startsWith('multi'))) {
      problems.push(`“${key}” in the schema of this view needs its choices, like  values: [one, two].`);
      continue;
    }
    if (kind === 'enum') defs.push({ key, type: 'string', values, schemaType: kind });
    else if (kind === 'list') {
      const of = typeof def.of === 'string' && SCALARS.has(def.of) ? (def.of as ViewPropertyDef['type']) : 'string';
      defs.push({ key, type: of, list: true, ...(values.length ? { values } : {}), schemaType: kind });
    } else defs.push({ key, type: kind as ViewPropertyDef['type'], schemaType: kind });
  }
  return { defs, problems };
}

/** Two lists of definitions as one: those of `over` win by name (`schema:` of one view over the one beside `views:`). */
export function mergeViewSchema(base: ViewPropertyDef[], over: ViewPropertyDef[]): ViewPropertyDef[] {
  const names = new Set(over.map((d) => d.key.toLowerCase()));
  return [...base.filter((d) => !names.has(d.key.toLowerCase())), ...over];
}

/** A name as filters write it, so that `release_date` stands for the column “Release Date” (as core-data's columnKey). */
const plain = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '') || '_';

interface KeyLike {
  key: string;
  type: string;
  pages: number;
  list?: boolean;
  values?: string[];
  declared?: boolean;
  schemaType?: string;
  implies?: unknown;
}

const find = <T extends { key: string }>(all: T[], name: string, data: boolean): number => {
  const exact = all.findIndex((k) => k.key.toLowerCase() === name.toLowerCase());
  return exact >= 0 || !data ? exact : all.findIndex((k) => plain(k.key) === plain(name));
};

/**
 * What is known about properties with the view's own definitions laid over it. For pages, a property nobody has yet is added;
 * for a data file (`data`) the columns are what the file has, so a definition without a column is left out (see
 * `schemaWithoutColumn`).
 */
export function withViewSchema<K extends KeyLike>(keys: K[], schema: ViewPropertyDef[] | undefined, data = false): K[] {
  if (!schema || schema.length === 0) return keys;
  const out = [...keys];
  for (const d of schema) {
    const at = find(out, d.key, data);
    if (at < 0 && data) continue;
    const { list: _l, values: _v, implies: _i, ...rest } = at < 0 ? ({ key: d.key, pages: 0 } as K) : out[at]!;
    const next = { ...rest, type: d.type, declared: true, schemaType: d.schemaType, ...(d.list ? { list: true } : {}), ...(d.values ? { values: d.values } : {}) } as unknown as K;
    if (at < 0) out.push(next);
    else out[at] = next;
  }
  return out;
}

/** The definitions of a view that no column of its data file answers to (a misspelt name, most likely). */
export function schemaWithoutColumn(columns: string[], schema: ViewPropertyDef[] | undefined): string[] {
  const all = columns.map((key) => ({ key }));
  return (schema ?? []).filter((d) => find(all, d.key, true) < 0).map((d) => d.key);
}

/** The text of a new view file: a table of its sub-pages, or of the records of a data file. */
export function viewFileText(source: string | null): string {
  const settings = source === null ? { query: 'under:$this' } : { source };
  return `---\n${YAML.stringify({ views: [{ type: 'table', ...settings }] }, { lineWidth: 0 })}---\n`;
}
