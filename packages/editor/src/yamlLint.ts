import { RESERVED_FRONTMATTER, RESERVED_VIEW, type SchemaHint } from './yamlHints';

/** One thing wrong (or doubtful) in a frontmatter block or a ```view block, with where it is in that block's YAML. */
export interface LintProblem {
  /** line of the YAML, from 0 */
  line: number;
  /** columns of the line the underline covers */
  from: number;
  to: number;
  message: string;
  severity: 'error' | 'warning';
  /** where the documentation says more about it (a page of the docs and a heading on it) */
  help?: { page: string; heading: string };
  /** a change that cures it, in columns of the same line: replace from..to with `insert` */
  fix?: { label: string; from: number; to: number; insert: string };
}

const distance = (a: string, b: string): number => {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j]!;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length]!;
};

/** The name among `names` that `name` most likely meant (one slip in a short name, two in a longer one), or null. */
export function nearestName(name: string, names: Iterable<string>): string | null {
  const lower = name.toLowerCase();
  const limit = lower.length <= 4 ? 1 : 2;
  let best: { n: string; d: number } | null = null;
  for (const n of names) {
    const d = distance(lower, n.toLowerCase());
    if (d <= limit && (!best || d < best.d)) best = { n, d };
  }
  return best ? best.n : null;
}

const HELP_FRONTMATTER = { page: 'organizing/properties.md', heading: 'Help while you type: hints, completion and checks' };
const HELP_VIEW = { page: 'organizing/views.md', heading: 'View settings' };

export interface LintHost {
  /** the names of saved queries (for `query: !Name`) */
  savedQueries?: string[];
}

/**
 * What the app knows about the values some reserved attributes name, so the linter can tell a name that exists from one
 * that does not. Each is asked only when a page uses that attribute; one that is missing (or gives null) is not checked.
 */
export interface FrontmatterHost {
  /** the slide themes this workspace has (built in, then its own) */
  presentationThemes?: () => string[] | null;
  /** the export style sets this workspace can use */
  exportStyles?: () => string[] | null;
  /** the names of the bundled icon set */
  iconNames?: () => string[] | null;
}

const HELP_THEMES = { page: 'exporting/presentations/themes-and-layouts.md', heading: 'Themes' };
const HELP_STYLES = { page: 'exporting/export-styles.md', heading: 'Where they are kept' };
const HELP_RESERVED = { page: 'reference/reserved-properties.md', heading: 'Reserved properties' };

const KEY = /^(\s*)(- +)?([A-Za-z_][\w.-]*)(\s*:)[ \t]*(.*)$/;
const VIEW_TYPES = ['table', 'list', 'gallery', 'kanban', 'calendar'];
const HIDDEN_WORDS = new Set(['tree', 'files', 'children', 'search', 'queries', 'query', 'all', 'true', 'false']);
const KEYWORDS = new Set(['inherit', 'default', 'original', 'none']);
const BOOL = new Set(['true', 'false', 'yes', 'no']);
/** reserved attributes that are true or false */
const BOOL_KEYS = new Set(['template', 'ignoreindicators', 'presentation']);

interface Entry {
  line: number;
  indent: number;
  dash: boolean;
  key: string;
  keyFrom: number;
  keyTo: number;
  value: string;
  valueFrom: number;
  valueTo: number;
}

