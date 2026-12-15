/**
 * The query language (see query.js) over records that are not pages: the rows of a CSV, JSON or YAML file. Pages are found by
 * the database; these are few enough to look through one by one, with the same meaning for the same words.
 *
 * A record is { title, attrs: { name: [{ type, text, num }] } }. `nameOf(key)` gives the name in `attrs` that a key of the query
 * stands for (`release_date` for “Release Date”), or null when there is none.
 */
import { DAY_MS, PERIODS, numeric, parseNow, parseQuery, partValue, periodRange, splitPart, weekOfYear } from './query.js';

const fold = (s) => s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
const wordsOf = (s) => fold(s).match(/[\p{L}\p{N}]+/gu) ?? [];
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

/** Are these words in the text, one after the other? The last one may be only the start of a word, unless `whole`. */
function hasWords(have, want, whole) {
  for (let i = 0; i + want.length <= have.length; i++) {
    if (want.every((w, k) => have[i + k] === w || (!whole && k === want.length - 1 && have[i + k].startsWith(w)))) return true;
  }
  return want.length === 0;
}

const LINK = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]$/;
const last = (p) => p.slice(p.lastIndexOf('/') + 1);

/** What only pages have: these filters cannot be asked of a record. */
const ABOUT_PAGES = new Set(['is', 'under', 'over', 'parent', 'children', 'links-to', 'backlinks', 'linked-from', 'path', 'heading', 'body']);

