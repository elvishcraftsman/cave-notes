---
order: 1
---

# Keyboard shortcuts

In the app: the main menu's **Help** (or `Ctrl+/`, or `F1`) → **Keyboard shortcuts**. On macOS read Ctrl as Cmd where the system uses it.

## Windows and tabs

| Keys | What it does |
|---|---|
| `Ctrl+N` | New page |
| `Ctrl+Shift+N` | New window |
| `Ctrl+O` | Open a folder |
| `Ctrl+T` | New tab (a copy of this one) |
| `Ctrl+W` | Close the tab |
| `Ctrl+Tab / Ctrl+Shift+Tab` | Next / previous tab, in tab order |
| `Ctrl+PageDown / Ctrl+PageUp` | Next / previous tab, in tab order |
| `Alt+1 … Alt+8 / Alt+9` | Go to the first … eighth tab / the last tab, in tab order, as in a browser |
| `Alt+W` | Switch to the tab you used before this one; keep Alt down and press W again to go further back (Shift+Alt+W goes the other way) |
| `Alt+Left / Alt+Right` | Back / forward in this tab (right-click the Back or Forward button for the list of pages, to go to one or open them in new tabs) |
| `Ctrl+,` | Preferences |
| `Ctrl+/` | This list of shortcuts |
| `F1` | Help (documentation, shortcuts, logs, about) |

## Moving around

| Keys | What it does |
|---|---|
| `F6` | Move the keyboard between the page tree and the editor |
| `F9 / Shift+F9` | Show or hide the page sidebar / the outline sidebar |
| `F12 / Ctrl+Shift+I` | Show or hide the developer tools (only when developer mode is on in Preferences → Developer) |
| `Ctrl+Shift+F` | Search all pages |
| `F2` | Rename the open page (in the tree: the selected one) |

## Page tree

| Keys | What it does |
|---|---|
| `Up / Down` | Select the previous / next page (and open it) |
| `Right` | Expand, or go to the first sub-page |
| `Left` | Collapse, or go to the parent |
| `Home / End` | Select the first / last page |
| `Enter` | Move to the editor |
| `F2` | Rename the page |
| `Delete` | Delete the page (asks first) |
| `Any letter` | Open the tree's find box with that letter: matching pages light up, Up / Down move between them without opening, Enter opens the current one, Esc closes the box |

## Editor

| Keys | What it does |
|---|---|
| `Ctrl+S` | Save now |
| `Ctrl+Z` | Undo |
| `Ctrl+Shift+Z / Ctrl+Y` | Redo |
| `Alt+Z` | Wrap or unwrap long lines in code blocks and plain-text files; on a page shown as its Markdown source, the source's long lines (a setting of its own) |
| `Ctrl+F` | Find in this page (wherever the keyboard is, not only in the editor) |
| `Ctrl+H` | Find and replace |
| `F3 / Ctrl+G` | Next match (Shift for the previous one) |
| `Ctrl+B / Ctrl+I / Ctrl+E` | Bold / italic / code |
| `Ctrl+Shift+X` | Strike-through |
| `Ctrl+. / Ctrl+Shift+.` | Superscript / subscript |
| `Ctrl+K` | Insert a link |
| `Ctrl+Alt+V` | Insert a database view |
| `Ctrl+Alt+F` | Insert a footnote: a reference after the cursor or selection and the note itself at the end of the page, with the cursor in it. The selection toolbar has the same button (**Insert footnote**) |
| `Ctrl+Alt+M` | Comment: highlights the selected text and adds a comment to it, with the cursor in the comment (with nothing selected, a comment at the cursor). With the cursor in a highlight or comment already, takes it away. See [Highlights and comments](../writing/comments.md) |
| `Tab / Shift+Tab` | Indent / outdent a list item |
| `Enter` at the start of a list item's text | Leaves an empty item and moves the text down to the next one, at the same level (also in `I.` / `A.` / `1.` lists) |
| `[[` and a name | Suggests pages. When no page has that name, the last choice is **Create page “name”**: the link stays as typed, the page is made under this page and opened |
| `<!--` | Closes itself with ` -->` |
| `{>>` / `{==` | A comment / highlight closes itself with `<<}` / `==}` (see [Highlights and comments](../writing/comments.md)) |
| ```` ``` ```` | Adds the closing fence under the line, also on an indented line in a list item or right after an item's number (see [Code blocks ▸ In a list](../writing/code-blocks.md#in-a-list)) |
| `Alt+Up / Alt+Down` | Move a list item up / down |
| `Ctrl+Click` | Open the link under the pointer |

**Moving list items.** `Alt+Up` and `Alt+Down` move an item with its sub-items. At the first or last place of its level it moves on past the next line, taking the level of the items it passes, so it is never glued onto the item above it and never takes another item along

## Settings boxes (YAML)

| Keys | What it does |
|---|---|
| `Tab / Shift+Tab` | Indent / outdent the lines selected |
| `Esc, then Tab` | Leave the box instead of indenting |

## View

| Keys | What it does |
|---|---|
| `Ctrl+Shift+E` | Export the page |
| `Ctrl+Shift+L` | Light or dark theme |

**Markdown source.** The button at the top right of a Markdown page (`</>`) shows the page as its source: the Markdown as plain text, coloured but with nothing hidden or drawn, as in a code editor. The button (now a page) goes back. Each page stays in the view you left it in until the app is closed. Switching keeps what can be undone: `Ctrl+Z` goes on back through changes made in either view. Long lines wrap by default; this is a setting of its own (**Preferences → Wrap long lines of Markdown source**), separate from the wrapping of code blocks, and while the source is shown `Alt+Z` changes only it.

**Find bar.** It shows how many matches there are and which one is selected ("3 of 12"); typing jumps to the first match at or after the cursor, and Enter / Shift+Enter step through them. The × or Esc closes it.

**Slash menu.** On a computer, typing `/` at the start of a line (after any indentation) or on an empty list item (`3. /`) lists the same items as the formatting menu: text styles, headings, quote and code block, bulleted and numbered lists, tasks, table, database view and your saved views, a Mermaid diagram, and a few things that are not formatting: **Link to a page** (`[[`, with the page list open), **Embed a page or file** (`![[`), **Snippet** (insert a snippet, as itself or as a copy, or make a new one; see [Snippets](../organizing/templates.md#snippets)), **Embed a template** (`![[@`, with the list of snippets and templates open), **Embed an image** (pick pictures: each is copied into the page, as a dropped picture is, unless it is already in the page's folder, and shown in the text), **Divider**, **Page break** (`+++`, a new page in a Word, OpenDocument or PDF export), **Slide** (a `::: slide` block with its title ready to type; see [Presentations](../exporting/presentations.md)), **Two columns** (`::: column-left` and `::: column-right`, the two columns of a slide), **Today’s date**, **Date and time**, **Properties** (the block at the top of a page, offered only when the page has none) and three **starter pages**: *Task board*, *Reading list* and *Budget with totals* (see [Queries](../organizing/views.md#working-in-a-view)). The shortcut of an item, where it has one, is shown beside it. Keep typing to narrow the list (`/h2`, `/task`), press Enter or click to choose, Esc to leave it. The slash and what you typed are removed and the item is applied. It does not open in code, a table or front matter. A touch screen has its own bar along the bottom instead.
