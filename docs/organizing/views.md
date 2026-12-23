---
order: 3
---

# Views

A **view** shows the pages a [query](queries.md) finds, inside a page: as a table, a list, a gallery of cards, a board (kanban) or a calendar. It is written as a ```` ```view ```` block, and it stays current as pages change. `Ctrl+Alt+V` inserts one.

````markdown
```view
type: table
query: under:$this status:todo
sort: due
```
````

The rows can also be the records of a CSV, JSON or YAML file: see [Data files in views](data-files.md).

The views of a page are also where you edit many pages at once: change a cell, drag a card to another column, or add a page with **+ New**.

## Writing a view block

A view is a block in a page. Insert one from the menu (**Insert Database View**) or with **Ctrl+Alt+V**. It looks like this in the file:

````
```view
type: table
query: under:$this status:todo,doing
sort: due
columns: [title, status, due]
```
````

| Setting | Meaning |
|---|---|
| `type` | `table` (the default), `list`, `gallery`, `kanban` or `calendar`. |
| `title` | A heading shown above the view. |
| `query` | Which pages to show. Everything above works. |
| `source` | A data file (`books.csv`, `log.json`, `trips.yaml`) whose records are the rows, instead of pages. See [Data files in views](data-files.md), also for `records` (where the list is inside the file) and `titleColumn` (the column that names each record). |
| `sort` | The order, like `due` or `-due`. A `sort:` written in the query itself wins. |
| `columns` | What to show for each page, in this order: `title`, `path`, `modified`, `filename`, `filetype`, any property, or a relation (see below). Without it, the title and the most common properties. |
| `newFields` | The fields the **+ New** row asks for, in this order, when they should differ from the shown `columns`: `newFields: [title, type, priority]`. Without it the row asks for the shown columns. The Properties button has a second list for it. Whatever the view's filters imply (`type:task` sets `type`) is still filled in. |
| `group` | Board: the property whose values become the columns. Tables and lists: any property to group by, including `title`, `modified`, `filename` and `filetype`. |
| `groupDir` | `desc` puts the last group first (default `asc`). |
| `date` | Calendar: the property that places a page on a day. |
| `cover` | Gallery: a property holding an image path, relative to each page. |
| `limit` | The most pages to show. Default 200, at most 1000. |
| `schema` | The kinds of properties for this view only: dropdowns, dates, checkboxes. See [A view with its own property types](#a-view-with-its-own-property-types). |
| `relationFiles` | `link` or `skip`: what a relation column does with a file that cannot name this page back (see [Editing a relation](saved-queries.md#editing-a-relation)). Without it, you are asked. |

`$this` stands for the page holding the view, and `$parent` for its parent page. `under:$this` lists everything below the current page.

You can change settings with the buttons on the view (type, filter, properties, sort) or by editing the text. Editing a value in a table or board changes that page's own properties.

## Several views in one block

A `view` block can hold several views. They are an ordinary YAML list under `views:`, one `- ` item per view; the views show as tabs beside the **New** button, with the icon of their type and their name:

````
```view
views:
  - name: Projects        # optional; leave it empty for just the icon
    type: table
    query: under:$this type:project
    columns: [title, type]
  - name:
    type: gallery
    query: !Projects      # the query of the view called Projects
  - name: Complete
    type: list
    query: !Projects status:complete   # that query plus more filters
    columns: [title]
```
````

- `!Name` at the start of a query takes the query of the view with that name; more filters can follow. Use `!"Two words"` for a name with spaces.
- `hideTitle: true` hides the title: a table has no title column (an ↗ button at the start of each row opens the page), the New row does not ask for a title, and each new page is named with the next free number (it has no heading, so its title is that number). Other layouts always show titles.
- Which tab opens: a view with `open: true` is the one the block opens on every time, and choosing another tab lasts only until the page closes (the page text is never changed by clicking tabs). When no view has the mark, the app remembers the tab you chose on this computer, outside the page, and the block opens on it next time (the first view at first). The first view never needs the mark. Put `open: true` on one view by hand to pin it.
- A block with no `views:` list is a single view whose settings stand at the top. (The older way of repeating `view:` lines is not valid YAML and is no longer read; the editor says so if it finds it.)
- At the right of the toolbar are the CSV export, the code button (edit the block as text) and an expander that shows every other control: type (a dropdown), name, grouping, Filter, Properties, Sort, Colors, and **+ View** / **Remove view**. An open pane's button is highlighted and the pane has a close button in its corner.

## A view with its own property types

What kind of property `status` or `group` is usually comes from the [workspace's schema](properties.md#property-types), and holds everywhere. A view can describe its own instead, with a `schema:` written the same way:

    ---
    schema:
      group: { type: select, values: ["Early church", "Catholic & Orthodox"] }
      read: { type: checkbox }
    views:
      - name: All
        type: table
        query: under:$this
      - name: By group
        type: kanban
        query: under:$this
        group: group
    ---

This is the front matter of a [view file](#view-files); in a ```` ```view ```` block it is the same without the `---` lines.

