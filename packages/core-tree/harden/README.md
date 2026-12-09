# Hardening `.caveignore`

Not part of `npm test`: `npm run harden` (HARDEN_RUNS for more cases).

**`caveignore.harden.js`** gives the matcher (`src/ignore.js`) random lines, paths and folder layouts, and checks that:
any text reads without throwing, and no line makes matching slow, even on long paths; one plain line ignores what
`.gitignore` would (picomatch is the reference), the path itself or a folder above it; `!/path` at the end brings a path
back and `/path` ignores it, and a name with `* ? [ {` in it, escaped with `\`, matches only itself; `skipDir` is safe (a
folder a walk leaves out has nothing wanted in it); a line switched off in Settings is the same as a line that is not
there, and `\r\n` or a BOM change nothing; the watcher's reader (sync) and the tree's (async) agree with `.caveignore` files
at several levels, and a `.caveignore` speaks only for what is below its folder.

Found so far: lines were turned into regular expressions, and some (`**a**a**a**a**c`, `**/**/**/**/x` and the like)
took minutes or longer on a long path, freezing the file watcher and the index. A `.caveignore` can arrive with a synced
workspace, so this was within anyone's reach who shares a folder with you. Lines are now matched by a small automaton whose
time grows only with the length of the path times the length of the line (`{a,b}` groups may give at most 256
alternatives; a line with more is skipped, as a line that is not valid is).
