---
order: 3
---

# Tables

Insert a table from the formatting menu (right-click in the text, then the grid button): a 2 × 2 table, ready to type in.

- **Type** in any cell. Tab and Shift+Tab move between cells (Tab in the last cell adds a row), Enter moves down, Esc leaves the table.
- **Rows and columns**: the grips (⠿, six dots, as on the rows of a view) along the top and left open a menu to insert, delete and align. The grip in the corner selects the whole table and opens a menu to **copy** it (its Markdown code), **duplicate** it under itself or **delete** it. The **+** bars at the right and bottom add a column or row. **Edit as text** (`</>`) shows the Markdown.
- **Resize**: drag the edge of a column grip or row grip; double-click the edge to make it automatic. Sizes are saved in one comment line under the table, `<!-- cave-table: cols=120,,200 rows=,48 -->`, which other Markdown programs ignore.
- **Select cells**: drag across them, Shift+click, or click a grip to select a row or column. Delete clears them.
- **Spreadsheets**: Ctrl+C on selected cells copies tab-separated text plus an HTML table, so Excel, LibreOffice and Google Sheets paste them as separate cells. Cells copied from a spreadsheet paste into the grid, which grows to fit. Text selected in the raw Markdown copies the same way.
- **Copy and paste a whole table**: with the whole table selected (the corner grip), Ctrl+C copies it as its Markdown code, so pasting it into a page or another table makes the same table, with its sizes. Pasted pipe-table code is read as a table, not as one column of lines. (The cells also go to the clipboard as an HTML table, for spreadsheets.)
- **Under a table**: a line of `+++` (a page break) or `---` (a rule) right under a table is not part of it, and `---` does not turn the table into a heading.
- **Sort**: the column grip's menu has **Sort ascending** and **Sort descending**. The rows are reordered in the Markdown itself, so any program sees the sorted table, and Ctrl+Z puts them back. Numbers (`1,200`, `$3.50`, `(2)`, `12%`) sort by value, dates (`2026-03-04`, `4 Mar 2026`, `March 4, 2026`) by time, and everything else as text, ignoring case and accents, with the digits in `item 9`, `item 10` in their natural order. A column is read as numbers or dates only when every filled cell is one. Empty cells always go last, the header stays on top, and rows that tie keep their order. Row heights move with their rows.
- **Export**: the same menu has **Export table as CSV…**, **Excel (.xlsx)…** and **OpenDocument (.ods)…** (in the desktop app). Cells are written as plain text, without the Markdown marks. In the Excel and OpenDocument files, numbers, percentages and dates are real values (so a sheet can add, sort and chart them), and the header row is bold and stays in view. A code with a leading zero such as `02134`, or a number of more than 15 digits, stays text, because a spreadsheet would change it. The CSV file has a byte-order mark so Excel reads accents correctly.

- **Values in cells**: a `${…}` expression in a cell is drawn as its value, the same as in the text of the page (see [Formulas and expressions](../organizing/formulas.md)), and kept up to date. Click the cell to see and change the expression. `${highlight(…)}` colours a cell's value.
- **Input cells**: a body cell that holds nothing but `${=this.name}` shows the property `name` of the page and is typed into like any other cell, but what you type is saved in the page's properties, not in the table: the table keeps `${=this.name}`. Tab, Shift+Tab and Enter move between cells as usual and save as they leave. Several lines pasted into an input cell become one line with spaces between them (in other cells they fill the grid as described above). Input cells are drawn as fields: a light tint of the accent colour with a thin border, and the property's name in grey while the field is empty, so you can tell them from text at a glance. This turns a table into a small form: one row per item, input cells for what you count, and expression cells for what follows from it.

```
---
shop_collected: 50
shop_txns: 12.50 30
---
| Till | Collected | Expected | Difference |
| --- | --- | --- | --- |
| Shop | ${=this.shop_collected} | ${=this.shop_txns} | ${highlight(this.shop_collected - sum(numbers(this.shop_txns)), abs(this.shop_collected - sum(numbers(this.shop_txns))) > 5)} |
```

Sorting, copying and exporting use the text of the cells, so an input cell copies as `${=this.name}`.
- **Moving rows and columns**: drag a grip to move its row or column; a line shows where it will land. A click without moving still opens the grip's menu. The header row stays first. A column keeps its width and alignment, and a row its height. Ctrl+Z puts it back.

## Merged cells

A cell can stretch across several columns, several rows, or both, like merged cells in a spreadsheet.

**In the grid:** select two or more cells (drag across them, Shift+click, or click a row or column grip) and click **Merge cells** at the top right of the table, or right-click the selection and choose **Merge cells**. The text of all the merged cells is kept, joined with spaces. To split a merged cell again, click into it (or select it) and click **Unmerge**, or right-click it and choose **Unmerge cells**: it goes back to separate cells, the text staying in the first one. A selection always grows to take in any merged cell it touches, so a merged cell is never cut in two.

**In the Markdown:** merged cells only work in a table inside a `::: table` block. Merging puts the table in one for you if it isn't already. Inside the block, a cell that holds nothing but `<` belongs to the cell on its left, and a cell that holds nothing but `^` belongs to the cell above it. A `<` or `^` can point at another `<` or `^`: it then belongs to whatever cell that one belongs to.

```
::: table
| Region | 2025 | <   | 2026       | <   |
| :--    | --:  | --: | --:        | --: |
| North  | 120  | 26  | 140        | 31  |
| ^      | 80   | 18  | no figures | <   |
| South  | 95   | 21  | 110        | 24  |
:::
```

Here each year spans two columns, North is two rows tall, and "no figures" spans two columns.

- **A merged cell must be a rectangle**, with its text in the top left corner. A cell two rows tall and two columns wide is written as its text then `<`, and below that `^` then `<` (or `^` then `^`).
- **The header stays separate:** a header cell can span columns but can't be merged with cells below the header. So a `^` can't be in the header row or in the first row under it, and a `<` can't be the first cell of a row.
- A `<` or `^` that breaks these rules doesn't merge anything: the grid shows it as text with a wavy red underline (hover over it to see why), and exports print it as text.
- **To show `<` or `^` on its own as the text of a cell**, write `\<` or `\^`. You don't need to think about this in the grid: typing `<` alone in a cell stores `\<` for you, and merging a table that already had such cells escapes them. Outside a `::: table` block, `<` and `^` are always just text.
- **Rows and columns:** inserting a row or column through a merged cell makes the cell bigger. Deleting the first row or column of a merged cell moves its text along to what remains. Sorting, and dragging rows to a new place, aren't available while a merged cell spans several rows (they would split it); the same goes for dragging columns across a cell that spans several columns.
- **Copying, sorting and exporting a table** treat the places a merged cell covers as empty cells.
- **Exports:** Word, OpenDocument, PDF and HTML exports draw merged cells as real merged cells. A Markdown program that doesn't know `::: table` blocks shows the `<` and `^` as plain text, so the table still reads sensibly.

The `<` and `^` notation and the `::: table` block follow Portable Markdown (PMD), so tables written this way can be read by other programs that support it.

