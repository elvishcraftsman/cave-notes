---
order: 5
---

# Saved queries and relations

A query you use in several places can be given a name and saved with the workspace. Saved queries can then be linked to each other through **relations**: a property whose values are pages of another saved query, like a relation between two databases in Notion.

## Saved queries

A saved query is a query with a name. Use it anywhere, so you write it once.

**Make one** in a view: open **Filter**, then **Save as query…** and give it a name. The view now says `query: saved:name`.

Or write it by hand under `queries:` in a settings file of the workspace (usually `.cave-notes/workspace.yaml`), next to the other settings:

```yaml
queries:
  open-tasks: status:todo,doing
  projects:
    query: kind:project
    title: All projects
```

A plain text value is the query. Use the longer form to add a `title`, which is shown in menus.

**Insert a view of one:** select some text (or right-click) in a page to get the formatting menu. Beside **Insert database view** there is a small arrow: it lists the workspace's saved queries, and choosing one inserts a view that shows it.

**Edit one from a view:** a view that uses a saved query shows its name as a chip; **Ctrl+Click** the chip to open the definition and change it. Every view using it changes too. A saved query can also be written into a sentence: `[[?saved:open-tasks]]` (see [Links, embeds and footnotes](../writing/linking.md)).

**Use one** by writing `saved:name`, alone or with more terms:

```
saved:open-tasks
saved:open-tasks owner:ann -tags:later
saved:"my open tasks"
```

- It works in the search bar and in a view's `query`.
- A saved query can use other saved queries. One that uses itself is reported and ignored.
- `$this` and `$parent` inside a saved query work in views, and mean the page holding the view.
- A `sort:` inside a saved query is used unless the view has its own `sort`.
- Names are not case-sensitive. Quote names with spaces. `-saved:name` is not allowed; write the opposite query instead.
- Edit the file and every view that uses the query updates.

**Saved queries of other workspaces.** Write `saved:Workspace::name` for the saved query *name* of the workspace called *Workspace* (its folder name). Quote it when there are spaces: `saved:"My Notes::open tasks"`. It is run in that workspace, by its own index, and its pages are added to the result. Pages of another workspace can never also be pages of this one, so such a term can only be one of the alternatives of an `OR`:

```
saved:Theology::open-tasks
status:todo under:Projects OR saved:Theology::open-tasks
saved:open-tasks OR saved:Theology::open-tasks OR saved:"My Notes::open tasks"
```

- It works in a view's `query`, also through a local saved query: save `status:todo OR saved:Theology::open-tasks` as `all-tasks` and use `saved:all-tasks`. A saved query of another workspace can in turn use saved queries of its own, and ones of a third workspace; one that leads back to itself is reported and left out.
- Next to other terms (`status:todo saved:Theology::open-tasks`), inside a `NOT` or negated (`-saved:Theology::open-tasks`) it is reported under the view and left out.
- The pages are marked with **⧉**, are shown but not edited here (no selecting, dragging or changing values), and open their own workspace in a tab when clicked.
- The other workspace's saved query is read from its settings and run on its index. That workspace opens in the background if it is not open yet; its index is as current as the last time that workspace was open, or this computer saw it change.
- One `sort:`, written in the query or set in the view, orders the pages of all workspaces together; without one they are ordered by title. A `sort:` inside the saved query of another workspace does not order the joined result.
- It works in views only, not in the search bar or in `[[?…]]` query links in text. A relation's `from` and `to` are names of saved queries of this workspace, and such a query may include one of another workspace; see [Relations that reach other workspaces](#relations-that-reach-other-workspaces).
- Workspaces are found by folder name, in the open tabs and among the workspaces this computer knows (the same names as in `[[Workspace::Page]]` links).

**Insert one into a page.** Open the menu: each saved query is listed below **Insert Database View** as *Insert “name”* (the first eight). It adds a view block that shows it. In an existing view, **Filter**, then **Saved query**, adds one to the query.

## Relations

A relation connects two saved queries, like a Notion relation property. Pages in one name pages in the other through a property.

Say each task has a `project` property naming a page:

```yaml
---
kind: task
project: "[[River Bible]]"
---
```

(Put `[[...]]` in quotes. A plain page name works too: `project: River Bible`.)

Declare the relation under `relations:`, in the same file as the queries or another one:

```yaml
queries:
  tasks: kind:task
  projects: kind:project
relations:
  - name: Project
    from: tasks
    attribute: project
    to: projects
    reverse: Tasks
```

| Field | Meaning |
|---|---|
| `from` | The saved query of the pages that name others (the tasks). |
| `attribute` | The property they name them in. |
| `to` | The saved query of the pages that get named (the projects). |
| `name` | The column in a view of `from`. Defaults to the property's name. |
| `multiple` | Optional. `false` if the property holds one page only (a task has one project). Default `true`. |
| `reverse` | Optional. The column in a view of `to`, listing the pages that name each one. Worked out from the first property; it cannot be edited. |
| `backattribute` | Optional. Makes the relation *mutual*: the property in the `to` pages that names the `from` pages back. Both are stored, and the app keeps them in step. |
| `backname` | The column of the other side (the same as `reverse`; use either). Defaults to the `backattribute` with a capital. |
| `backmultiple` | Whether `backattribute` holds one page or several. Default `true`. |

Then ask for the columns by name:

````
```view
type: table
query: saved:tasks
columns: [title, status, Project]
```
````

Each task shows its project as a link. A view of the projects can use `columns: [title, Tasks]` to show each project's tasks. Click a link to open the page. The Properties button lists the relation columns too.

