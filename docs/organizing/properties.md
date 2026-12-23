---
order: 1
---

# Properties

Properties are facts about a page: `status: done`, `due: 2026-12-01`, `tags: [a, b]`. Search and database views use them.

**Property or attribute?** The same thing. The app and this documentation say **property**; a few names in the YAML say *attribute* (`attributes:` in a settings file, `backattribute` in a relation), and they mean the same.

A page starts with **no properties**. It gets them from its own header, from the pages above it and from the workspace; see [Where properties come from](#where-properties-come-from).

## Your own properties

```yaml
---
status: done
due: 2026-12-01
---
```

In the editor a page with several properties shows only the **first one**, with a small **+2 more** after it, so a long list does not push the text down the screen. Click the line (or the **+ more** label) to open all of them and edit; they fold again when the cursor leaves the block.

**Every kind of page can have them.** A plain-text note has the same header and the same **Add properties** button above its text as a Markdown page. A [canvas](../writing/canvas.md#properties) and a [view file](views.md#view-files) have the button at the top left, beside the zoom buttons; it opens a list of the page's properties, and the header itself can be seen with the code button at the top right.

## Where properties come from

From weakest to strongest:

1. **Global properties**, set once for the whole workspace. Every page gets them.
2. **`children:` blocks** in the pages above it. They hand properties to sub-pages.
3. **The page's own properties**, written at the top of its file.

A stronger source wins, one property at a time. Anything not overridden carries on.

## Property types

Every value is read as text, a number, a date or true/false by looking at it: `3` is a number, `2026-11-01` is a date, `true` is a checkbox. To be certain (or to get a date picker or a dropdown before any page has a value), declare the property's type in the `schema:` section of a settings file (`.cave-notes/schema.yaml` is the usual place), or in Workspace Preferences under YAML. The section lists the properties, each with a `type`:

```yaml
schema:
  due:      { type: date }
  done:     { type: bool }
  estimate: { type: number }
  status:   { type: select, values: [todo, doing, done] }   # `options:` works in place of `values:`
  tags:     { type: multiselect, values: [home, work, urgent] }
  notes:    { type: text }
```

These kinds hold in the whole workspace. To describe a property for one view only, give the view [a schema of its own](views.md#a-view-with-its-own-property-types).

| Type (also written as) | What it holds | In views and queries |
|---|---|---|
| `text` (`string`) | Any text. | Text box. `status:todo` finds a whole value, plain words search the text. |
| `number` | `3`, `-2.5` | Number box; compares with `<`, `>` and ranges (`estimate:1..5`). |
| `date` | `2026-11-01`, or with a time `2026-11-01 14:30`. A single-digit month or day is fine: `2026-11-1`. | Date picker; `due:<$now.day`, `due:$now.month` and so on (see queries.md). New rows start on today. |
| `bool` (`boolean`, `checkbox`) | `true` or `false` | Checkbox. |
| `select` (`enum`) | One of `values`. | Dropdown. |
| `multiselect` (`multi`, `list`) | Several of `values`, written as a list: `[home, work]`. | Dropdown with several choices. |

A value that does not fit its declared type (`due: tomorrow`) is kept as text and the page shows a warning.

### Values that imply other properties

A property in the schema can say what each of its values brings with it, with `implies:`. This is how `template: true` already counts as `hidden: all`; now you can add your own:

```yaml
schema:
  type:
    type: select
    values: [task, note, project]
    implies:
      task: { hidden: true }
      project: { icon: folder-kanban }
```

Every page with `type: task` now behaves as if it also had `hidden: true`: it keeps out of the page tree, the sub-page bar, search and queries, and `hidden:true` finds it in a query. Things to know:

- The implied property is never written into the page's file. Take `type: task` away and `hidden` goes with it.
- A page's own word wins. A task that says `hidden: false` stays visible, and so does a page that gets `hidden: false` from a `children:` block.
- For a list (`multiselect`), any one of the values brings its properties.
- An implied property can imply others, up to four steps. Names are not case-sensitive.
- `type` is an ordinary property name. Inside the schema it is also the word for a property's kind (`type: {type: select}` is the property `type`, written as a select), and the position tells them apart.

### Today's date as a default

Inheritance hands down fixed values, so a date that means "the day this page was made" is written as `$today` in the block. When a page is created under the page that holds it, the day is filled in once, and the page keeps that date from then on. Add a distance to count from today: `$today+7d`, `$today-1w`, `$today+1m` (d days, w weeks, m months, y years).

```yaml
children:
  hidden: true
  due: $today
```

Pages that already exist keep what they have; `$today` is only filled in for pages made after it was written.

## Pages as values

A property can name another page: `doctrine: [[Scripture]]` (quotes are optional; `"[[Scripture]]"` means the same). That is a link to the page, which is not the same as the plain word `doctrine: Scripture`. Queries tell them apart: `doctrine:[[Scripture]]` (or `doctrine:$this` on the Scripture page) finds pages linking to it, `doctrine:Scripture` finds the plain word. A list works too: `doctrine: [[[Scripture]], [[Grace]]]`. See [Queries](saved-queries.md#relations) for relations built on this.

When the page is renamed or moved, these links are changed with the others, as the links in the text are. A new name with quotes, `#`, `:` or brackets in it could change what the YAML line means, so such a link is left as it is and the move says so.

### Relations, and `backattribute`

A **relation** (declared in `relations:`, see [Queries](saved-queries.md#relations)) is a property whose values are pages of a saved query, shown as clickable links in a view. Its fields:

| Field | Meaning |
|---|---|
| `from`, `to` | The saved queries of the pages that name others, and of the pages that get named. |
| `attribute` | The property the `from` pages name them in (`project: [[Plan]]`). |
| `name` | The column's name in a view of `from`. |
| `multiple` | `false` when the property holds one page. |
| `backattribute` | Makes the relation **mutual**: the property in the `to` pages that names the `from` pages back. Both sides are written, and the app keeps them in step. |
| `backname`, `backmultiple` | The other side's column name, and whether it holds one page or several. |

Without `backattribute` the other side is worked out from the first and is read-only. With it, editing either cell changes both pages' files.

## Calculated properties

A value written as one expression, `total: ${sum("under:$this", "cost")}`, is a formula: the file keeps the formula and the index holds the result, which stays current as other pages change. See [Formulas and expressions](formulas.md).

## Properties for files that are not notes

Images, PDFs, Word files and the like can have properties too, so they show up in views and queries. List them in a `files:` block, either in the frontmatter of a note or in a settings file of the workspace:

```yaml
---
files:
  map.png:
    status: done
    tags: [travel]
  Trip/scan.pdf:
    status: todo
---
```

A list works as well, naming the file in `file:`:

```yaml
files:
  - file: report.docx
    status: done
```

- In a note, a name is relative to the folder the note is in (then to the note's own sub-page folder). A leading `/` means the workspace root. In `workspace.yaml`, names are relative to the workspace root.
- A file gets only the properties written for it: nothing is inherited, and the file is never changed.
- A file that cannot be found is skipped, with a warning on the note that lists it.
- In queries, `is:file` finds these files and `is:note` finds notes. Files have no body text, links or sub-pages.
- Names of notes (files whose type is one of the workspace's note types) cannot be listed here: notes have frontmatter of their own.

## Help while you type: hints, completion and checks

In a page's frontmatter and in a ```` ```view ```` block, the editor helps with the YAML:

- **Hover hints.** A name Cave Notes itself reads (the table above, and the settings of a view) is underlined with dots in the accent colour; rest the pointer on it to read what it does. A property that your **schema** declares is underlined in a different colour (teal by default); its hint says what the schema knows: the type, the choices of a select, what choosing a value sets (`implies`) and on how many pages it is used. Reserved names win: if the schema declares a property with a reserved name, the reserved explanation is shown.
- **Completion.** At the start of a line the editor offers the reserved names and your properties; after `name:` it offers the values that fit: the choices of a select, `true`/`false`, and the words that `hidden`, `defaults` and `inheritance` take. In a view block it offers the settings, the values of `type`, `groupDir` and `relationFiles`, property names for `sort`, `group`, `date`, `cover`, `columns` and `newFields`, and inside a query the names of properties (and the choices after `name:`) and, after `!`, your saved queries. `[[` still completes page names. Press `Ctrl+Space` to ask for a list.
- **Checks.** A wavy underline marks something that cannot work, with the reason on hover (red: it will not work; amber: it is doubtful). Frontmatter: a value that does not fit the schema (a choice that is not listed, a number, date or yes/no that is none), a name Cave Notes cannot find (a `presentationTheme` that is not one of the workspace's slide themes, an `exportStyle` that is not one of its export styles, an `icon` that is not in the bundled set; inside `children:` and `files:` too), `presentation`, `template` or `ignoreIndicators` that is not true or false, `order` that is not a number, `hidden` with a word that hides nothing, `defaults` or `inheritance` with an unknown value, and a `children:` or `files:` that has no properties below it. View blocks: a setting that does not exist, an unknown `type`, a `limit` or `pageSize` that is not a number, a board without `group:`, a calendar without `date:`, and a `query: !Name` that names no view or saved query. Wrong YAML is still shown with the red outline and the *Invalid YAML* tag. **Right-click an underlined mistake** for **Fix:** (when the likely cure is clear: the nearest choice of a select, the nearest view type or setting name) and **Learn more…**, which opens this documentation at the right place.