- **Beside `views:`** it is for every view there. Inside one view's item it is for that view, and wins over the shared one.
- **It wins over the workspace's schema**, in this view only. Another view can have a `group` with other choices, and the workspace needs none.
- The kinds are `text`, `number`, `date`, `checkbox`, `select` and `multiselect` (the last two need `values:`). `due: date` is short for `due: { type: date }`.
- It decides how the view shows and edits: the cells, the fields of **+ New**, the filter's choices, the order of groups and the columns of a board (a choice nobody uses yet has a column too), and the Preview pane. Without `columns:`, a view shows the title and the properties of its schema first.
- The values are still ordinary properties in the pages. A page does not know about the view, so its own header offers no choices, and nothing warns about a value that is not one of them: the view shows such a value as it is. If the workspace's schema describes the same property, its warnings on the page stay. `implies:` works only in the workspace's schema.
- With a [data file](data-files.md) the names are those of its columns (`release_date` for *Release Date*). The view says so when it describes a column the file does not have.

The **+** at the end of a table's headers asks whether a new property is **only in this view**; that is ticked to begin with when the view has a schema.

## Working in a view

Everything a view's settings say can be done with menus, and what you do is written into the settings for you. The text stays underneath, for anyone who likes it.

- **The Filter button** (in the controls, under the arrow at the toolbar's end) lists the filters as rows. Beside each row is **how many pages that filter matches by itself**, and under them how many match all together, so you see what a filter does before you rely on it. Under the rows, **the same filters as text** (for example `under:$this status:todo`) is a text box: change the rows and the text follows; type in the text and the rows follow. That is the way to learn the query language: watch what the rows write.
- **Column widths.** A column that needs little room (a number, a date, a checkbox, a rating, a choice, a link to pages) takes only the width of its content, and the column menu's ▾ sits over its edge instead of widening it. Text columns share the rest, and the title has the most.
- **The column menu.** Point at a table header and use the small ▾ (or right-click the header): sort ascending or descending, group by this property, hide the column, give it a **format** (money, percent, rating, progress bar, web link…), a **summary** under it (sum, average, count…), freeze the columns up to it, wrap long text, and add or remove a **formula column**. These are the `sort`, `group`, `columns`, `formats`, `footer`, `freeze`, `wrap` and `computed` settings below.
- **The + at the end of the headers** adds a property with a kind: *Text, Number, Date, Select* (you write the choices), *Checkbox*, *Links to pages* or *Formula*. The property is declared in the workspace's schema, so it has its kind everywhere, and it is added to the view as a column. (To make a two-way connection between two kinds of pages, see Relations below.)
- **An empty view says why.** A view of `under:$this` on a page with no sub-pages says so, and offers **Add a page here**. A filter naming a property that no page has gives a **did you mean** (for `staus:todo`, “Use status”) or offers to remove the filter; any empty view offers to open its filters.
- **A view whose settings cannot be read** shows the problem, a **Learn more** button that opens this documentation at the right heading, and, where the cure is obvious (a misspelt `type:`, nothing written yet), a button that applies it.
- **No question asked, but Undo.** Deleting a view happens at once, and the message that follows has an **Undo** button. An import from a CSV file has one too, once it's done: it moves the pages it made to the trash and puts back the properties it changed.

### Choosing a record: Preview and Find

**A click anywhere on a record chooses it:** a row of a table or list, a card of a gallery or board, an entry of a calendar. The chosen record is highlighted. In a table, clicking into a cell to edit it chooses its row too, and the Up and Down arrows move to the record above or below. The title stays a link that opens the page. In a gallery and a calendar, where a click used to open the page, **double-click** (or Enter) opens it now. Choosing a record doesn't tick its box: the checkboxes are still for acting on several records at once.

The right sidebar then has two tabs for the view:

- **Preview** shows the chosen record: its title and where it is, **Open** and an open-in-a-new-tab button, every property (change them here as in the view), and the text of its page, read-only. Click a link in the text to follow it. Choose another record and the pane follows, so you can go down a table reading each page without leaving it.
- **Find** searches every record of the view, not just those on screen: all the pages of a paged view, all the groups, whatever the **Filter rows** box shows. Words are looked for in the pages' text, titles and property values. Filters work too, the same as in search: `status:done` narrows to the view's records that have that status. Results are listed in the view's order with the matching words picked out. Click one to choose it: the view turns to the page where it is and scrolls to it, and Preview shows it. Double-click a result to open its page. Find never changes the view's own filter.

In a [view file](#view-files) the sidebar has only these two tabs, as a view has no headings or links of its own. On a page with views, Preview and Find are beside Outline and Links. They're about the view you last clicked in (or the first one on the page), and Find names it at the top. On a phone they're tabs of the drawer.

### Importing a CSV file

The upload button in a view's toolbar takes a CSV file, such as a database exported from Notion, a spreadsheet or another app. Before anything is made, a dialog shows one row per column of the file, with a few of its values:

- **Goes to:** the page title, a **new property** (its name is filled in: `Due Date` becomes `due_date`, and you can change it), an **existing property** of the workspace, or **Don't import**.
- **Kind:** Text, Number, Date, Checkbox, Select, Multi-select or Links to pages, guessed from the values. Change any guess that's wrong. A new Select or Multi-select lists the choices it found, which you can edit.
- A warning says how many values don't fit the kind chosen ("3 values aren't a date"). Those are kept as text.
- **Preview** shows the first pages as they'll be written.

How the guesses are made:

- **Number:** every value is a number, written as people write them: `1,204`, `$3.50`, `12%`, `(2)`.
- **Date:** values like `2026-12-14`, `December 14, 2026` (with a time, `December 14, 2026 3:30 PM`), `14 Dec 2026` or `12/14/2026`. A Notion date range (`January 3, 2027 → January 9, 2027`) gives its start date. A tick box offers to keep the end dates in a property of their own.
- **Checkbox:** `Yes` and `No` (as Notion writes them), `true` and `false`, ✓.
- **Multi-select:** lists separated by commas whose items come back across rows.
- **Select:** a few short values that come back again and again, such as a status.
- **Links to pages:** Notion's relations, `Page name (https://www.notion.so/…)`, become `[[Page name]]`.
- **Title:** a column called Name or Title, or else the first column.
- Notion's `Created time`, `Created by` and `Last edited…` columns, and empty columns, start as **Don't import**.

**Into a view that has pages already,** each column is matched to a property the workspace has. A match is sure when the names differ only in case, spaces, `_` or `-`, or a plural: `Due Date` matches `due_date`, `Tag` matches `tags`. It's a guess, marked so you check it, when the spelling is close or most of the values are that property's choices. A property declared in the schema keeps its kind. For one that is only used, the kind is read from the file, and a property the view's pages hold as lists stays a list. Values that aren't yet among a declared select's choices become new choices, unless you untick that.

**Rows whose title is a page the view already has** are asked about each time, with no answer chosen: **update those pages** (their properties take the file's values, their text is untouched), **skip those rows**, or **make new pages anyway**. Import waits until you choose.

On **Import**, new properties are declared in the workspace's schema with their kinds (and choices), the pages are made (up to 2,000 rows at a time) with a progress circle, and a view that was empty shows the imported columns in the file's order. The message at the end counts what was made, updated and skipped, and has **Undo**.

### Starter pages

Typing `/` and choosing **Task board**, **Reading list** or **Budget with totals** puts a working view into the page, declares the properties it uses in the workspace's schema and makes a few sample sub-pages under the page, so there is something to change at once: a board and a table of tasks with status, due date and priority; books with a shelf, a star rating and page totals; a budget with amounts, a total, a share of the total and a paid tick box. The samples are ordinary pages: edit or delete them. A property that is already declared keeps its definition.

## Dragging pages in

- A page dragged from the page tree, the search results or the sub-page bar **into the text** becomes a link to it.
- Dragged **onto a view**, it gets the properties the view's filters name, so that it shows up there. In a grouped table or list, a board column or a calendar day it also gets that group's value.
- If the view wants its pages in a place (`under:`, `children:`) and the dragged page is not there, nothing is changed: that would mean moving the file.
- **New** in a view creates the page under the page named by `under:`, or, without one, under the page that holds the view.
- Right-clicking a row, a card or a sub-page button opens the same menu as in the page tree.

## Spreadsheet-style features

All of these are settings of a view (written in its YAML), except where a button is named. The column menu, described above, writes the column ones for you.

- **`$self`** is the page the view is written in. It is `$this` except in an embedded view file or template, where `$this` is the page showing it and `$self` the view file or template page itself: `under:$self` lists the view file's own children from any page.
- **Computed columns** work out a value for each row, with `this` being the row's page. Use them for rollups, lookups and formulas; the whole [expression language](formulas.md) is available:

      computed:
        Spent: ${sum("project:$this", "cost")}
        Left: ${this.budget - sum("project:$this", "cost")}
        Owner status: ${page(this.owner).status}

  They come after the other columns (or where `columns:` puts them), are read-only, and can be sorted, grouped and summarised like any column.
- **`formats:`** draws a column as `currency` (or `currency:EUR`), `percent`, `number:2`, `rating` (`rating:10`), `progress` (`progress:200`), `url` or `email`. Double-click a cell, or press Enter, to edit its text; click a star to rate.

      formats:
        cost: currency
        stars: rating
        site: url
- **`footer:`** adds a summary row under a table and under each group: `sum`, `avg`, `min`, `max`, `median`, `count`, `filled`, `empty`, `unique` or `percent` (filled). It covers the rows on the current page.

      footer:
        cost: sum
        title: count
- **`wrap: true`** lets long text wrap; **`freeze: 1`** (up to 3) keeps the first columns in place while the others scroll sideways.
- **Record peek:** the ↗ beside a title (or in the first column when titles are hidden) opens the record beside the table with every property editable. Alt+Up and Alt+Down step through the records; Ctrl+Click opens the page itself.
- **Keyboard:** click a table cell and use the arrow keys to move, Enter or F2 to edit, Space to tick a box, Delete to clear, Ctrl+D to fill down from the cell above. Pasting text copied from a spreadsheet fills cells from the focused one, down and across.
- **Quick filter:** the box in the toolbar narrows the rows already loaded without changing the view's own filter.
- **Groups fold** with the arrow in their heading.
- **Import and duplicate:** the upload button makes a page of this view from each line of a CSV file, after asking how to read it (see [Importing a CSV file](#importing-a-csv-file)). **Duplicate view** copies a view with all its settings.

## View files

A view can be a page of its own: a file ending in `.view`. **New → New View…** asks for a name and what the view shows:

- **Pages**: the pages you make under it.
- **A CSV file from this computer**: choose it or drop it on the dialog. It is copied into the view's folder, unless it is in the workspace already; then that file is used where it is.
- **A file in this workspace**: any CSV, TSV, JSON or YAML file.
- **A new CSV file**: write the names of its columns, and fill it in from the view.

To change this later, open the view's controls (the arrow at the end of the toolbar) and click **Rows**. A new view with no pages also offers **Show a CSV file instead…**. Changing it clears the filter, sorting, colours and chosen columns, which belonged to the other rows; neither the pages nor the file is touched. With a data file the view is a table onto that file: see [Data files in views](data-files.md).

Its settings are its front matter, written the same way as inside a view block, with several views under `views:`:

    ---
    views:
      - name: Tasks
        type: table
        query: under:$this status:todo
    ---

- Opened by itself, the view fills the editor area. Its toolbar stays put and the records scroll. **Edit settings** shows the file as text; **Show as a view** goes back.
- A view file can have children like any page (a folder of the same name). `under:$this` in a view file lists them, which makes the file a small database.
- **Add properties**, at the top left, lists the properties of the page itself (`order`, `icon`, `status` …) and adds to them.
- Other front matter keys and any text after the front matter belong to the page: properties of its own, and `children:` blocks that give properties to its sub-pages, as on any page. The view's settings (`views:` and `schema:`) are not properties of the page. A view file written as plain YAML, without the `---` lines, is put in this form when it is opened, its settings moved under `views:`.
- `![[Tasks.view]]` embeds it in a page, drawn as the view. There `$this` is the page that holds the embed, so one view file can serve many pages; tab and filter changes made in an embed last only while it is shown. **Open** goes to the file itself.

## View settings

````
```view
type: table
query: under:$this
sort: [due, title]        # several criteria: first decides, the next break ties
group: status             # tables and lists can be grouped
pageSize: 25              # rows per page (0 = all); a pager appears under the view
colors:
  - when: "due:<$now.day -status:done"
    color: red            # red orange yellow green blue purple brown gray, or #rrggbb
  - when: "status:done"
    color: gray
```
````

The first colour rule whose query matches a page colours its row. The **+ New** button above a view opens a row of fields; Enter or Save makes the page, with the values your filters imply (`status:todo` starts the Status field at `todo`), inside the page named by `under:`. The download button exports every row of the view as CSV.

**Properties** lists every property: tick the ones to show, and drag them (or use the arrows) to change their order. The headings of a table can be dragged too. Dates, ticks and choices take only the room they need; text takes the rest.

**Several pages at once.** Tables and lists have a tick box on each row. Ctrl+Click a row to tick it together with the chosen row (Ctrl+Click a ticked row to untick it); Shift+Click ticks every row from the chosen one to the one clicked. With rows ticked, a bar offers **Duplicate**, **Move…**, **Delete** and **Set property** (one property, one value, on all of them; **Remove** takes it away). A duplicate's file name gets `.1` (or its `.number` goes up to the next free one); its title is copied exactly. **Duplicate** is also in the page tree's menu. Sub-pages are copied along.

In **New**, a date field starts on today.