### Editing a relation

Click a relation cell in a view (or Tab to it and press Enter) to change it. A field opens with the pages already named as chips and a list of the pages the relation can name; type to narrow it to titles that start with what you typed, use the arrow keys and Enter (or click) to choose. In a `multiple` cell you can add several and remove one with its **×** or Backspace; in a single cell choosing a page closes the field. Enter on an empty field, **Esc**, Tab or a click elsewhere closes the list and saves what you chose. Nothing is written, and nothing is asked, while you are still choosing.

Changes to a relation are made one at a time, each starting from what the one before wrote, so adding several pages quickly keeps every one of them.

**A file that cannot name the page back.** In a mutual relation the other page is changed too. A file that is not a note (a PDF, an .odt) has no page of its own to hold the link, so you are asked what to do: link it from this page only, or leave it out. Tick **Do this every time in this table** and the answer is written into the view as `relationFiles: link` or `relationFiles: skip`, and you are not asked again in that view. Delete the line to be asked again. The choice is kept per view, so other tables still ask.

### Relations that reach other workspaces

A relation's `from` and `to` are saved queries of this workspace, and a saved query can include one of another workspace (`status:todo OR saved:Theology::open-tasks`, see [Saved queries](#saved-queries)). Then the relation can name pages of that workspace too:

- The list of pages to choose from also holds the pages the other workspace's saved query finds, marked with the workspace's name.
- A page of another workspace is written as a link that names its workspace, `project: "[[Theology::Projects/Plan]]"`, and shown in the cell with **⧉**. Click it to open that workspace at the page.
- With a `backattribute`, the link back is written **in the other workspace's file**, naming this workspace: `tasks: "[[My Notes::Write intro]]"` in *Plan*. Taking the page out of the cell takes the link out of that file, and the other rules apply as for pages here (a side that holds one page is asked about, a page that cannot be changed is asked about, a file changed on disk since it was read is read again before it is written).
- The other workspace's file is changed directly; its own window, if open, shows the change like any other change to a file. The file gets no entry in that workspace's page history.
- The page is chosen from what the other workspace's index says, so that index should be current: with **Keep all workspaces indexed** on (Preferences) it is. A link written by hand is shown as it is written, whether or not the page belongs to the relation.
- A file that is not a note (an .odt, a PDF) can be named too. Its properties, the back property included, are written where a file's properties always live: in the `files:` block of the page of the folder it is in (`Education.md` for a file in `Education/`), or in the workspace settings for a file at the top level. The file itself is never changed. Clicking such a file in a relation opens it with its own program, also when it belongs to another workspace.
- A saved query that has an OR is used as one unit wherever other terms follow it, so narrowing what you type in the list applies to all of it.
- A workspace is found by its folder name, among those this computer knows; a link to a workspace that cannot be found is left as it is when you change other pages in the cell.

### Mutual relations

Add `backattribute` and both sides are stored and kept in step:

```yaml
relations:
  - name: Project
    from: tasks
    attribute: project
    multiple: false          # a task has one project
    to: projects
    backattribute: tasks     # each project lists its tasks in "tasks:"
    backname: Tasks
    backmultiple: true
```

Edit the **Project** cell of a task and the project's `tasks:` list changes too. Edit the **Tasks** cell of a project and each task's `project:` changes. Taking a page out of one side takes the other out of its. `from` and `to` may be the same query with the same property on both sides (`attribute: related`, `backattribute: related`) for a symmetric relation. Links already written on one side only (by hand, or before the relation was mutual) are left alone until you edit that cell; only the pages you add or remove are touched.

When something is in the way you are asked once you leave the field, with a choice for each case:

- **A single-page side already holds another page.** Linking a task that already has a project to a different one: *Move it* (the old project loses the task), *Don't link it* (the rest of the change still happens) or *Cancel*.
- **The other page cannot be changed** (it has no file, its properties are unreadable, it changed while saving): *Link from this page only*, *Don't link it* or *Cancel*. The same three exist for removing a link.
- A page changed on disk while saving is tried again once on its own. Pages already written are put back if a later one fails, so a change goes through completely or not at all.

Rules:

- Only pages that belong to the queries count. A task naming a page that isn't in `projects` shows nothing; a page that isn't in `tasks` is not listed under a project.
- A property may hold several pages: `project: [Alpha, Beta]`.
- Pages in a relation column can be changed right in the view; see *Editing a relation* below. The other column of a relation that is not mutual (no `backattribute`) is worked out from the first and is read-only.
- Column names must be different from each other, and from the property names you use as columns.
- A mistake in a saved query or relation (an unknown query name, say) is skipped, and the rest still works. A `saved:` name that doesn't exist shows as an error under the view that uses it.

## Relations, and `backattribute`

A **relation** (declared in `relations:`, see [Queries](#relations)) is a property whose values are pages of a saved query, shown as clickable links in a view. Its fields:

| Field | Meaning |
|---|---|
| `from`, `to` | The saved queries of the pages that name others, and of the pages that get named. |
| `attribute` | The property the `from` pages name them in (`project: [[Plan]]`). |
| `name` | The column's name in a view of `from`. |
| `multiple` | `false` when the property holds one page. |
| `backattribute` | Makes the relation **mutual**: the property in the `to` pages that names the `from` pages back. Both sides are written, and the app keeps them in step. |
| `backname`, `backmultiple` | The other side's column name, and whether it holds one page or several. |

Without `backattribute` the other side is worked out from the first and is read-only. With it, editing either cell changes both pages' files.
