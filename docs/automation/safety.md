---
order: 10
---
# Safety nets and the background

*Part of [Automations](../automation.md).*

What stops a rule from doing harm, and how rules with a clock keep running.

## Safety nets

- **No endless loops.** Changes a rule makes count as one step deeper; a chain of rules that trigger each other stops after `max_depth`. The same rule on the same page runs at most 6 times in 10 minutes, and no more than `max_runs_per_minute` runs happen in a minute. The log says when something was stopped.
- **Saves are checked.** A rule writes through the same path as the editor: if you changed the page in the meantime, the rule's write is refused rather than overwriting you, and the page's history keeps earlier versions.
- **Deleted pages stay deleted.** After the app starts or the computer wakes up, rules wait `wake_delay` for sync to catch up before acting on anything you did not do on this computer, so they do not write to a page that has been deleted elsewhere. With `tombstones` switched on, pages you delete are remembered by id and no rule touches them again. See [Several computers](computers.md).
- **Bad rules are skipped, not fatal.** A rule with a mistake is reported (with its id and what is wrong) and the others keep working.
- **Programs and scripts are guarded.** Programs are off until you turn them on (with your password, on Linux), each new command asks you once, and commands run in a sandbox that can change the workspace's pages and nothing else of yours; full access takes your password. JavaScript runs in its own sandbox and works on one page's text and properties. A rule is known by the file it is written in: two plugins giving a rule the same id both stop, and an approval given to one plugin's rule never carries over to another's. See [Shell commands](shell.md) and [JavaScript in rules](javascript.md).
- **Nothing pops up out of nowhere.** A rule that runs on its own and needs your OK shows a red message (kept in History) and waits; *Review* asks the question. New rules that can run programs or add automations, arriving by sync or written by another program, are pointed out the same way.
- **The rest of the app.** What pages, HTML and links can do, which files the app will open and which folders can be a workspace: see [What protects your computer, and the limits](../the-app/security.md).
- **Where things are.** Rules and device files: in the workspace's `.cave-notes` folder (synced). This computer's state, approvals and log: the app's data folder (not synced).

## Running in the background

A rule with a clock (`schedule` or `at`) only runs while Cave Notes runs. Turn on Preferences → Sync and automation → Automations, "Keep running in the background" and closing the last window leaves the app running for the workspaces that have such rules (a tray icon, where your desktop shows one, opens it or quits it; opening Cave Notes again also shows a window). To have it ready after login, start it with `cave-notes --background`, for example from your desktop's startup applications: it opens the workspaces from last time without windows. When it has been closed, missed schedules and dates run once the next time it starts.


---

Previous: [Several computers](computers.md)
