---
order: 7
---

# Shell commands

Rules can run programs. Because that is powerful, it is guarded.

Rules can run programs: deploy a site, create a calendar entry, call a script. Because that is powerful, it is guarded:

1. **Off until you turn it on.** Preferences → Sync and automation → Automations, "Let automations run programs". On Linux, turning it on takes your password (the system's own password dialog), and the setting is kept where only the administrator can change it, so no command, plugin or page can turn it on for you. Turning it off never needs the password. Where there is no such password dialog (Windows, macOS, Flatpak) the app asks you instead.
2. **Programs run in a sandbox.** A command can change the pages of its workspace, and nothing else of yours: the rest of the computer is read-only to it, the workspace's `.cave-notes` folder (rules and plugins) is read-only, and the app's own settings and approvals, your keyrings, SSH and GPG keys and browser profiles are hidden from it. It has the network. This needs `bwrap` (bubblewrap), which Fedora and most Linux systems have; without it every command counts as full access.
3. **You approve each command, once.** The first time a rule wants to run a command you have not allowed, you are asked, in a short question that names the plugin or rule; *Show details* shows the command exactly as written. The approval belongs to that workspace, the file the rule is in and the whole rule as written: change the rule, or copy it into another plugin, and you are asked again. A refusal is remembered too (*Forget all approvals and refusals* in Preferences clears both).
   - **A plugin you install is approved as you install it.** The install screen lists the programs it runs; installing it is the approval. If its rules change later (by sync, by another program), it asks again. An update that adds programs says so in red before you update.
   - **In the background, nothing pops up.** A rule that runs on its own (a schedule, a change) and needs your OK shows a red message instead, which is also kept in History. *Review* there asks the question; once you allow it, the rule runs.
4. **Full access takes your password.** A command that needs more than the sandbox (to install software, or change files outside the workspace) says `access: full`. It is asked about in red, and allowing it takes your password; the approval is kept with the administrator's setting. *Forget all approvals and refusals* takes it back without the password.

```yaml
- run_shell:
    argv: [flatpak, update, -y]
    access: full
```

5. **Rules cannot put values into a command line.** A page's title could contain anything, including characters a shell treats as commands, so a value is never pasted into command text. There are two safe ways to get a value to a program. With `command`, the value arrives as an environment variable that you read in the command (`"$CAVE_TITLE"`). With `argv`, you list the program and its arguments one by one, and each argument may use `${...}`; no shell is involved, so nothing in the value can be taken as a command.

   | | `command` | `argv` |
   |---|---|---|
   | Written as | One line of text | A list: program first, then arguments |
   | Runs with | `sh -c`, so pipes, `&&` and `$VARIABLES` work | The program directly, no shell |
   | Values from the rule | Only through `$CAVE_*` variables (no `${...}` in the text) | `${...}` in any item |
   | Good for | `git commit -am "Backup of $CAVE_TITLE" && git push` | `./scripts/publish.sh "${this.path}"` |

   Wrong: `command: 'echo ${this.title}'` (the `${...}` is **not** filled in, and the shell would see it as text). Right: `command: 'echo "$CAVE_TITLE"'` or `argv: [echo, "${this.title}"]`.

   In `argv` the program (the first item) is written out, never `${...}`, and a value from a page may not start with `-` where the rule did not write one: a page called `--output=x` is not handed to the program as an option.

```yaml
- run_shell:
    command: 'git commit -am "Backup of $CAVE_TITLE" && git push'
    cwd: "${this.folder}"
    timeout: 30s
- run_shell:
    argv: [./scripts/publish.sh, "${this.path}"]
```

**Writing `timeout`.** A number and a unit, with no space: `30s` (seconds), `5min` (minutes) or `1h` (hours); `timeout: 5min` is five minutes. A plain number is milliseconds (`timeout: 30000`). Anything longer than 10 minutes is cut to 10 minutes. Write minutes as `min`, not `m`: a bare `m` is refused, because it could mean minutes or months. (Months, `mo`, belong to dates and durations in [expressions](values.md) such as `this.due + "1mo"`; they make no sense as a time limit.)

```yaml
- run_shell:
    argv: [./scripts/publish.sh]
    timeout: 5min
```

Relative paths in `argv` and `command` (`./scripts/publish.sh`) start from the working folder: the workspace folder, unless `cwd` names another folder inside it.

6. **Limits.** The working folder (`cwd`, default the workspace folder) must be inside the workspace. The default time limit is 30 seconds (`timeout`, up to 10 minutes; see below for how to write it); a command that runs over is stopped together with what it started. Only a short list of ordinary environment variables is passed on (`PATH`, `HOME`, `LANG`, display and session variables), never the app's own environment.
7. **Which computer.** A rule with `run_shell` is switched off until it says where it runs, so that two computers do not both run a command by accident. Pick one: `device: desktop` (only the computer with that name, for example the one that has `git` set up), `runs: once` (any one computer: whichever gets there first), or `runs: everywhere` (every computer runs it).

`on_success:` and `on_failure:` take an action or a list; use them to record the result or notify. A failure that has an `on_failure` is handled, so the rest of the rule goes on. Inside them `${shell.code}` (the exit code, 0 means success) and `${shell.stderr}` (what the program wrote as error output) are available:

```yaml
rules:
  - id: backup
    device: desktop
    on: { schedule: "@daily" }
    do:
      - run_shell:
          command: 'git add -A && git commit -m "Backup" && git push'
          on_failure: { notify: "Backup failed (code ${shell.code}): ${shell.stderr}" }
```

To run a command by hand from a note instead, use a *Run* button on a shell [code block](../writing/code-blocks.md).

## Environment variables for commands

| Variable | Value |
|---|---|
| `CAVE_RULE` | The rule's id. |
| `CAVE_TRIGGER` | The trigger kind (`change`, `schedule`, ...). |
| `CAVE_WORKSPACE` | Absolute path of the workspace. |
| `CAVE_PAGE` | The page's path in the workspace. |
| `CAVE_FILE_PATH` | The page's absolute file path. |
| `CAVE_FOLDER` | Absolute path of the folder holding the page. |
| `CAVE_TITLE` | The page's title. |
| `CAVE_NOW`, `CAVE_TODAY` | The moment and the date. |
| `CAVE_ATTR_<NAME>` | Each single-valued property of the page, name in capitals (`CAVE_ATTR_STATUS`). |
| `CAVE_SETTING_<NAME>` | In a rule of an installed plugin: each value of its [page in Preferences](plugins/making.md#a-page-in-preferences), name in capitals (`CAVE_SETTING_FOLDER`). |
| your own | `env: { KEY: value }` in the action (values may use `${...}`). |

Inside a Flatpak, commands run inside its sandbox and see only what the sandbox allows.

---

Previous: [Examples](examples.md) · Next: [Several computers](computers.md)
