---
order: 9
---

# Charts

A chart written as text, in [Vega-Lite](https://vega.github.io/vega-lite/), is drawn in the page. Write a fenced block with the language `vega-lite`. The text can be YAML, which is shorter, or JSON, so examples from Vega-Lite's own site can be pasted as they are.

````
```vega-lite
data: { url: books.csv }
mark: bar
encoding:
  x: { field: Pages, type: quantitative }
  y: { field: Title, type: nominal }
```
````

Type `/` at the start of a line and choose **Chart (Vega-Lite)** for one to start from. Move the cursor away and the text becomes the chart; double-click it, or use its `</>` button, to change the text. Point at a bar or a dot to see its values.

A chart has three parts: `data` says where the rows come from, `mark` what is drawn for each (`bar`, `line`, `point`, `area`, `arc`, `rect` …), and `encoding` which field decides its place, colour or size. The fields' types are `quantitative` (numbers), `temporal` (dates), `nominal` (names) and `ordinal` (names with an order).

## Where the data comes from

| Write | And the rows are |
|---|---|
| `data: { url: books.csv }` | the records of a [data file](../organizing/data-files.md): CSV, TSV, JSON, JSON Lines or YAML |
| `data: { source: books.csv, query: "pages:>300" }` | those that match a filter, written as in a view of the file. `records:` works as there too |
| `data: { query: "under:$this kind:book" }` | pages found by a [query](../organizing/queries.md), with their properties as fields, and `title` and `path` |
| `data: { values: [ { day: Mon, hours: 3 }, … ] }` | written in the chart |

The fields of a data file have the names its columns have in the file, capitals included (`Release Date`). A chart of a file or of pages is drawn again when they change.

How many tasks there are of each status, from the pages themselves:

````
```vega-lite
data: { query: "has:status" }
mark: bar
encoding:
  x: { field: status, type: nominal }
  y: { aggregate: count }
```
````

## How it looks

Charts use the app's font and follow its light or dark theme, with colours that stay apart for colour-blind readers. A chart is as wide as the page unless it has a `width`. Anything set in the chart itself (`config`, `color`, `height` …) wins.

A day such as `2026-12-15` is that day where you are, not in Greenwich, so it never slips to the day before.

## In exports

PDF, Word, OpenDocument and slides get a chart as a picture, in light colours. The interactive parts of a chart stay behind. A chart with a mistake in it is printed as its text.

## Mistakes and limits

- A chart that cannot be read says what is wrong, and on which line. One that asks for a field the data does not have says which fields there are.
- **Nothing is loaded from the web.** A `url:` that starts with `https://` is refused; save the file in the workspace.
- Vega charts (the more detailed language under Vega-Lite) are not drawn.

The charts are drawn inside the app, offline. They are loaded the first time a page has one.
