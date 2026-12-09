# Hardening the editor

Not part of `npm test`. Run on purpose, when working on how the editor writes into a page:

```sh
npm run harden            # here, or from the repository root (all hardening runs)
HARDEN_RUNS=20000 npm run harden
```

**`attrInputs.harden.ts`** types random values into `${=this.name}` boxes (`setFrontmatterValue` in `src/attrInputs.ts`,
which edits the header's lines instead of rewriting its YAML, so comments and layout stay as written). Headers: none, empty,
comments, lists in both styles, block and folded text, nested maps, flow maps, quoted names (with a colon, `''`, `\"`),
names in other capitals, spaces before the colon. Typed values: numbers as typed (`12.50`, `007`), words YAML would read as
something else (`true`, `null`, `~`), `a: b`, `#`, `---`, quotes, line breaks, tabs, emoji. It checks that the header still
reads as YAML with no name twice, that the value reads back as typed (in the box, and as data for the index), that every
other property and the body are unchanged, and that typing the same again does nothing. It also checks that only
`=this.name` and `=this["name"]` become inputs.

Found so far: a quoted name holding a colon (`"a:b": 5`) was not found again, so the next value was added as a second line
(now an ordinary test in `test/attrInputs.test.ts`).
