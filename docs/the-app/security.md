---
order: 6
---

# What protects your computer, and the limits

*Part of [The app](../the-app.md).*

A workspace holds files that did not all come from you: pages that arrive by sync from another computer, plugins, pages that
rules write, notes imported from elsewhere. Cave Notes treats everything in a workspace as something that could have been
written to do harm, and keeps it from reaching the rest of your computer. This page puts the protections in one place, and
says plainly what they do not cover.

## What a page can do when you open it

- **HTML in a page** is drawn only as plain formatting: no scripts, no event handlers, no forms or frames, no pictures from the
  internet, and no styles that could place it over the app's own buttons or menus. See [HTML in a page](../writing/html.md).
- **An ```` ```html ```` block** is drawn in a sealed frame, with an address of its own that matches nothing in the app. It
  cannot reach the app, the window around it, your other pages, your files or the internet, cannot go to another address and
  cannot open windows. Its scripts run on their own only in a block you wrote in this app; any other block waits for
  **Run scripts**. A block that never stops running slows only itself: each frame runs in a process of its own.
- **Links and pictures** go nowhere but the web, an email address, or a file of the workspace. A `javascript:` or `data:` link
  does nothing.
- **Pictures** are shown only from inside the open workspace; an address that tries to climb out of it (`../../`) shows
  nothing.

## What the app will open for you

- **Files open in their own program** only when they are in an open workspace, in the app's own folders, or are a file you
  just exported. Cave Notes **never opens a program or a launcher**: a file that can be run (one marked as executable, or a
  `.desktop`, `.AppImage`, `.sh`, `.exe` and the like) is refused with "Cave Notes does not open programs. Open it from your file
  manager if you trust it." A page or a plugin could leave such a file in a workspace, and opening it would run it outside every
  rule of the app.
- **Some folders are never a workspace**, however they are opened: the whole computer (`/`), your home folder itself, the
  system's folders (`/etc`, `/usr` and so on), and the hidden folders where programs keep their settings, start-up files and
  keys (`~/.config`, `~/.local`, `~/.ssh`, `~/.gnupg` and others). Opening one of those would let pages, sync and rules write
  start-up files or keys. Any folder inside your home folder, or on another disk, is fine (on Fedora Silverblue, where your home
  folder is really under `/var/home`, that counts as your home folder). The app's own configuration and documentation folders
  are the exception the app makes for itself.
- **A link in the workspace that leads outside it** (a symbolic link, brought by sync or made by another program) is never
  followed: pages behind it are neither read nor written, and nothing is duplicated, moved or imported through it.

## Programs, scripts and rules

- **Programs are off** until you turn them on, which takes your password on Linux. Each new command asks once; commands and
  script blocks run in a sandbox that can change the workspace's pages and nothing else of yours. Full access takes your
  password. See [Shell commands](../automation/shell.md), [Code blocks ▸ Run](../writing/code-blocks.md#run) and
  [Safety nets](../automation/safety.md).
- **JavaScript in rules** runs in its own sandbox and works on one page's text and properties. See
  [JavaScript in rules](../automation/javascript.md).
- **Approvals are kept on this computer**, in the app's data folder, never in the workspace, so a workspace cannot approve
  anything for itself. **Preferences → Sync and automation → Forget all approvals and refusals** forgets every approval: of
  commands, of script blocks, and of ```` ```html ```` blocks whose scripts you allowed or wrote.

## The window itself

The window is the part of the app that shows pages. Only the window's own page may ask the rest of the app for anything: a
frame inside it (an ```` ```html ```` block, an export preview) has no way to ask at all, and the app refuses a request that
does not come from the window's page.

## Sync

When two computers change a page at the same time, the two versions are merged: nothing either side wrote is lost, both
computers end up with the same text, and where both rewrote the same words both versions are kept between conflict markers. See
[Drawbacks of keeping notes in place](../introduction.md#drawbacks-of-keeping-notes-in-place-and-how-they-are-handled).

## The limits

These are what the protections above do **not** cover.

- **Whatever you could do yourself without your password, a page that managed to take over the window could do too.** The
  protections above are built so that no page can take it over; but if one ever did, it could edit your pages, open any ordinary
  folder as a workspace, import a file it names, approve a plugin's commands (which still run in the sandbox), or answer a
  question the app asks. It could not turn programs on, give full access, or open a system or settings folder as a workspace:
  those take your password or are refused outright.
- **What you allow is allowed.** Pressing **Run scripts** on an ```` ```html ```` block, approving a command, or giving full
  access is your decision; the app only makes sure the question reaches you and is short. A script you allow still cannot leave
  its frame or sandbox, unless you gave it full access.
- **"You wrote it" means you typed it in this app.** A block counts as yours when you typed or pasted it in the editor and saved
  the page. Editing a block that came from elsewhere makes it yours, so read it first.
- **Scripts with full access** (`sudo`, or a command you gave full access) can do anything your account can.
- **Without bubblewrap (`bwrap`)** there is no sandbox for commands and scripts: Run asks before giving a new script full access
  instead. Without `pkexec` (in a Flatpak, or on another system) turning programs on asks in the app instead of taking your
  password.
- **On Android**, ```` ```html ```` blocks are drawn with their HTML and CSS but never run their scripts, and programs and script
  blocks do not run at all.
- **Exports** (Word, OpenDocument, PDF) show the text of HTML without its formatting, and an ```` ```html ```` block as code.
- **The app cannot protect files you open yourself** from the file manager, or programs you run yourself.
