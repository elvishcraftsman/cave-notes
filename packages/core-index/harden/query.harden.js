/**
 * The search query language: what a person types in the search bar or a view's `query:`. Random queries, built from the
 * language's own pieces and from junk (unbalanced brackets and quotes, FTS5 syntax such as `NEAR(`, `*`, `^`, `:`, SQL
 * quotes, emoji, very deep nesting, very long input):
 * - tokenize and parseQuery never throw, and finish quickly;
 * - search never fails inside (no "search error:" from SQLite or FTS5): a bad query gets a message, or no results;
 * - a query and its negation `-( … )` split the pages between them, without overlap;
 * - `a b` finds what both `a` and `b` find, and `a OR b` what either finds.
 * Not part of `npm test`: `npm run harden` (see README.md).
 */
import test from 'node:test';
import fc from 'fast-check';
import { openIndex, parseQuery } from '../src/index.js';
import { tokenize } from '../src/query.js';
import { tmpRoot, ws } from '../test/helpers.js';

const CORPUS = {
  'Theology.md': '---\nstatus: draft\ntags: [a, b]\ndue: 2026-11-01\nweight: 5\n---\n# Theology\nGrace and faith. See [[Grace]].',
  'Theology/Grace.md': "---\nstatus: review\ntags: [a]\ndue: 2026-12-15\nweight: 10\n---\n# Grace\nGod's favor and justification by faith.",
  'Theology/Soteriology.md': '---\nstatus: done\ntags: [b]\nweight: 3\ndone: true\n---\n# Soteriology\n[[Grace]] mentioned. Heresy is "condemned".',
  'Notes.md': '---\ntitle2: "O\'Brien: notes"\n---\n# Notes\nheresy and grace, C++ and 100% NEAR(x) a*b',
  'Café.md': '---\nstatus: draft\ndue: 2026-01-31\n---\n# Café 🙂\nŒuvre naïve',
  'Empty.md': '',
};

const runs = Number(process.env.HARDEN_RUNS) || 600;
const opts = (n = runs) => ({ numRuns: n, ...(process.env.HARDEN_SEED ? { seed: Number(process.env.HARDEN_SEED), path: process.env.HARDEN_PATH } : {}) });

// ---- pieces of queries
const WORDS = ['grace', 'faith', 'heresy', 'café', 'œuvre', 'C++', '100%', 'a*b', 'NEAR(x)', 'condemned', "O'Brien", 'xyz', '🙂', 'god'];
const KEYS = ['status', 'tags', 'due', 'weight', 'done', 'title', 'title2', 'under', 'is', 'has', 'sort', 'path', 'nosuch', 'over', 'linksto', 'saved'];
const VALS = ['draft', 'review', 'done', 'a', 'b', 'true', '5', '>4', '<=10', '3..10', '2026-12-01..2026-12-31', '<$now.day', '$now.month', 'Theology.md', 'Theology', 'note', 'file', '"two words"', '"O\'Brien: notes"', 'draft,review', '', '"', '\\', '*', '(', 'x)'];
const term = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom(...WORDS) },
  { weight: 4, arbitrary: fc.tuple(fc.boolean(), fc.constantFrom(...KEYS), fc.constantFrom(...VALS)).map(([n, k, v]) => `${n ? '-' : ''}${k}:${v}`) },
  { weight: 1, arbitrary: fc.constantFrom('"grace and"', '"unclosed', 'OR', 'AND', 'NOT', '-', '--x', ':', 'x:', ':y', '((', ')', '"', "'", ';', "'; DROP TABLE pages; --", '^', '{}', '\\"', '\u0000', '\u0001') },
);
const query = fc.letrec((tie) => ({
  q: fc.oneof({ depthSize: 'small' }, { weight: 4, arbitrary: term }, { weight: 1, arbitrary: fc.tuple(tie('q'), fc.constantFrom(' ', ' OR ', ' AND '), tie('q')).map(([a, op, b]) => `${a}${op}${b}`) }, { weight: 1, arbitrary: fc.tuple(fc.constantFrom('(', '-(', 'NOT ('), tie('q')).map(([o, q]) => `${o}${q})`) }),
})).q;
/** well-formed queries without free text, sort or paging: they must split the pages exactly */
const KEYS_CLEAN = ['status', 'tags', 'due', 'weight', 'done', 'has'];
const VALS_CLEAN = { status: ['draft', 'review', 'done', 'draft,review'], tags: ['a', 'b'], due: ['>2026-06-01', '2026-01-01..2026-11-30'], weight: ['>4', '<=5', '3..10'], done: ['true'], has: ['status', 'due', 'tags'] };
const clean = fc.letrec((tie) => ({
  q: fc.oneof(
    { depthSize: 'small' },
    { weight: 4, arbitrary: fc.constantFrom(...KEYS_CLEAN).chain((k) => fc.tuple(fc.boolean(), fc.constantFrom(...VALS_CLEAN[k])).map(([n, v]) => `${n ? '-' : ''}${k}:${v}`)) },
    { weight: 1, arbitrary: fc.tuple(tie('q'), fc.constantFrom(' ', ' OR '), tie('q')).map(([a, op, b]) => `(${a}${op}${b})`) },
  ),
})).q;

