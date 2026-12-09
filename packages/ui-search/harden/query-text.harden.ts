/**
 * The search bar's own reading of the query (chips, removing a chip, toggling a filter, quoting a value). It must read
 * every text exactly as the index does (core-index/src/query.js), or a chip would show one thing and search another.
 * Not part of `npm test`: `npm run harden`.
 */
import { expect, test } from 'vitest';
import fc from 'fast-check';
import { tokenize as coreTokenize } from '@cave-notes/core-index/query';
import { chips, quoteValue, removeChip, toggleToken, tokenize } from '../src/query-text';

const runs = Number(process.env.HARDEN_RUNS) || 5000;
const opts = { numRuns: runs, ...(process.env.HARDEN_SEED ? { seed: Number(process.env.HARDEN_SEED), path: process.env.HARDEN_PATH } : {}) };
const PIECES = ['status:', 'tags:', 'sort:', '-', '(', ')', '-(', '"', '\\', ' ', '  ', 'OR', 'AND', 'NOT', 'a', 'b c', ',', ':', 'x:y', '..', '>', '🙂', '\t', '\n', 'é'];
const text = fc.oneof(fc.array(fc.constantFrom(...PIECES), { maxLength: 14 }).map((a) => a.join('')), fc.string({ maxLength: 40 }), fc.string({ unit: 'binary', maxLength: 30 }));
const shape = (t: { raw: string; negated: boolean; key: string | null; value: string; quoted: boolean; punct?: string; kw?: string }) => ({ raw: t.raw, negated: t.negated, key: t.key, value: t.value, quoted: t.quoted, punct: t.punct, kw: t.kw });

test('the search bar reads every text as the index does', () => {
  fc.assert(
    fc.property(text, (q) => {
      expect(tokenize(q).map(shape)).toEqual(coreTokenize(q).map(shape));
      for (const t of tokenize(q)) expect(q.slice(t.start, t.end)).toBe(t.raw);
    }),
    opts,
  );
});

test('quoteValue: any value comes back exactly, inside a group or not', () => {
  fc.assert(
    fc.property(fc.oneof(fc.string({ minLength: 1, maxLength: 20 }), fc.array(fc.constantFrom('a', ' ', '"', '\\', ',', '(', ')', ':', '-', 'OR'), { minLength: 1, maxLength: 8 }).map((a) => a.join(''))), fc.boolean(), (v, grouped) => {
      if (v.trim() === '' && !/["\\]/.test(v)) return; // nothing to search for
      const q = grouped ? `(status:${quoteValue(v)})` : `status:${quoteValue(v)}`;
      const toks = coreTokenize(q).filter((t: { punct?: string }) => !t.punct);
      if (toks.length !== 1 || toks[0].key !== 'status' || toks[0].value !== v) throw new Error(`${JSON.stringify(v)} -> ${q} -> ${JSON.stringify(toks.map(shape))}`);
    }),
    opts,
  );
});

test('removing a chip takes out that filter and leaves the rest; toggling twice gives the text back', () => {
  fc.assert(
    fc.property(text, fc.constantFrom('status:draft', 'tags:"two words"', '-is:file', 'sort:-due'), (q, token) => {
      for (const c of chips(q)) {
        const before = tokenize(q).map((t) => t.raw);
        const after = tokenize(removeChip(q, c)).map((t) => t.raw);
        const i = tokenize(q).findIndex((t) => t.start === c.start);
        const want = [...before.slice(0, i), ...before.slice(i + 1)];
        if (JSON.stringify(after) !== JSON.stringify(want)) throw new Error(`removing ${c.raw} from ${JSON.stringify(q)}: ${JSON.stringify(after)}, not ${JSON.stringify(want)}`);
      }
      if (!tokenize(q).some((t) => t.raw === token) && !/["\\]/.test(q)) {
        const twice = toggleToken(toggleToken(q, token), token);
        if (tokenize(twice).map((t) => t.raw).join(' ') !== tokenize(q).map((t) => t.raw).join(' ')) throw new Error(`toggling ${token} twice in ${JSON.stringify(q)} gave ${JSON.stringify(twice)}`);
      }
    }),
    opts,
  );
});
