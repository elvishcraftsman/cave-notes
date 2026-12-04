---
order: 1
---

# Introduction to Cave Notes

Cave Notes is a Linux app for thinking in hierarchies. You write ordinary Markdown pages and arrange them as a tree: a page that has sub-pages gets a folder of the same name beside it (`Grace.md` and `Grace/`). Search, attributes, saved queries, live views and automations sit on top of that tree, and everything you write stays in plain files you can open with any other program.

## Notes in place

Your notes are never moved into a database. The folder on disk *is* the workspace, and each page is one text file in it.

- **Any folder is a workspace.** Open it and it works; the settings live in a `.cave-notes` folder inside it. Take that folder away and the notes are exactly what they were.
- **Plain files.** Pages are Markdown with optional YAML at the top (the *attributes*). Other tools, scripts and sync programs can read and write them at any time, and the app follows.
- **Nothing proprietary to carry.** The search index, version history and undo journals are rebuilt or kept in the app's own data folder, never in your workspace, so they never need syncing.

The point of this is longevity and freedom: if Cave Notes disappeared tomorrow, you would still have a tidy folder of readable files.

## What it gives you, and how the parts work together

| Part | What it does | Works with |
|---|---|---|
| **Page tree** | Shows the hierarchy; arrow keys move through it, and dragging a page reorganises it. | Moves rewrite the links that point at the page, so nothing breaks. |
| **Editor** | Shows rendered Markdown and reveals the syntax only where you are typing. | The outline and links panels on the right follow the page. |
| **Links** | `[[Page]]` and ordinary Markdown links, kept correct when pages are renamed or moved. See [Links](writing/linking.md). | Backlinks, the tree and queries all use them. |
| **Attributes** | Values such as `status` or `due` in a page's header, which sub-pages can inherit. See [Attributes](organizing/attributes.md). | Queries filter on them and automations change them. |
| **Search and queries** | Fast full-text search with attribute filters; saved queries and relations. See [Queries](organizing/queries.md). | Live views inside pages show query results as tables, boards, calendars and more. |
| **Expressions** | `${…}` in a page or in an attribute works out a value: totals, averages, largest and smallest, and counts over the pages a query finds, dates, text. See [Expressions and formulas](organizing/expressions.md). | The result follows the pages it reads. |
| **Canvases** | A `.canvas` file (Obsidian's JSON Canvas format) is a page you arrange freely: note cards, pages, pictures and web links, with arrows and groups. **New ▸ New Canvas…** makes one. See [Canvases](writing/canvas.md). | Pan, zoom, drag and resize with the mouse; every change is one undo step. |
| **Code blocks** | Every code block has a **Copy** button; blocks marked `bash`, `sh`, `zsh` or `shell` also have **Run**. See [Code blocks](writing/code-blocks.md). | Run asks once per workspace before it runs a script. |
| **HTML** | Simple HTML is drawn in the page; an ```` ```html ```` block draws anything, with its own CSS and scripts, in a sealed frame. See [HTML in a page](writing/html.md). | A block's scripts run on their own only if you wrote it here. |
| **Templates** | Starting text for new pages and reusable blocks. See [Templates](organizing/templates.md). | Automations can create pages from them. |
| **Automations** | Rules that act when a page changes or at a set time. See [Automation](automation.md). | They use attributes and queries to decide what to do. |
| **Presentations** | Put `presentation: true` in a page's attributes and its `---`-separated slides can be previewed, presented and exported to PDF or HTML, with layouts chosen from what each slide holds (`presentationTheme:` chooses their look). Any other page can hold slides of its own in `::: slide` blocks. See [Presentations](exporting/presentations.md). | Slides use plain boxes, so PowerPoint and OpenDocument export can follow. |
| **Export** | Pages to Word, OpenDocument and PDF with styles you design. See [Export styles](exporting/export-styles.md). | Uses the same rendering as the editor. |

A typical flow: a project is a page; its tasks are sub-pages that inherit `status: todo` from it; a view on the project page lists open tasks as a board; moving a card changes the task's `status`; a rule archives the finished ones.

## Drawbacks of keeping notes in place, and how they are handled

Plain files in a folder are simple, but they bring real risks. Cave Notes is built to reduce each of them.

- **Other programs can change a file while you have it open.** The open page follows its file. If both sides changed, the two versions are merged word by word against the text they both grew from, and where both rewrote the same words both are kept between conflict markers, which the editor shows as two boxes (**Version A** and **Version B**) that you can edit like the rest of the page, with **Keep A**, **Keep B** and **Keep Both** in the corner of the first. The markers are ordinary lines in the file (`<<<<<<< conflict: both versions kept`, `=======`, `>>>>>>> end of conflict`), so other programs see them as text. Nothing you typed is thrown away.
- **Sync tools make conflict copies.** Copies such as `Name.sync-conflict-…md` are hidden from the tree, and the app offers to merge them into the page and delete them. A copy is deleted only after the merged page is safely written, and its text stays in the history.
- **Files can be moved or deleted behind your back.** A page that moves on disk stays open at its new place; one that is deleted asks whether to keep it. Either way the text goes into the version history first.
- **Renaming a page can break links.** Moves and renames show a preview of every link they will change, write a journal first, edit files by writing a temporary file and renaming it, and put everything back if any step fails. **Undo Last Move or Rename** (the folder-with-an-arrow button in the row of icons at the top of the main menu) reverses a finished one.
- **Mistakes in a page.** The **History** button lists the undo and redo steps, and below them the recent messages and automation runs, newest first (the ⋯ on a run turns its rule off, hides its messages or opens the log). **Page History** keeps recent versions of pages you use, kept on this computer only, and restores one as an ordinary edit you can undo.
- **Deleting a page by mistake.** On Linux, deleting a page (and its sub-pages) moves it to the system trash at once and says so, with an **Undo** button that puts it back where it was, links and all, and opens it again. Where the system trash cannot be restored from by a program (macOS, Windows), Cave Notes asks first, as before. Either way the trash is the system’s own, so a page can also be restored from the file manager.
- **A workspace can be huge.** The index is built in the background and the app stays usable while it runs; search and views use it once it is ready.
- **Several computers can run the same automations.** They take turns and check before acting, so each change is made once.
- **Rules that run programs are dangerous.** Shell commands are off until you switch them on (with your password, on Linux), each command is approved before it runs, and commands run in a sandbox that can change the workspace's pages and nothing else.
- **A page can come from anyone.** Pages arrive by sync, from plugins and from other programs. HTML in them is drawn only as plain formatting, an ```` ```html ```` block runs in a sealed frame and runs its scripts only once you allow them, links to programs are not opened, and nothing is read or written through a link that leads outside the workspace. See [What protects your computer, and the limits](the-app/security.md).
- **Something goes wrong.** Every step of a move, and everything slow or failing in the app, is written to a log that never contains your note text. See [Troubleshooting](the-app/troubleshooting.md).

What is left over: Cave Notes only understands the files it can read, so a page with a broken header is shown as it is and flagged, not repaired; and attributes and queries are features of this app, so another program will see them as plain text at the top of the page.

## Where to start

Open the **Shortcuts** page for keys and [Preferences](workspaces/preferences.md) for the settings, then [Attributes](organizing/attributes.md) and [Queries](organizing/queries.md) for the features that make the tree more than a folder. This documentation is read only; your own pages are never touched from here.
