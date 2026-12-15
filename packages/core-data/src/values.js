/** A problem with a data file, in words for the person whose file it is. */
export class DataError extends Error {}

const DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/** The time a date such as 2026-12-15 (or with a time of day) stands for, in UTC when it names no zone; null for anything else. */
export function dateOf(text) {
  const m = DATE.exec(text);
  if (!m) return null;
  const ms = Date.parse(text.replace(' ', 'T'));
  // a day that does not exist (2026-02-31) is not a date
  return Number.isNaN(ms) || new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDate() !== +m[3] ? null : ms;
}

/**
 * A number as data files write them. Not a number: 007 and other text that only looks like one (a postcode, an ISBN, a phone
 * number), which would lose its zeros or its last digits.
 */
export function numberOf(text) {
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(text)) return null;
  if (text.replace(/[eE].*$/, '').replace(/\D/g, '').length > 15) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

const boolOf = (text) => (/^true$/i.test(text) ? true : /^false$/i.test(text) ? false : null);

/** Text as a value of one type (the whole column's), as a view shows it. */
export function typed(text, type) {
  if (type === 'number') return { type, text, num: numberOf(text) };
  if (type === 'date') return { type, text, num: dateOf(text) };
  if (type === 'bool') return { type, text: text.toLowerCase(), num: boolOf(text) ? 1 : 0 };
  return { type: 'string', text, num: null };
}

/** The type that every one of these texts has: a column is numbers (or dates, or true/false) only when all of it is. */
export function typeOfAll(texts) {
  if (texts.length === 0) return 'string';
  if (texts.every((t) => numberOf(t) !== null)) return 'number';
  if (texts.every((t) => dateOf(t) !== null)) return 'date';
  if (texts.every((t) => boolOf(t) !== null)) return 'bool';
  return 'string';
}

/** Names for the columns of a file: no empty ones, no two alike, no commas (a list of columns is written with commas between). */
export function columnNames(raw) {
  const seen = new Set();
  return raw.map((r, i) => {
    const base = String(r).replace(/[\s,]+/g, ' ').trim() || `Column ${i + 1}`;
    let name = base;
    for (let n = 2; seen.has(name.toLowerCase()); n++) name = `${base} ${n}`;
    seen.add(name.toLowerCase());
    return name;
  });
}

/** The column that names a record: the one asked for, else Title or Name, else the first that holds text. */
export function titleColumnOf(columns, wanted) {
  if (columns.length === 0) return null;
  const by = (n) => columns.find((c) => c.name.toLowerCase() === n.toLowerCase());
  const hit = wanted ? by(wanted) ?? columns.find((c) => columnKey(c.name) === columnKey(wanted)) : null;
  return (hit ?? by('title') ?? by('name') ?? columns.find((c) => c.type === 'string' && !c.list) ?? columns[0]).name;
}

/** A column's name as a filter writes it (`release_date:>2020` for “Release Date”): small letters, with _ for what a filter cannot hold. */
export const columnKey = (name) => name.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '') || '_';
