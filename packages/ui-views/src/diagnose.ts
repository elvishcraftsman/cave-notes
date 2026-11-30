/**
 * Why a view is empty, and what to do about it. Pure text work on the view's own filters; the view shows the result
 * (see ViewBlock's empty state): a sentence, the filter it is about, and buttons that each apply one fix.
 */
import { tokenize, type Token } from '@cave-notes/ui-search';
import { BUILTIN_FIELDS } from './filters';

/** Keys of the search language that are not properties of a page. */
export const SEARCH_KEYS: ReadonlySet<string> = new Set([
  ...BUILTIN_FIELDS.map((f) => f.key),
  'backlinks', 'path', 'heading', 'body', 'has', 'sort', 'saved', 'filename', 'filetype', 'mtime',
]);

/** Edit distance, for "did you mean". */
export function distance(a: string, b: string): number {
  if (a === b) return 0;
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
}

/** The known name closest to `name`, when one is close enough to be a likely slip (one change in a short name, two in a longer one). */
export function closestName(name: string, known: Iterable<string>): string | null {
  const lower = name.toLowerCase();
  const limit = lower.length <= 4 ? 1 : 2;
  let best: { n: string; d: number } | null = null;
  for (const n of known) {
    if (n.toLowerCase() === lower) return n;
    const d = distance(lower, n.toLowerCase());
    if (d <= limit && (!best || d < best.d || (d === best.d && n < best.n))) best = { n, d };
  }
  return best ? best.n : null;
}

export type Fix =
  | { kind: 'rename-key'; label: string; from: string; to: string; start: number; end: number; text: string }
  | { kind: 'remove-filter'; label: string; start: number; end: number }
  | { kind: 'add-page'; label: string }
  | { kind: 'edit-filters'; label: string };

export interface EmptyExplanation {
  /** One sentence saying why nothing shows. */
  message: string;
  /** The filter the sentence is about, to show as code (the whole own filter text). */
  code: string;
  fixes: Fix[];
}

const isSelf = (t: Token): boolean => /^\$(this|self)$/i.test(t.value);

/**
 * Explain an empty view. `own` is the view's own filter text; `properties` the names of the properties that pages have.
 * The cases, in order: a property name nobody has (with a "did you mean"), `under:$this` alone on a page without
 * sub-pages (the commonest first stumble), `under:$this` with more filters, and anything else.
 */
export function explainEmpty(own: string, properties: Iterable<string>, opts: { canAdd?: boolean } = {}): EmptyExplanation {
  const known = new Set<string>([...properties].map((p) => p));
  const tokens = tokenize(own).filter((t) => t.key !== null && t.key !== 'sort');
  const code = own.trim();
  const add: Fix[] = opts.canAdd === false ? [] : [{ kind: 'add-page', label: 'Add a page here' }];

  for (const t of tokens) {
    const key = t.key!;
    if (SEARCH_KEYS.has(key) || known.has(key)) continue;
    const lowerKnown = [...known].find((k) => k.toLowerCase() === key);
    if (lowerKnown) continue; // the search is not case-sensitive about names
    const near = closestName(key, [...known, ...[...SEARCH_KEYS].filter((k) => k !== 'sort')]);
    if (near) {
      const text = `${t.negated ? '-' : ''}${near}:${t.raw.slice(t.raw.indexOf(':') + 1)}`;
      return {
        message: `No pages match. No page has a property called “${key}”. Did you mean “${near}”?`,
        code,
        fixes: [{ kind: 'rename-key', label: `Use “${near}”`, from: key, to: near, start: t.start, end: t.end, text }, { kind: 'remove-filter', label: `Remove “${t.raw}”`, start: t.start, end: t.end }, { kind: 'edit-filters', label: 'Edit filters' }],
      };
    }
    return {
      message: `No pages match. No page has a property called “${key}”, so nothing can match “${t.raw}”.`,
      code,
      fixes: [{ kind: 'remove-filter', label: `Remove “${t.raw}”`, start: t.start, end: t.end }, { kind: 'edit-filters', label: 'Edit filters' }],
    };
  }

  const placed = tokens.filter((t) => (t.key === 'under' || t.key === 'children') && !t.negated && isSelf(t));
  if (placed.length > 0 && tokens.length === placed.length) {
    return {
      message: `This page has no sub-pages yet, so “${placed[0]!.raw}” has nothing to show. Pages made here with + New go under it, and then appear.`,
      code,
      fixes: [...add, { kind: 'edit-filters', label: 'Edit filters' }],
    };
  }
  if (placed.length > 0) {
    const rest = tokens.filter((t) => !placed.includes(t)).map((t) => t.raw).join(' ');
    return {
      message: `No sub-page of this page matches “${rest}”. Add a page, or change the filter.`,
      code,
      fixes: [...add, { kind: 'edit-filters', label: 'Edit filters' }],
    };
  }
  return {
    message: code === '' ? 'No pages match.' : 'No pages match. Add a page, or change the filter.',
    code,
    fixes: [...add, { kind: 'edit-filters', label: 'Edit filters' }],
  };
}

/** The filter text with a fix applied (`add-page` and `edit-filters` change no text). */
export function applyFix(own: string, fix: Fix): string {
  if (fix.kind === 'rename-key') return `${own.slice(0, fix.start)}${fix.text}${own.slice(fix.end)}`.replace(/\s{2,}/g, ' ').trim();
  if (fix.kind === 'remove-filter') return `${own.slice(0, fix.start)} ${own.slice(fix.end)}`.replace(/\s{2,}/g, ' ').trim();
  return own;
}
