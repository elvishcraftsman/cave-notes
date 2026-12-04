# Hardening the permissions

Not part of `npm test`. Run on purpose, when working on what automations, plugins and script blocks may do:

```sh
npm run harden            # from the repository root (all hardening runs), or in apps/desktop (this one)
```

**`escalation.harden.ts`** puts a hostile plugin into a real workspace next to a plugin the person trusts and has
approved, and lets it try to get more than it was given. Everything is real except the windows and the password: the
service loading the rules from disk, the rules engine, the permission center with its approvals file, and the sandbox
(bubblewrap; the suite is skipped where `bwrap` cannot run). The routes it tries:

1. give a rule the trusted rule's id, or copy its command under its own id, to use its approval;
2. smuggle an option (`--output=…`) into the trusted plugin's approved program through a page's name;
3. take over a file of rules the trusted plugin installed, by claiming its name as owner;
4. from inside an approved program, change the workspace's rules, the app's settings or approvals, or start-up files;
5. change a script block the person runs, so their next Run runs its code;
6. forge approvals and switch the app's own setting on (the root-owned policy still says no);
7. edit the trusted plugin's rules (as sync or another program would), keeping its approval;
8. read or write files outside the workspace through symbolic links.

The pieces have their own unit tests in `test/`: `permissions.test.ts` (the decisions, the prompt budget over a month of
use, the wording), `policy.test.ts`, `sandbox.test.ts` (real attacks in the real sandbox), `script-runner.test.ts`,
`links-out.test.ts` and `scripts-text.test.ts`. Some guards are deeper than this suite can reach: links in the workspace
are never indexed, so a rule cannot even name a linked page, and the guards on reading and writing through links are
tested in `links-out.test.ts` instead.

## Not covered

- **The windows**: the question dialog (safe answer first, the risky one waking up after a second), the red messages and
  Preferences are not driven here; the decisions and words behind them are.
- **The real password dialog**: `pkexec` is replaced by a stand-in; the checks on the policy file (owned by root, not
  writable by others, not a link) are tested in `policy.test.ts`.

## The window (`harden/window/`)

These run the built app (`npm run build`) in a virtual display (`xvfb-run`), each against a fresh workspace, and drive it
through the app's `CAVE_E2E` hook. `npm run harden` runs them after the suite above; on their own:
`node harden/window/run.mjs [script]`. They are skipped where there is no `xvfb-run` or Electron binary.

**`pages.harden.cjs`** opens hostile pages, as sync, a plugin or an imported note could bring them:

- HTML in the page (scripts, `onerror`, `javascript:` links, frames, SVG, styles that cover the screen, pictures from the
  internet, Mermaid labels with HTML) runs nothing in the window, loads nothing, and never sits over the app's controls;
- an ```html block from elsewhere is drawn in its own frame without its scripts, with Run scripts; its CSS stays inside;
- once allowed, its scripts cannot read the window, reach the app's bridge, use storage or cookies, open windows, fetch,
  post a form, load a picture from outside the workspace, go to another address (or take the window there), or resize
  another block; `cave.page()` answers it;
- a block that never stops leaves the editor answering, in a process of its own;
- a block typed in the editor runs without asking, then and after the page is opened again.

**`calls.harden.cjs`** plays a window that has been taken over: every call on the lists the window may use (main process
and worker), each argument in turn given paths that lead out of the workspace (relative, absolute, through a link to a
folder or a file, encoded), wrong types and huge values — about 8,000 calls. Afterwards nothing in a folder next to the
workspace has changed, no answer holds the text of a file there, system and settings folders cannot be opened as a
workspace, programs are still off and the app still answers.

Left out on purpose, because they act on a file or folder the person names: importing a dropped file (`importFile`,
`importExternal`, `copyPageIn`), installing a plugin from a folder, the save and open dialogs, and opening a folder as a
workspace (any ordinary folder may be; the app's guard refuses the whole computer, the home folder, the system's folders and
the hidden folders of programs). A window that has been taken over could still do those, and anything else the person can
do without the password: that is why the password guards turning programs on and full access.

Found so far: duplicating a page, moving a file and importing into a page could write through a link to a folder outside the
workspace; adding a folder to keep a `.caveignore` in took any folder the window named.
