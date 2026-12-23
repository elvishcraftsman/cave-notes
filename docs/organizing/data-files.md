---
order: 4
---

# Data files in views

The rows of a view do not have to be pages. Name a data file, and each of its records is a row:

````markdown
```view
source: books.csv
```
````

The file stays what it is, one plain file that a spreadsheet or a script can go on using. Nothing is imported and no pages are made. What you change in the view is written into the file, and the view follows when the file changes.

For a view that is a page of its own, **New → New View…** and choose a CSV file: one from this computer, one in the workspace, or a new one (see [View files](views.md#view-files)). In any view, **Rows** in its controls changes between pages and a file.

To put one into a page, type `/` at the start of a line and choose **View of a data file**. The names of the workspace's data files are offered as you type after `source:`.

## Which files

| File | Its records |
|---|---|
| `.csv`, `.tsv` | One to a line. The first line holds the names of the columns. The separator can be a comma, semicolon, tab or `\|`; it is found by itself. |
| `.json` | A list of objects: `[{ "title": "Emma", "pages": 474 }, …]`. An object of objects works too: each key becomes a column called `key`. |
| `.jsonl`, `.ndjson` | One JSON object to a line. |
| `.yaml`, `.yml` | As JSON: a list of entries, or a mapping of them. |

A value inside another value (`author: { name: Austen }`) is a column of its own, `author.name`. What a column holds (text, numbers, dates, ticks, lists) is worked out from its values.

The file is looked for beside the page, then in the page's own folder, then from the top of the workspace (`source: data/books.csv`). A file outside the workspace is not read, nor is one larger than 20 MB. A name with spaces needs no quotes.

When the list is not at the top of a JSON or YAML file, say where it is:

```yaml
source: library.json
records: shelves.fiction      # { "shelves": { "fiction": [ … ] } }
```

## Filters, sorting and the rest

Everything a [view](views.md) can do with properties works with columns: the five types, `sort`, `group`, `columns`, `colors`, `formats`, `footer`, `computed` and several views in one block (each names its own `source:`).

````markdown
```view
views:
  - name: To read
    source: books.csv
    query: read:false pages:<400
    sort: release_date
    footer: { pages: sum }
  - name: By shelf
    type: kanban
    source: books.csv
    group: shelf
```
````

Filters are written as in [Queries](queries.md). A column's name is written in small letters with `_` for spaces and signs, so the column *Release Date* is `release_date:`. Words on their own are looked for in every column.

`$this` is the page the view is on, so a column that names pages can be turned round. On the page *Jane Austen*, this lists her books:

```yaml
source: books.csv
query: author:$this
```

It finds records whose `author` is the page's title or a link to it (`[[Jane Austen]]`). A link in a cell opens the page.

Filters about pages (`under:`, `children:`, `is:note` and so on) have no meaning for records, and the view says so when one is used.

A column called *Title* or *Name* is the title of each record; without one, the first that holds text. `titleColumn: isbn` chooses another.

In a **computed column**, `this` is the record: `${this.pages / 30}`.

## Changing the file

- **Edit a cell**, tick a box, drag a card to another column or a calendar entry to another day: that one value changes in the file. The rest of it (quotes, spacing, the order of columns, comments in YAML) stays. In YAML the spacing may be tidied.
- **+ New** adds a record at the end, with the values the view's filters imply.
- **Right-click** a record to delete it.
- **Undo** (`Ctrl+Z`) puts back what was there.

If the file was changed by something else in the meantime, nothing is written over it: the view reads it again and asks you to repeat the change. A file that is not UTF-8 text (an old export from Excel, say) is shown but cannot be edited; save it as *CSV UTF-8* first.

When the workspace's schema says a property is a select and all of a column's values are among its choices, the cell offers those choices. A view can also describe the columns itself, whatever they hold and even when the file is still empty: see [A view with its own property types](views.md#a-view-with-its-own-property-types). That is about showing and editing; filters and sorting go by what the file's values are.

## A data file or pages?

Keep records in a **data file** when they are only values: measurements, transactions, a reading log, an export you refresh. Make them **pages** when you want to write about them, link to them by name or find them in search. [Importing a CSV file](views.md#importing-a-csv-file) turns the rows of a file into pages.

A data file can also be drawn: see [Charts](../writing/charts.md).