/** The "key: value" lines of some YAML, with the columns of key and value (a comment and quotes are not part of the value). */
function entries(body: string): Entry[] {
  const out: Entry[] = [];
  body.split('\n').forEach((text, line) => {
    const m = KEY.exec(text);
    if (!m) return;
    const indent = m[1]!.length;
    const dash = (m[2] ?? '').length;
    const keyFrom = indent + dash;
    const raw = m[5]!.replace(/\s+#.*$/, '');
    const trimmed = raw.trim();
    const valueFrom = text.length - m[5]!.length + (raw.length - raw.trimStart().length);
    out.push({
      line,
      indent,
      dash: dash > 0,
      key: m[3]!,
      keyFrom,
      keyTo: keyFrom + m[3]!.length,
      value: trimmed.replace(/^(["'])(.*)\1$/, '$2'),
      valueFrom,
      valueTo: valueFrom + trimmed.length,
    });
  });
  return out;
}

const isNumber = (s: string): boolean => s !== '' && Number.isFinite(Number(s));
const isDate = (s: string): boolean => /^\d{4}-\d{1,2}-\d{1,2}([T ].*)?$/.test(s);
const isLink = (s: string): boolean => /^\[\[.+\]\]$/.test(s) || /^\[.*\]\(.*\)$/.test(s);

/** Mistakes in the names and values Cave Notes reads from a page's frontmatter, and values that do not fit the schema. */
export function lintFrontmatter(body: string, schema: Map<string, SchemaHint>, host: FrontmatterHost = {}): LintProblem[] {
  const out: LintProblem[] = [];
  const add = (e: Entry, from: number, to: number, message: string, severity: 'error' | 'warning' = 'warning', fix?: LintProblem['fix'], help = HELP_FRONTMATTER): void => void out.push({ line: e.line, from, to, message, severity, help, ...(fix ? { fix } : {}) });
  // the lists the app gives are asked once, and only if a line needs them
  const lists = new Map<string, Set<string> | null>();
  const known = (which: keyof FrontmatterHost, caseless: boolean): { names: string[]; has: (v: string) => boolean } | null => {
    if (!lists.has(which)) {
      const got = host[which]?.() ?? null;
      lists.set(which, got && got.length > 0 ? new Set(got) : null);
    }
    const set = lists.get(which);
    if (!set) return null;
    const names = [...set];
    const lower = caseless ? new Set(names.map((n) => n.toLowerCase())) : null;
    return { names, has: (v) => (lower ? lower.has(v.toLowerCase()) : set.has(v)) };
  };
  /** A value that must be one of the names the app knows: say so when it is not, with the nearest name as the fix. */
  const mustName = (e: Entry, which: keyof FrontmatterHost, caseless: boolean, message: (near: string | null) => string, help: LintProblem['help']): void => {
    const k = known(which, caseless);
    if (!k || k.has(e.value)) return;
    const near = nearestName(e.value, k.names);
    add(e, e.valueFrom, e.valueTo, message(near), 'warning', near ? { label: `Use \u201c${near}\u201d`, from: e.valueFrom, to: e.valueTo, insert: near } : undefined, help);
  };
  const all = entries(body);
  const lines = body.split('\n');
  for (const e of all) {
    const key = e.key.toLowerCase();
    const top = e.indent === 0 && !e.dash;
    const empty = e.value === '';
    // names of things the app has (also inside children: and files:, which hand them down)
    const plain = !empty && !KEYWORDS.has(e.value.toLowerCase()) && !/^[[{|>&*!]/.test(e.value);
    if (plain && key === 'presentationtheme') {
      mustName(e, 'presentationThemes', true, (near) => `There is no slide theme called \u201c${e.value}\u201d, so the first theme is used.${near ? ` Did you mean \u201c${near}\u201d?` : ''}`, HELP_THEMES);
    }
    if (plain && key === 'exportstyle') {
      mustName(e, 'exportStyles', true, (near) => `There is no export style called \u201c${e.value}\u201d, so exports use the one chosen in Preferences and pages are not counted.${near ? ` Did you mean \u201c${near}\u201d?` : ''}`, HELP_STYLES);
    }
    if (plain && key === 'icon') {
      mustName(e, 'iconNames', false, (near) => `There is no icon called \u201c${e.value}\u201d in the bundled set, so none is shown.${near ? ` Did you mean \u201c${near}\u201d?` : ' Right-click the page and choose Set Icon\u2026 to pick one.'}`, HELP_RESERVED);
    }
    if (top) {
      if (key === 'order' && !empty && !isNumber(e.value)) add(e, e.valueFrom, e.valueTo, '\u201corder\u201d must be a number, such as 3.');
      if (BOOL_KEYS.has(key) && !empty && !BOOL.has(e.value.toLowerCase())) add(e, e.valueFrom, e.valueTo, `\u201c${e.key}\u201d is true or false.`);
      if (key === 'hidden' && !empty && !e.value.startsWith('[')) {
        for (const w of e.value.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)) {
          if (!HIDDEN_WORDS.has(w)) add(e, e.valueFrom, e.valueTo, `\u201c${w}\u201d does not hide anything. Use tree, children, search, queries, all or true.`);
        }
      }
      if ((key === 'children' || key === 'files') && !empty) add(e, e.valueFrom, e.valueTo, `\u201c${e.key}:\u201d holds attributes: write them indented on the lines below it, not after the colon.`, 'error');
      if (key === 'children' && empty) {
        const next = lines.slice(e.line + 1).find((l) => l.trim() !== '' && !l.trim().startsWith('#'));
        if (next === undefined || !/^\s+\S/.test(next)) add(e, e.keyFrom, e.keyTo, '\u201cchildren:\u201d has no attributes below it, so it hands nothing down.');
      }
      // a value that does not fit what the schema declares for the attribute
      const a = schema.get(key);
      if (a && !(key in RESERVED_FRONTMATTER) && !empty && !KEYWORDS.has(e.value.toLowerCase()) && !e.value.startsWith('[') && !e.value.startsWith('{') && !e.value.startsWith('|') && !e.value.startsWith('>') && !isLink(e.value)) {
        if (a.schemaType === 'enum' && a.values && !a.values.some((v) => v.toLowerCase() === e.value.toLowerCase())) {
          const near = nearestName(e.value, a.values);
          add(e, e.valueFrom, e.valueTo, `\u201c${e.value}\u201d is not one of the choices for ${e.key}: ${a.values.join(', ')}.`, 'warning', near ? { label: `Use \u201c${near}\u201d`, from: e.valueFrom, to: e.valueTo, insert: near } : undefined);
        }
        else if (a.schemaType === 'number' && !isNumber(e.value)) add(e, e.valueFrom, e.valueTo, `${e.key} is a number in the schema.`);
        else if (a.schemaType === 'bool' && !BOOL.has(e.value.toLowerCase())) add(e, e.valueFrom, e.valueTo, `${e.key} is true or false in the schema.`);
        else if (a.schemaType === 'date' && !isDate(e.value)) add(e, e.valueFrom, e.valueTo, `${e.key} is a date in the schema, written like 2026-11-19.`);
      }
    } else {
      if (key === 'defaults' && !empty && !['default', 'inherit', 'original', 'none'].includes(e.value.toLowerCase()) && !e.value.startsWith('[')) add(e, e.valueFrom, e.valueTo, '\u201cdefaults\u201d is default, inherit, original, none or a [[Page]].');
      if (key === 'inheritance' && !empty && !['all', 'children'].includes(e.value.toLowerCase())) add(e, e.valueFrom, e.valueTo, '\u201cinheritance\u201d is all or children.');
    }
  }
  return out;
}

interface ViewEntries {
  settings: Map<string, Entry>;
  first: number;
}

/** The settings of each view in a block: one for a plain block, one per "- " item under `views:`. */
function viewsOf(all: Entry[]): ViewEntries[] {
  const segmented = all.some((e) => e.key === 'views' && e.indent === 0);
  if (!segmented) return [{ settings: new Map(all.filter((e) => e.indent === 0 && !e.dash).map((e) => [e.key, e])), first: all[0]?.line ?? 0 }];
  const views: ViewEntries[] = [];
  let itemDash = -1;
  let itemCol = -1;
  let inViews = false;
  for (const e of all) {
    // what stands beside `views:` (a `schema:` for all of them) has names of its own: none of them is a setting of a view
    if (e.indent === 0 && !e.dash) {
      inViews = e.key === 'views';
      continue;
    }
    if (!inViews) continue;
    if (e.dash && (itemDash < 0 || e.indent <= itemDash)) {
      itemDash = e.indent;
      itemCol = e.keyFrom;
      views.push({ settings: new Map(), first: e.line });
    }
    if (views.length > 0 && e.keyFrom === itemCol) views[views.length - 1]!.settings.set(e.key, e);
  }
  return views;
}

/** Mistakes in a ```view block: unknown settings, values that cannot work, and lines a kind of view needs. */
export function lintView(body: string, host: LintHost = {}): LintProblem[] {
  const out: LintProblem[] = [];
  const all = entries(body);
  const views = viewsOf(all);
  const known = new Set([...Object.keys(RESERVED_VIEW), 'open']);
  const names = new Set(views.map((v) => v.settings.get('name')?.value.toLowerCase()).filter((n): n is string => !!n));
  const saved = new Set((host.savedQueries ?? []).map((n) => n.toLowerCase()));
  const add = (e: Entry, from: number, to: number, message: string, severity: 'error' | 'warning' = 'warning', fix?: LintProblem['fix']): void => void out.push({ line: e.line, from, to, message, severity, help: HELP_VIEW, ...(fix ? { fix } : {}) });
  for (const v of views) {
    const type = (v.settings.get('type')?.value || 'table').toLowerCase();
    for (const [key, e] of v.settings) {
      if (!known.has(key) && key !== 'views') {
        const near = nearestName(key, known);
        add(e, e.keyFrom, e.keyTo, `\u201c${key}\u201d is not a view setting, so it is ignored.`, 'warning', near ? { label: `Use \u201c${near}\u201d`, from: e.keyFrom, to: e.keyTo, insert: near } : undefined);
      }
    }
    const tEntry = v.settings.get('type');
    if (tEntry && !VIEW_TYPES.includes(type)) {
      const near = nearestName(type, VIEW_TYPES);
      add(tEntry, tEntry.valueFrom, tEntry.valueTo, `Unknown view type \u201c${tEntry.value}\u201d. Use ${VIEW_TYPES.join(', ')}.`, 'error', near ? { label: `Use \u201c${near}\u201d`, from: tEntry.valueFrom, to: tEntry.valueTo, insert: near } : undefined);
    }
    const anchor = tEntry ?? v.settings.values().next().value ?? undefined;
    const at = (message: string): void => {
      if (anchor) add(anchor, anchor.keyFrom, anchor.keyTo, message);
    };
    if (type === 'kanban' && !v.settings.get('group')?.value) at('A board needs \u201cgroup: <attribute>\u201d: its values make the columns. Until then the view asks you to pick one.');
    if (type === 'calendar' && !v.settings.get('date')?.value) at('A calendar needs \u201cdate: <attribute>\u201d to place pages on days.');
    for (const key of ['limit', 'pageSize']) {
      const e = v.settings.get(key);
      if (e && e.value !== '' && (!isNumber(e.value) || Number(e.value) < (key === 'limit' ? 1 : 0))) add(e, e.valueFrom, e.valueTo, `\u201c${key}\u201d is a number${key === 'limit' ? ' from 1' : ', 0 or more'}.`, 'error');
    }
    const gd = v.settings.get('groupDir');
    if (gd && gd.value !== '' && !['asc', 'desc'].includes(gd.value.toLowerCase())) add(gd, gd.valueFrom, gd.valueTo, '\u201cgroupDir\u201d is asc or desc.');
    const rf = v.settings.get('relationFiles');
    if (rf && rf.value !== '' && !['link', 'skip'].includes(rf.value.toLowerCase())) add(rf, rf.valueFrom, rf.valueTo, '\u201crelationFiles\u201d is link or skip.');
    const q = v.settings.get('query');
    const bang = q ? /^!(?:"([^"]+)"|(\S+))/.exec(q.value) : null;
    const called = bang ? (bang[1] ?? bang[2])! : '';
    if (q && bang && !names.has(called.toLowerCase()) && !saved.has(called.toLowerCase())) add(q, q.valueFrom, q.valueTo, `There is no view or saved query called \u201c${called}\u201d.`);
  }
  return out;
}
