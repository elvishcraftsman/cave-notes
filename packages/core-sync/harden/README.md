# Hardening the merge

Not part of `npm test`. Run on purpose, when working on how two versions of a page are merged:

```sh
npm run harden            # here, or from the repository root (all hardening runs)
HARDEN_RUNS=20000 npm run harden
```

**`merge.harden.js`** has two computers make random edits to one page (lines kept, removed, replaced, added before
others or at the end; frontmatter or none; `\n`, `\r\n` or both; accents, combining marks, emoji and wide characters;
with or without a newline at the end) and merges them. Every line is unique, so each line in the result can be traced to
where it came from. It checks:

- both computers write the same bytes, whichever side is "local";
- no line either side added is lost, and no line both kept is lost (a frontmatter clash may go to `lost`, the history);
- nothing appears that no side wrote, and a line both removed does not come back;
- conflict markers are never nested, never left open, never in the frontmatter, and their count is the count reported;
- no character is cut in half;
- edits that do not touch each other merge to exactly both edits, with no conflict;
- `textChanges` turns the old text into the new one; the stand-in base (no common version known) keeps everything;
- pages of thousands of lines merge in well under a few seconds.

A failure prints the smallest case it found and `HARDEN_SEED=… HARDEN_PATH=…` to play it again.

Found so far: both sides adding a line to the end of a page without a final newline ran the two lines together.
