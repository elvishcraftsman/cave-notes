---
order: 6
---

# Code blocks

A code block is text between two lines of three backticks:

````
```bash
echo "Hello from $CAVE_TITLE"
```
````

Typing the third backtick of the opening line adds the closing one under it, with the cursor left after the backticks for the language's name. Each backtick more that you type on the opening line (four, to write about code that has three) is added to the closing line too.

## In a list

A code block, a [diagram](diagrams.md) or a database view can be part of a list item, so the list goes on after it (the numbers carry on, and a nested list stays nested). It only has to be indented as far as the item's text:

`````
1. Install it:
   ```bash
   sudo apt install pandoc
   ```
2. Then draw what happens next:

   ```mermaid
   flowchart LR
     A --> B
   ```
3. And on.
`````

The editor does this for you:

- **Inserting** a code block, diagram or view (the formatting menu, the slash menu, **Ctrl+Alt+V**) with the cursor in a list item puts it in the item, indented to its text. On an empty item (`3. `) it becomes that item's first block, right after the number.
- **Typing** three backticks on an indented line in a list item, or right after an item's number, adds the closing line too, even when the next line is the next item.
- **Pasting** a code block or diagram into a list item (on a blank line in it, after its text, or on an empty item) indents it to the item's text, with its fences lined up with its lines, however it was indented where it was copied from.
- A block that sits **just under an item but is not in it** (its fence not indented as far as the item's text) moves into the item, all of it, with **Tab** on its opening fence. A list right after it with another kind of marker (`a.` after `8.`) was under the item too, and goes in with it; the next item of the item's own list (`9.`) stays where it is.
- The **code block** button on an item's text puts the fence around the text, inside the item.
- **Tab** and **Shift+Tab** in the text of a block indent and outdent its lines, not the item (Shift+Tab stops at the block's own indent, so a line never leaves the item). On the opening line of the block, or on the item's text, they move the whole item as usual.
- A drawn diagram or view lines up with the item's text, and changing a view's settings keeps every line of it indented in the item.

Exports (PDF, Word and OpenDocument) keep the block in its item too.

## Copy

Every code block has a **Copy** button at its top right corner. It copies the code only, without the lines of backticks. A block that is indented by four spaces instead of fenced is copied without those four spaces. The button stays in place when a wide line scrolls sideways. The built-in documentation has the buttons too, so you can copy any example from it.

## Run

A block whose first word after the backticks is `bash`, `sh`, `zsh` or `shell` also has a **Run** button. A block marked `html` is drawn instead of shown as code: see [HTML in a page](html.md). Other languages (`python`, `yaml`, ...) only have Copy: to run one of those, write a shell block that calls it, for example `python3 script.py`.

| Marked as | Run with |
|---|---|
| `bash` | `bash` |
| `zsh` | `zsh` |
| `sh`, `shell` | `sh` |

**The first time you press Run in a workspace**, Cave Notes asks "Run scripts from this workspace?". The answer is kept in the app's data folder, never in the workspace, so a workspace cannot answer for itself. After that, Run asks nothing for scripts you wrote or ran yourself. A script counts as **written by you** when you typed or pasted it in the editor and the page was saved; a block that came from elsewhere does not become yours because you saved the page for some other change (editing the block itself does make it yours, so read it first). Run asks again only about a block that **changed since you last ran it, by something other than you** (sync, another program, an automation): "This script changed since you last ran it." **Preferences → Sync and automation → Forget all approvals and refusals** makes it ask again from the start, also about the scripts you wrote.

**Scripts run in a sandbox.** A script can change the pages of its workspace, and nothing else of yours: the rest of the computer is read-only to it, the workspace's `.cave-notes` folder is read-only, and the app's settings, your keyrings, SSH and GPG keys and browser profiles are hidden. It has the network. A script that uses `sudo` (or `su`, `pkexec`, `doas`) runs with **full access** instead, since `sudo` cannot work in a sandbox: it is shown in red the first time, and asks for your password itself. Without `bwrap` (bubblewrap) on the computer there is no sandbox, and Run asks before giving a new script full access.

While a script runs, the button says **Stop**. When it ends, a small panel under the buttons shows what it printed and how it ended: *Finished*, *Finished with exit code 3*, *Stopped*, or *It ran too long and was stopped* (the limit is 10 minutes). Close the panel with ×. Only the first 16 KB of output is kept.

### Shell blocks open a terminal

A shell block (`sh`, `bash`, `zsh` or `shell`) opens **in a terminal window** when you press Run (the button says **Run in terminal**). That way scripts can ask for a password (`sudo`, `su`, `pkexec`, `doas`), show progress, and be answered when they ask a question. To run a block quietly instead, with its output in the panel under the block, write `no-terminal` after the language:

````
```bash no-terminal
df -h /
```
````

A script that uses `sudo`, `su`, `pkexec` or `doas` still opens a terminal even then, because it would have nowhere to ask for the password. (`terminal` after the language is still accepted, and means the same as writing nothing.)

Cave Notes tries `ptyxis`, `gnome-terminal`, `kgx`, `konsole`, `xfce4-terminal` and a few others, in that order; set the environment variable `CAVE_TERMINAL` (for example `CAVE_TERMINAL=foot`) to prefer another. The window waits for Enter when the script ends so you can read the output, and it removes its temporary files. The same approvals as for Run apply, and the script runs in the same sandbox (the terminal itself is outside it). Output of a script that opened in a terminal is not captured: the panel only says it was opened in a terminal. Automations never open terminals and have no way to type a password, so a `sudo` command in a `shell:` action will not work unattended.

### Where the script runs

- In the **folder of the page** that holds the block. A page `Projects/Garden.md` runs its scripts in `Projects/`, so `ls` lists the files beside it and `./build.sh` finds a script placed there.
- With a short list of ordinary environment variables (`PATH`, `HOME`, `LANG`, ...), never the app's own environment, plus these, which a script can use as `"$CAVE_TITLE"`:

| Variable | Value | Example |
|---|---|---|
| `CAVE_WORKSPACE` | Absolute path of the workspace | `/home/lynn/Notes` |
| `CAVE_PAGE` | The page's path in the workspace | `Projects/Garden.md` |
| `CAVE_FILE` | The page's absolute file path | `/home/lynn/Notes/Projects/Garden.md` |
| `CAVE_FOLDER` | The folder the script runs in | `/home/lynn/Notes/Projects` |
| `CAVE_TITLE` | The page's file name without its extension | `Garden` |

- The page is saved first, so a script that reads `$CAVE_FILE` sees what you just typed.
- Run is not offered in the built-in documentation: copy the example instead.
- Inside a Flatpak, scripts run inside its sandbox and see only what the sandbox allows.

Run is for scripts you start by hand. To run a command when something happens in your notes, use an [automation](../automation.md); to start an automation from a button, see [Buttons that run a rule](../automation/triggers/buttons.md#buttons-that-run-a-rule).
