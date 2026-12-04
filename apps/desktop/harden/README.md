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
