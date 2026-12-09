# Hardening the automation engine

Slow, random tests that look for bugs the ordinary tests do not think of. They are **not** part of `npm test` (that runs
`test/*.test.js` only); run them on purpose when working on automations:

```sh
npm run harden                      # from the repository root, or in packages/core-automation
npm run harden:zones                # the same in three time zones (New York, Auckland, UTC): date bugs hide in DST
HARDEN_RUNS=2000 npm run harden     # more cases (slower, finds rarer bugs)
```

Each test tries hundreds or thousands of random cases. When one fails, [fast-check](https://fast-check.dev) shrinks it
to the smallest case that still fails and prints it, with the problem and the command that plays exactly that case again:

```
Play it again: HARDEN_SEED=853160243 HARDEN_PATH="56:3:4:3" npm run harden
Smallest case: [{"rules":["pingA","pingB"],"devices":2,"tombstones":false},[{"t":"edit","prop":"a",...}]]
```

A failure is either a bug in the engine or a check here that is stricter than the engine means to be; either way, the
case printed is the place to start. When the fix is in, turn the case into an ordinary test in `test/`, so it stays fixed.
`HARDEN_EXCLUDE=pingB,touch` leaves rules out of the random pool, to look past one known failure for others.
`HARDEN_STRICT=1` also counts, in `sync.harden.js`, a schedule or date run twice when the second run only writes the same
value again and repeats a notification (see "Known limits" below).

## What is in here

**`scenarios.harden.js`** plays random scenarios in a pretend world (`sim.js`): one or two computers running the engine
on one synced workspace, a random set of rules (`RULES` in sim.js), and a person editing, ticking and unticking, deleting
(in the app or outside it), moving and creating pages, other programs writing to the folder, deleted pages coming back
by sync, computers awake or asleep for minutes to days, restarts and reloads of the rules. After every step it checks:

- a rule changes only the properties it names, and moves pages only where it says; it never changes a page's text,
  creates a page out of nothing or makes one disappear;
- no engine call throws;
- a page deleted on purpose (tombstones) is never written to by a rule again, on any computer;
- no rule run is left waiting past its time;
- rules that set each other off stop after `max_depth`, counted over every computer together;
- no rule acts on one page more than 6 times in 10 minutes;
- a schedule or a date is acted on once, on one computer, through restarts and sleep;
- after 40 quiet minutes the rules have stopped; the daily 6:00 schedule has reached every open task;
- the saved state stays small;
- the same scenario played twice ends the same way (nothing depends on the real clock or on chance).

**`sync.harden.js`** plays scenarios in a second world (`sync-sim.js`) where each computer has its own copy of the
workspace and changes (pages and the `.cave-notes/devices` files alike) take seconds to arrive, a deletion loses against
a later edit made elsewhere, and a computer can sleep while the other works on, catching up gradually when it wakes. It
checks that a computer that knows of another one acts on nothing but its person's own edits for `wake_delay` after
waking; that a schedule, a due date or a new page's id is acted on once; that `add_days` moves a date once per snooze;
that no rule writes to a page whose tombstone the computer has received; and that both copies end the same.

**`sandbox.harden.js`** attacks the JavaScript sandbox: known ways out of a `vm` context (constructor chains, `eval`,
stack-trace call sites, `caller`, dynamic import, WebAssembly), scripts that never end, eat memory or answer with
cycles, getters and huge values, and random prototype and constructor chains looking for a way to make code from
text. Every attack must come back as an ordinary answer in time, with nothing on this side reached or changed.

**`actions.harden.js`** gives the actions that change text random Markdown pages (frontmatter or not, `\r\n` or `\n`,
nested tasks, tasks and headings inside code blocks): `append_to_page` and `copy_tasks` change only what they say,
keep the frontmatter and line endings, never write into a code block or take from one, and find their work done when
run again. Hostile answers from `run_js` must not pollute anything; hostile page values must reach `run_shell` only as
environment variables, with the command line exactly as written and `argv` keeping its shape.

**`plugins.harden.js`** starts rules by hand. `runPlugin` gets random text, selections, cursors and hostile answers: it
never throws or writes to the workspace, a failure gives the text back unchanged, `heading_shift` never touches a fenced
code block, and a tidy run twice changes nothing the second time. `runButton` refuses what it must and otherwise changes
only the properties the rule names. `update_pages` gets page values chosen to break its query (`Acme" -kind:person`,
`x OR kind:person`, `a,b`, `>0`, `$this`, empty): it touches exactly the pages they name, at most `limit`, never the page
that started it, and finds nothing to do the second time; `renderQuery` is checked against the real query parser.

**`parsing.harden.js`** fuzzes what a person types: any rules file is read into rules or reported mistakes without
an exception; any expression, template or schedule gives a value or a mistake in words (a plain `Error`), never a
`TypeError` or a hang; every function of the expression language is called with odd arguments; dates and durations
add up.

Found so far (`plugins.harden.js`): `heading_shift` changed `#` comment lines in code blocks; a page's value put into
`update_pages`' query could add terms, negate, widen with commas or `OR`, become `$this`, or (empty) match everything.

## Known limits

**Turns between computers are timing, not agreement.** Each computer counts its turn from the moment it notices
something, and two computers can notice the same thing a turn apart: one wrote the date and saw it a minute before the
other, or one came out of its wait for sync just then. Then both act at the same moment and neither sees the other's
record in time. The actions are written so that a second run does no harm (the same value is written again), but a
notification shows twice. `sync.harden.js` finds this in about one scenario in a thousand or two with `HARDEN_STRICT=1`.
Closing it would need a claim-then-act exchange through the device files (claim, wait for sync, act only if no computer
earlier in order has claimed it), at the cost of a slower first action.

## Not covered yet

- **The service layer** (`packages/service/src/automation.ts`): the real file watcher and the app's own frontmatter
  writer (these runs use the test host in `test/helpers.js`). What rules may do through the service, and the host side of
  programs (approval, sandbox), is hardened in `apps/desktop/harden` (see its README).
- **Moves between computers.** `sync-sim.js` leaves out the `archive` rule: a move reaches the other computer as a
  deletion and a new page, which it does not pair up.
