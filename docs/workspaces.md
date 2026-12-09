---
order: 4
---

# Workspaces, sync and settings

A **workspace** is a folder of notes that Cave Notes has opened. Its settings live in a `.cave-notes` folder inside it; everything else Cave Notes keeps (the index, version history) is in the app's own data folder, so it never needs syncing.

Any folder can be a workspace except the whole computer, your home folder itself, the system's folders and the hidden folders where programs keep settings and keys (`~/.config`, `~/.ssh` and the like): opening one of those is refused. Choose a folder inside your home folder, or on another disk. See [What protects your computer](the-app/security.md).

- [Sync, conflicts and plain files](workspaces/sync-and-conflicts.md): using a sync program, and what happens when a file changes in two places
- [Workspace settings files](workspaces/workspace-files.md): the files of `.cave-notes`, and its plugins, styles and templates folders
- [Ignoring files, folders and workspaces: `.caveignore`](workspaces/caveignore.md): keeping things out
- [Preferences](workspaces/preferences.md): every setting of the app and of a workspace