/** The numbers a part of a date can have, from its time in milliseconds. */
const partOf = (ms, part) => {
  const d = new Date(ms);
  switch (part) {
    case 'year': return d.getUTCFullYear();
    case 'month': return d.getUTCMonth() + 1;
    case 'day': return d.getUTCDate();
    case 'weekday': return ((d.getUTCDay() + 6) % 7) + 1;
    default: return weekOfYear(Math.floor(ms / DAY_MS) * DAY_MS);
  }
};
const CMP = { '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b };

/**
 * Make a query into a test.
 * @returns {{ test: (record) => boolean, sort: string[], errors: string[] }}
 */
export function compileRecords(query, { nameOf, now = new Date() }) {
  const errors = [];
  const sort = [];
  const always = () => true;
  const never = () => false;

  const periodOf = (v) => {
    const p = parseNow(v);
    return p && PERIODS.has(p.unit) ? periodRange(p.unit, p.offset, now) : null;
  };

  function attr(t) {
    let name = nameOf(t.key);
    const part = name === null ? splitPart(t.key) : null;
    if (part) name = nameOf(part.key);
    if (name === null) {
      errors.push(`${t.raw}: there is no column “${part ? part.key : t.key}”.`);
      return never;
    }
    const of = (r) => (r.attrs[name] ?? []).filter((a) => a.text !== '');
    if (part) return datePart(t, of, part.part);
    if (t.kind === 'any') {
      if (t.values.length === 0) return null;
      const tests = t.values.map((v) => {
        // [[Page]] (what $this stands for): a cell that names the page, by a link, its path or its name alone
        const link = LINK.exec(v.trim());
        if (link) {
          const page = link[1].trim();
          return (a) => {
            const said = (LINK.exec(a.text.trim())?.[1] ?? a.text).trim().replace(/\.md$/i, '');
            return same(said, page) || same(last(said), last(page)) && (!said.includes('/') || said === last(said));
          };
        }
        const r = periodOf(v);
        if (r) return (a) => a.type === 'date' && a.num >= r.lo && a.num <= r.hi;
        if (v.endsWith('*') && v.length > 1) return (a) => a.text.toLowerCase().startsWith(v.slice(0, -1).toLowerCase());
        const n = numeric(v);
        return (a) => same(a.text, v) || (n !== null && a.type === n.type && a.num === n.num);
      });
      return (r) => of(r).some((a) => tests.some((f) => f(a)));
    }
    // comparisons and ranges
    const bounds = t.kind === 'cmp' ? [[t.op, t.value]] : [...(t.lo !== null ? [['>=', t.lo]] : []), ...(t.hi !== null ? [['<=', t.hi]] : [])];
    if (bounds.length === 0) return null;
    const read = bounds.map(([op, v]) => {
      const r = periodOf(v);
      // before a period is before its start, after it after its end
      if (r) return { op, type: 'date', num: op === '<' || op === '>=' ? r.lo : r.hi };
      const n = numeric(v);
      return n ? { op, type: n.type, num: n.num } : { op, type: 'string', text: v.toLowerCase() };
    });
    const kinds = new Set(read.map((b) => b.type));
    if (kinds.size > 1) {
      errors.push(`${t.raw}: cannot compare a ${[...kinds].join(' with a ')}`);
      return never;
    }
    return (r) => of(r).some((a) => read.every((b) => (b.type === 'string' ? CMP[b.op](a.text.toLowerCase(), b.text) : a.type === b.type && a.num !== null && CMP[b.op](a.num, b.num))));
  }

  function datePart(t, of, part) {
    const num = (v) => {
      const x = partValue(v, part, now);
      if (x === null) errors.push(`${t.raw}: "${v}" is not a number for ${part}`);
      return x;
    };
    let ok;
    if (t.kind === 'any') {
      const vals = t.values.map(num);
      ok = (x) => vals.includes(x);
    } else if (t.kind === 'cmp') {
      const v = num(t.value);
      ok = (x) => v !== null && CMP[t.op](x, v);
    } else {
      const lo = t.lo === null ? null : num(t.lo);
      const hi = t.hi === null ? null : num(t.hi);
      // a range past the end of the cycle: 11..2 is November to February
      ok = lo !== null && hi !== null && lo > hi && part !== 'year' ? (x) => x >= lo || x <= hi : (x) => (lo === null || x >= lo) && (hi === null || x <= hi);
    }
    return (r) => of(r).some((a) => a.type === 'date' && a.num !== null && ok(partOf(a.num, part)));
  }

  function term(t) {
    if (t.type === 'group') {
      const tests = t.children.map(signed).filter(Boolean);
      if (tests.length === 0) return null;
      return t.op === 'or' ? (r) => tests.some((f) => f(r)) : (r) => tests.every((f) => f(r));
    }
    if (t.type === 'text') {
      const want = wordsOf(t.value);
      if (t.column === 'title') return (r) => hasWords(wordsOf(r.title), want, t.phrase);
      if (t.column === 'body') {
        errors.push(`${t.raw}: a record has no text of its own; leave out “body:”.`);
        return never;
      }
      return (r) => hasWords(wordsOf(r.title), want, t.phrase) || Object.values(r.attrs).some((vs) => vs.some((a) => hasWords(wordsOf(a.text), want, t.phrase)));
    }
    if (t.type === 'attr') return attr(t);
    if (t.key === 'sort') {
      sort.push(...t.values);
      return null;
    }
    // a column may well be called “path” or “parent”: then the filter is about the column
    if (nameOf(t.key) !== null) return attr({ ...t, type: 'attr', kind: 'any' });
    if (t.key === 'has') {
      const names = t.values.map((v) => [v, nameOf(v)]);
      for (const [v, n] of names) if (n === null) errors.push(`${t.raw}: there is no column “${v}”.`);
      return (r) => names.some(([, n]) => n !== null && (r.attrs[n] ?? []).some((a) => a.text !== ''));
    }
    if (ABOUT_PAGES.has(t.key)) {
      errors.push(`${t.raw}: “${t.key}:” is about pages, so it cannot be used on the records of a file.`);
      return never;
    }
    return always;
  }
  function signed(t) {
    const before = errors.length;
    const f = term(t);
    if (!f) return null;
    // a filter that makes no sense finds nothing, also when it is negated
    return t.negated && errors.length === before ? (r) => !f(r) : f;
  }

  const tests = parseQuery(query).terms.map(signed).filter(Boolean);
  return { test: (r) => tests.every((f) => f(r)), sort, errors: [...new Set(errors)] };
}

/** Records in the order of a `sort` such as ["-Year", "Title"]; those without a value come last either way. The order they come in breaks ties. */
export function sortRecords(records, sort, nameOf, errors = []) {
  const keys = [];
  for (const s of sort) {
    const desc = s.startsWith('-');
    const key = desc ? s.slice(1) : s;
    const name = nameOf(key);
    if (name !== null) keys.push({ name, desc });
    else if (key === 'title') keys.push({ name: null, desc });
    else if (key && key !== 'rank' && key !== 'order') errors.push(`There is no column “${key}” to sort by.`);
  }
  if (keys.length === 0) return records;
  const value = (r, k) => {
    if (k.name === null) return { num: null, text: r.title };
    const a = r.attrs[k.name]?.[0];
    return a && a.text !== '' ? a : null;
  };
  return records
    .map((r, i) => ({ r, i, v: keys.map((k) => value(r, k)) }))
    .sort((a, b) => {
      for (let k = 0; k < keys.length; k++) {
        const x = a.v[k];
        const y = b.v[k];
        if (!x || !y) {
          if (x || y) return x ? -1 : 1;
          continue;
        }
        const c = x.num !== null && y.num !== null ? x.num - y.num : collator.compare(x.text, y.text);
        if (c !== 0) return keys[k].desc ? -c : c;
      }
      return a.i - b.i;
    })
    .map((x) => x.r);
}
