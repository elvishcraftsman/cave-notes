---
order: 1
---

# Getting started

Cave Notes is a Linux app for thinking in hierarchies. You write ordinary Markdown pages and arrange them as a tree: a page that has sub-pages gets a folder of the same name beside it (`Grace.md` and `Grace/`). Search, properties, saved queries, live views and automations sit on top of that tree, and everything you write stays in plain files you can open with any other program.

## Notes in place

Your notes are never moved into a database. The folder on disk *is* the workspace, and each page is one text file in it.

- **Any folder is a workspace.** Open it and it works; the settings live in a `.cave-notes` folder inside it. Take that folder away and the notes are exactly what they were.
- **Plain files.** Pages are Markdown with optional YAML at the top (the *properties*). Other tools, scripts and sync programs can read and write them at any time, and the app follows.
- **Nothing proprietary to carry.** The search index, version history and undo journals are rebuilt or kept in the app's own data folder, never in your workspace, so they never need syncing.

The point of this is longevity and freedom: if Cave Notes disappeared tomorrow, you would still have a tidy folder of readable files.

## What it gives you, and how the parts work together

| Part | What it does | Works with |
|---|---|---|
| **Page tree** | Shows the hierarchy; arrow keys move through it, and dragging a page reorganises it. | Moves rewrite the links that point at the page, so nothing breaks. |
| **Editor** | Shows rendered Markdown and reveals the syntax only where you are typing. | The outline and links panels on the right follow the page. |
| **Links** | `[[Page]]` and ordinary Markdown links, kept correct when pages are renamed or moved. See [Links](writing/linking.md). | Backlinks, the tree and queries all use them. |
| **Properties** | Values such as `status` or `due` in a page's header, which sub-pages can inherit. See [Properties](organizing/properties.md). | Queries filter on them and automations change them. |
| **Search and queries** | Fast full-text search with property filters; saved queries and relations. See [Queries](organizing/queries.md). | Live views inside pages show query results as tables, boards, calendars and more. |
| **Expressions** | `${…}` in a page or in a property works out a value: totals, averages, largest and smallest, and counts over the pages a query finds, dates, text. See [Formulas and expressions](organizing/formulas.md). | The result follows the pages it reads. |
| **Canvases** | A `.canvas` file (Obsidian's JSON Canvas format) is a page you arrange freely: note cards, pages, pictures and web links, with arrows and groups. **New ▸ New Canvas…** makes one. See [Canvases](writing/canvas.md). | Pan, zoom, drag and resize with the mouse; every change is one undo step. |
| **Code blocks** | Every code block has a **Copy** button; blocks marked `bash`, `sh`, `zsh` or `shell` also have **Run**. See [Code blocks](writing/code-blocks.md). | Run asks once per workspace before it runs a script. |
| **HTML** | Simple HTML is drawn in the page; an ```` ```html ```` block draws anything, with its own CSS and scripts, in a sealed frame. See [HTML in a page](writing/html.md). | A block's scripts run on their own only if you wrote it here. |
| **Templates** | Starting text for new pages and reusable blocks. See [Templates](organizing/templates.md). | Automations can create pages from them. |
| **Automations** | Rules that act when a page changes or at a set time. See [Automation](automation.md). | They use properties and queries to decide what to do. |
| **Presentations** | Put `presentation: true` in a page's properties and its `---`-separated slides can be previewed, presented and exported to PDF or HTML, with layouts chosen from what each slide holds (`presentationTheme:` chooses their look). Any other page can hold slides of its own in `::: slide` blocks. See [Presentations](exporting/presentations.md). | Slides use plain boxes, so PowerPoint and OpenDocument export can follow. |
| **Export** | Pages to Word, OpenDocument and PDF with styles you design. See [Export styles](exporting/export-styles.md). | Uses the same rendering as the editor. |

A typical flow: a project is a page; its tasks are sub-pages that inherit `status: todo` from it; a view on the project page lists open tasks as a board; moving a card changes the task's `status`; a rule archives the finished ones.

## Where to start

New to Cave Notes? Read these in order:

1. [Your first workspace](introduction/first-workspace.md) walks you from an empty folder to a page tree with a property and a live table, in about ten minutes.
2. [The window](introduction/the-window.md) names the parts of the screen, so the rest of these pages make sense.
3. [Editing a page](writing/editing.md) covers the everyday typing: headings, lists, links and the formatting menu.

After that, read the section you need:

| If you want to… | Read |
|---|---|
| write, link and format pages | [Writing](writing.md) |
| sort and track pages with properties, views and formulas | [Organizing your notes](organizing.md) |
| sync a workspace, change settings or keep folders out | [Workspaces, sync and settings](workspaces.md) |
| have Cave Notes do things for you, or add plugins | [Automations](automation.md) |
| make Word, OpenDocument or PDF files, or slides | [Exporting and presenting](exporting.md) |
| update the app, use it on Android or fix a problem | [The app](the-app.md) |
| look up a key, a reserved property or a function | [Reference](reference.md) |

**Words used here.** A page's *properties* are the values in its header (`status: done`). The YAML that holds them calls the same thing an *attribute* in a few places (`attributes:`, `backattribute`), so you will see that word too. A *query* is the line of text that picks pages (`status:todo under:$this`); a *view* shows the pages a query finds as a table, board, list, gallery or calendar.

The documentation is read-only in the app; your own pages are never touched from here.