async function open(t) {
  const root = await tmpRoot(t);
  await ws(root).writeAll(CORPUS);
  const idx = await openIndex(root, { dbPath: ':memory:' });
  t.after(() => idx.close());
  await idx.reconcile();
  return idx;
}
const found = (idx, q) => idx.search(q, { limit: 1000, prefixLast: false });
const pathsOf = (r) => new Set(r.results.map((x) => x.path));
function throwing(fn, context) {
  try {
    return fn();
  } catch (e) {
    throw new Error(`${context}: threw ${e.stack}`);
  }
}

test('tokenize and parseQuery: any text, no throw, quickly', () => {
  fc.assert(
    fc.property(fc.oneof(query, fc.string({ maxLength: 200 }), fc.string({ unit: 'binary', maxLength: 60 })), (q) => {
      const t0 = performance.now();
      throwing(() => tokenize(q), JSON.stringify(q));
      const p = throwing(() => parseQuery(q), JSON.stringify(q));
      if (!p || !Array.isArray(p.terms)) throw new Error(`no terms for ${JSON.stringify(q)}`);
      if (performance.now() - t0 > 200) throw new Error(`slow: ${JSON.stringify(q)}`);
    }),
    opts(runs * 5),
  );
  // very deep and very long
  for (const q of ['('.repeat(20000) + 'x', '-('.repeat(5000) + 'x' + ')'.repeat(5000), 'NOT '.repeat(20000) + 'x', 'a OR '.repeat(20000) + 'b', '"'.repeat(50001), 'x '.repeat(100000)]) {
    const t0 = performance.now();
    throwing(() => parseQuery(q), `${q.slice(0, 20)}… (${q.length} characters)`);
    if (performance.now() - t0 > 2000) throw new Error(`slow on ${q.slice(0, 20)}… (${Math.round(performance.now() - t0)} ms)`);
  }
});

test('search: no query fails inside SQLite or FTS5', { timeout: 10 * 60_000 }, async (t) => {
  const idx = await open(t);
  fc.assert(
    fc.property(fc.oneof({ weight: 4, arbitrary: query }, { weight: 1, arbitrary: fc.string({ maxLength: 40 }) }), fc.boolean(), (q, prefixLast) => {
      const r = throwing(() => idx.search(q, { limit: 50, prefixLast }), JSON.stringify(q));
      const inside = r.errors.filter((e) => /^search error/.test(e));
      if (inside.length) throw new Error(`${JSON.stringify(q)}: ${inside.join('; ')}`);
      for (const x of r.results) if (!(x.path in CORPUS)) throw new Error(`${JSON.stringify(q)} found ${x.path}`);
    }),
    opts(),
  );
});

test('a query and -( query ) split the pages; space is AND, OR is OR', { timeout: 10 * 60_000 }, async (t) => {
  const idx = await open(t);
  const all = pathsOf(found(idx, ''));
  if (all.size === 0) throw new Error('an empty query found nothing to compare with');
  fc.assert(
    fc.property(clean, clean, (a, b) => {
      const A = pathsOf(found(idx, a));
      const notA = pathsOf(found(idx, `-(${a})`));
      const problems = [];
      for (const p of all) if (A.has(p) === notA.has(p)) problems.push(`${p} is ${A.has(p) ? 'in both' : 'in neither'} of ${a} and -(${a})`);
      const B = pathsOf(found(idx, b));
      const AB = pathsOf(found(idx, `(${a}) (${b})`));
      const AorB = pathsOf(found(idx, `(${a}) OR (${b})`));
      for (const p of all) {
        if (AB.has(p) !== (A.has(p) && B.has(p))) problems.push(`${p}: (${a}) (${b}) is not both`);
        if (AorB.has(p) !== (A.has(p) || B.has(p))) problems.push(`${p}: (${a}) OR (${b}) is not either`);
      }
      if (problems.length) throw new Error(problems.slice(0, 5).join('\n'));
    }),
    opts(),
  );
});
