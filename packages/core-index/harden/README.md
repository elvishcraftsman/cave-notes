# Hardening the query language

Not part of `npm test`. Run on purpose, when working on queries:

```sh
npm run harden            # here, or from the repository root (all hardening runs)
HARDEN_RUNS=5000 npm run harden
```

**`query.harden.js`** builds queries from the language's own pieces and from junk (unbalanced brackets and quotes, FTS5
syntax like `NEAR(`, `*`, `^`, SQL quotes, NUL, emoji, very deep nesting, very long text) and checks that
`tokenize` and `parseQuery` never throw and finish quickly; that a search never fails inside SQLite or FTS5 (a bad query gets
a message or no results, never `search error:`); that a query and `-( query )` split the pages between them exactly; and
that a space finds what both sides find and `OR` what either finds.

Found so far (now ordinary tests in `test/query.test.js`): a NUL in the text made FTS5 fail ("unterminated string"), and
brackets or `NOT`s nested thousands deep overflowed the stack. Brackets past 64 levels are now read as if they were not there,
and a run of `NOT`s counts as one or none.

The search bar's own reading of queries (chips, quoting) is hardened in `packages/ui-search/harden`: it must agree with this
one on every text.
