# Hardening the service

Not part of `npm test`. Run on purpose, when working on how the app writes to pages:

```sh
npm run harden            # here, or from the repository root (all hardening runs)
HARDEN_RUNS=20000 npm run harden
```

**`frontmatter.harden.ts`** gives `setFrontmatterValue` (what rules, views and the property editor use to change one
property) random pages: no header, an empty one, comments, `\r\n`, lists, nested maps, `...` as the end, and a `---` line
later in the page; then random changes with values that look like something else (`"true"`, `"007"`, `"a: b"`, `"---"`,
new lines, `#`, quotes, trailing spaces), nested names (`a.b`) and names in other capitals. It checks that the value reads
back exactly, that every other property and the whole body are unchanged, that `\r\n` stays `\r\n`, that no name ends up
twice in different capitals, that doing it again changes nothing, and that a header that is not YAML is refused in words.

Found so far (each is now an ordinary test in `test/frontmatter-writer.test.ts`):

- setting `status` on a page with `Status:` added a second line instead of changing the first;
- a `\r\n` page got bare `\n` inside its header;
- a page with an empty header (`---` twice) and a `---` line later was read as one long header, so it could not be changed
  (the same pattern was in the sync merge, embeds, the presentation check and the export of a page's text: fixed there too);
- removing `a.b` when there is no `a` threw;
- a value ending in spaces lost them when it was the last line of the header.

**`files.harden.ts`** does the same for the `files:` block, where files that are not notes keep their attributes
(`setFileEntryText`, `readFileEntry`): headers with and without the block, entries as maps, flow maps or empty, other files'
entries, one file listed under two of its names. The attributes read back, other files' entries, the other properties and
the body stay, and the same change again does nothing.

Found there: removing an attribute of a file the page does not list threw; an entry with nothing under it (`map.png:`)
could not take attributes; `status` beside `Status:` made a second attribute; and with one file listed under two names
(`map.png` and `Trip/map.png`), a removed attribute showed through from the other entry.

The property editor's own writer is hardened in `packages/editor/harden`.
