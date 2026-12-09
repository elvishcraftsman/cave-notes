---
order: 4
---

# Queries

A query is a line of text that picks pages. You type one in the search bar, and a view in a page uses one to list pages as a table, list, gallery, board or calendar.

## Writing a query

Words and terms are separated by spaces. A page must match all of them.

| You write | It finds |
|---|---|
| `grace` | Pages containing the word. Every word also matches the start of longer words, so results appear as you type (`theo iii` finds “Theology III”). Put a word in quotes to match it exactly. |
| `"justification by faith"` | The exact phrase. |
| `-heresy` | Pages that do **not** contain the word. |
| `title:grace`, `body:grace` | The word in the title, or in the body (headings included). |
| `status:draft` | Pages whose `status` is `draft`. Capitals don't matter. |
| `status:draft,review` | `status` is either. |
| `-status:done` | `status` is not `done`. |
| `tags:a tags:b` | A list property that has both. |
| `name:Gr*` | A value that starts with `Gr`. |
| `due:<2026-12-01`, `weight:>=5` | Comparisons: `<`, `<=`, `>`, `>=`. |
| `due:2026-01-01..2026-03-31`, `weight:..10` | A range. Leave one end empty for no limit. |
| `has:due` | Pages that have a `due` property. |
| `mtime:<$now.day-30`, `mtime:$now.week`, `mtime:>2026-01-01` | When the page's file was last changed, in the same terms as a date property (`$now` periods, dates, ranges). `mtime:<$now.day-30` is "not touched for 30 days". |
| `is:orphan` | Pages nothing links to. Others: `broken` (has a broken link), `ambiguous`, `virtual` (a folder with no page), `leaf` (no sub-pages), `root` (top level), `note` (notes only) and `file` (other files: images, PDFs and so on). |
| `under:"Theology/Soteriology"` | Every page below that page. Give a path, file name, title or alias. |
| `over:\"Theology/Soteriology\"` | The opposite of `under`: every page *above* that page (its parent, grandparent and so on up to the top). |
| `parent:Grace` | Only the direct parent of that page. |
| `children:Grace` | Only the direct sub-pages of that page, not their sub-pages. (`under:` gives all depths.) |
| `doctrine:[[Scripture]]` | Pages whose `doctrine` property is a *link* to the page Scripture. See below. |
| `links-to:Grace` | Pages that link to Grace. |
| `backlinks:Grace` | The same, from the other side: pages linking to Grace. |
| `linked-from:Theology` | Pages that Theology links to. |
| `path:soter`, `heading:imputation` | Part of the path, or a heading. |
| `sort:due`, `sort:-title`, `sort:rank,title` | The order. `-` reverses it. You can sort by `rank` (best text match), `title`, `name`, `path`, `mtime` (last change), `order`, or any property. Pages without the property go last. |

Pages hidden from queries (`hidden: queries`, `all` or `true`; see [Properties](properties.md)) are left out of every result, views and automation rules included, unless the query mentions `hidden`: `hidden:queries` finds every page hidden from queries (the `all` and `true` ones too), `hidden:all` only the ones that say `all`. Pages that are only hidden from the search pane, the page tree or the sub-page bar still show in views and rules. Templates (`template: true`) count as `hidden: all` unless they have a `hidden` property of their own, so a query that names `template` (`template:true`, `has:template`) is the way to list them.

**Pages as property values.** `doctrine: [[Scripture]]` in a page's frontmatter is a link to the page Scripture, not the word "Scripture" (you do not need quotes around it). To find the pages that link to a page in a property, put the page in `[[ ]]`: `doctrine:[[Scripture]]`, or `doctrine:$this` in a view on the Scripture page. `doctrine:Scripture` without brackets finds pages where the property is the plain word. Inside a query that has spaces, quote it: `project:\"[[River Bible]]\"`.

Put quotes around a value that has spaces: `owner:"Ann Lee"`. A term that isn't finished (`status:`) is ignored while you type.

## Groups: AND, OR, NOT

Terms are ANDed. Use `OR` between terms, `NOT` (or `-`) in front of one, and parentheses to group:

```
status:todo (owner:ann OR owner:bo) NOT tags:later
-(status:done OR status:dropped)
```

`AND` is allowed but never needed. `OR` binds looser than the implied AND, so `a b OR c` means `(a b) OR c`. `OR`, `AND`, `NOT` must be written in capitals; in lower case they are ordinary words. `sort:` always works at the top level.

## Today and dates

`$now` stands for today. A period of it is a range:

| Write | Means |
| --- | --- |
| `due:$now.day` | due today |
| `due:$now.week` | this week (starts on the day chosen in Preferences, Sunday by default) |
| `due:$now.month`, `due:$now.year` | this month, this year |
| `due:$now.month-1`, `due:$now.week+1` | last month, next week |
| `due:<$now.day` | before today (overdue) |
| `due:>$now.month` | after the end of this month |
| `due:$now.month..$now.month+2` | from the start of this month to the end of the month after next |

## Date parts (any year)

To match on one part of a date whatever the rest is, add `.year`, `.month`, `.day`, `.weekday` (1 = Monday) or `.week` (week of the year, weeks start on the first day of the week from Preferences) to the property name:

```
birthday.month:$now.month                      # birthdays this month, any year
birthday.month:$now.month birthday.day:$now.day   # birthdays today
birthday.month:11..2                           # November to February (a range may wrap)
due.year:<2020                                 # due in a year before 2020
due.weekday:6,7                                # due on a weekend
```

`$now.month`, `$now.day` and so on are the current number for the part when used this way; `$now.month+1` is next month (wrapping after December).

## Files

Every page, and every file in the folder, can be queried. Hidden files (names starting with a dot) and anything inside another workspace are left out. All of them have two properties without you writing anything: `filename` (with extension) and `filetype` (the extension, lower case).

```
under:$this filetype:pdf,docx          # documents under this page
filename:Report*  sort:filetype,filename
is:file -filetype:png
```

Files have no other properties unless a `files:` block gives them some (see properties.md). Files are found when the workspace is scanned.

## Notes and files: `is:note` and `is:file`

Queries find notes by default. Other files in the workspace (images, PDFs, audio ...) are in the index too, and `is:file` finds them; `is:note` finds notes only.

- `is:file` lists every file that is not a note. Add words to narrow it: `is:file report`.
- `is:file (png OR jpg)` finds files by name; `path:Attachments is:file` limits it to a folder.
- `is:note` or `-is:file` leaves files out. `is:file OR is:note` brings back both.
- Files have no text of their own, so only their names, folders and any properties given to them in a `files:` block can be searched.

## Examples

**A to-do list under this page**

```
query: under:$this status:todo,doing
sort: due
```

**A reading board**

````
```view
type: kanban
query: kind:book
group: status
```
````

**Pages nothing links to** (to tidy up): `is:orphan -is:virtual`

**What links here, newest first:** `links-to:$this sort:-mtime`

**Overdue:** `due:<2026-10-11 -status:done` (use today's date; queries have no "today" word)

**A shared definition.** Save `status:todo,doing` as `open`. A board of open tasks anywhere in the workspace is `saved:open`, and a table under one project is `saved:open under:$this`.

**Projects and their tasks.** Save `kind:project` as `projects` and `kind:task` as `tasks`, declare the relation above, then put a view with `query: saved:projects` and `columns: [title, Tasks]` on a dashboard page.
