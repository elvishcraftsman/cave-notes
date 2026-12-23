---
order: 1
---

# Editing a page

Pages are Markdown. You can type the marks yourself (`#` for a heading, `**` for bold, `- ` for a list), or use the keys and menus below and let Cave Notes write them. Either way the file stays plain Markdown that any other program can read.

## What you see while typing

The editor shows the page formatted: headings large, bold text bold, links as links. The Markdown marks appear only on the line the cursor is in, so you can see and change them, and disappear again when you move on. To see the whole page as plain text, click `</>` at the top left of the page; click it again to go back.

Cave Notes saves as you type. `Ctrl+S` saves at once, if you want to be sure.

## Formatting

- **Keys:** `Ctrl+B` bold, `Ctrl+I` italic, `Ctrl+E` code, `Ctrl+Shift+X` strike-through, `Ctrl+.` superscript, `Ctrl+Shift+.` subscript, `Ctrl+K` a link.
- **The formatting menu:** select some text, or right-click, for a menu of text styles, headings, lists, quotes, links and comments. What is already applied is highlighted, and choosing it again takes it away.
- **Superscript and subscript** (x² and x₂ in the menu) are written as the HTML tags Markdown allows in text: `E = mc<sup>2</sup>`, `H<sub>2</sub>O`. The page shows them raised and lowered, and exports to Word, OpenDocument, PDF and HTML keep them. Choosing one on text that has the other switches it. For a numbered note at the foot of the page, use a footnote instead (the page icon, `Ctrl+Alt+F`), which numbers itself.
- **The slash menu:** type `/` at the start of a line for the same choices, plus things to insert: a table, a database view, a link or an embed, a [snippet](../organizing/templates.md#snippets), a picture, a diagram, a divider, a page break and a slide.

## Lists

- `- ` starts a bulleted list, `1. ` a numbered one, `- [ ] ` a task with a checkbox. `I.`, `A.`, `a.` and `i.` start lists numbered with Roman numerals or letters.
- `Tab` and `Shift+Tab` indent and outdent an item; `Alt+Up` and `Alt+Down` move it, with its sub-items.
- `Backspace` at the start of an item's text takes its marker away but leaves spaces in its place, so the cursor stays where it was: what you write there is a paragraph (or a block, or a list of its own) in the item above. `Backspace` again steps back a level at a time (to the text of the item further out, then its marker) until the line reaches the left edge.
- Text after a sub-list that is indented to an item's text belongs to that item again, even straight under the sub-list's last line with no blank line between, and lines up with the item's text. So does a code block or other block there.
- Numbered lists renumber themselves when you add, move or delete items. A list can start at any number.
- **A heading as an item:** `4. # The sufficiency of Scripture` is an item of the list and a heading at once. It stays in line with the list and only a little larger than the text, set apart by bold type in the accent colour and a small **H1** tag (the `#` shows instead while the cursor is on the line). It is in the outline at the depth of its item, with its number, and can be linked to like any heading (`[[Page#The sufficiency of Scripture]]`). Enter, Tab and the rest work as on any item. Exports draw it the same way: the item's own numbered line, in bold and the headings' colour, and still a heading of the document's outline.

## Typing helpers

- Straight quotes become curly ones as you type; `Ctrl+Z` straight after turns one back.
- `--` becomes an en dash (–) and `---` an em dash (—).
- Brackets, `[[`, code fences (```` ``` ````), comments and `<!--` close themselves.
- Misspelt words are underlined; right-click one for suggestions and **Add to Dictionary**. Right-click a single word for synonyms.
- Two capitals at the start of a word (`THe`) are fixed, if that preference is on.

## Headings and the title

A page's title is its first `#` heading (or its file name when it has none). When you change the first heading, Cave Notes offers to rename the file to match, once you click away from it. The right sidebar's **Outline** lists every heading; click one to go there.

## A table of contents

Write `${toc()}` on a line of its own, or type `/` and choose **Table of contents**. The page's headings are listed there, each a link to its place, and the list follows as you change them. It leaves out the page's title and the heading right above the list itself (*Contents*, say). `${toc(2)}` lists only the first two levels: the headings at the top of the list and the ones right under them (any number works: `${toc(1)}`, `${toc(3)}`).

In a PDF the list has page numbers. Word and OpenDocument files get a contents list of their own, which those programs can update; Word asks to do so when the file is opened, because only Word knows its page numbers. Choose **Yes**.

It is written like an [expression](../organizing/formulas.md), but it is only a table of contents on a line of its own; inside a sentence it says so instead of a value.

## Abbreviations

Say once what an abbreviation stands for, and every place it is used in the page shows the meaning when you point at it:

```
The LXX is older than the MT.

*[LXX]: Septuagint
*[MT]: Masoretic Text
```

- The definitions can be anywhere in the page, each on its own line. They are not printed in exports; HTML exports keep the tooltips.
- Only whole words are matched, and capitals count: `*[OT]:` does not touch *other* or *ot*. It may be several words (`*[Dead Sea Scrolls]: …`).
- When two definitions are for the same letters, the later one counts.
- Code, links' addresses and the front matter are left alone.

The way of writing them is that of PHP Markdown Extra, which many other Markdown programs read too. To add one, type `/` at the start of a line and choose **Abbreviation**.

## Breaks, footnotes and comments

- `Ctrl+Alt+F` adds a footnote at the cursor, with the note itself at the end of the page.
- `Ctrl+Alt+M` highlights the selected text and adds a comment; see [Highlights and comments](comments.md).
- A line with only `+++` starts a new page in exported files and the page preview.

## Undo and history

`Ctrl+Z` and `Ctrl+Shift+Z` undo and redo. **History** in the title bar lists the steps, and **Page History** (in the main menu's top row) keeps earlier versions of the pages you work on, on this computer, and restores one as an ordinary edit you can undo.

## More

- [Links, embeds and footnotes](linking.md)
- [Tables](tables.md)
- [Search and replace](search-and-replace.md)
- [Keyboard shortcuts](../reference/shortcuts.md): every key
