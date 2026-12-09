# Hardening the search bar's query text

Not part of `npm test`: `npm run harden` (HARDEN_RUNS for more cases).

**`query-text.harden.ts`** checks, on random and junk text, that the search bar reads every query exactly as the index does
(`packages/core-index/src/query.js`); that `quoteValue` gives back any value exactly, inside a group or not; that removing a
chip takes out that filter and leaves every other token as it was; and that toggling a filter twice gives the text back.

Found so far (now ordinary tests in `test/ui-search.test.ts`): `quoteValue` did not escape backslashes (`a\ b` came back as
`a b`) and left `)` unquoted (which ends a token inside a group); and removing a chip squeezed the spaces inside another
filter's quotes (`title:"a  b"` became `title:"a b"`, a different search).
