# Hardening moves and renames

Not part of `npm test`. Run on purpose, when working on how links are kept right when pages move:

```sh
npm run harden            # here, or from the repository root (all hardening runs)
HARDEN_RUNS=500 npm run harden
```

(`test/integrity.test.js`, which is part of `npm test`, already moves and renames pages at random in plain pages.)

**`links.harden.js`** builds small workspaces with names that are hard to link to (`My (Page)`, `Café`, `it's`, `a&b`,
`x y`, `100%`, the same name at two levels), links in every place a page has them (headings, tables with `\|` before an
alias, quotes, footnotes, `<…>` with a title, rooted paths, `#heading`, tasks, pictures in a page's folder), links that are
not links (inline code, fenced code), and links in the header (`project: [[Plan]]`, a list of them, `defaults:` in a
`children:` block). Then one random move or rename. It checks that every link that found its page or file before finds the
same one after, in the text and in the header; that code is untouched and every file keeps the same links in the same
order and syntax; and that undo puts every byte back.

Found so far: links in the header (relations, page-valued properties, `children:` `defaults:`) were not rewritten, so
renaming a page broke every relation to it. They are now found (`findLinkers` looks in what each page holds and hands
down) and rewritten like links in the text; a new name that could change what the YAML line means (quotes, `#`, `:`,
brackets) is left as it is, with a warning.
