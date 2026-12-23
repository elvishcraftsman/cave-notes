---
order: 8
---

# Templates, snippets and dynamic blocks

For links, buttons, query links and footnotes see [Links, embeds and footnotes](../writing/linking.md).

Three things share one idea: write something once, use it in many places.

## Dynamic blocks: `![[…]]`

A one-line call that shows content kept somewhere else. It works on a line of its own (drawn as a block) and inside a sentence (drawn as text).

| Write | It shows |
|---|---|
| `![[Page]]` | the whole page, without its properties |
| `![[Page#Heading]]` | the text under that heading, up to the next heading of the same or a higher level |
| `![[@name]]` | the [snippet](#snippets) called *name*, or else the template of that name |
| `![[@name#Heading]]` | only the part of it under a heading |

The call is read-only on the page. **Hover it and click Edit** to change the source: a text box opens, **Save** writes the source (so every page that shows it changes), **Cancel** or Esc leaves it alone. Put the cursor in the call itself to see and change it as text. Calls inside code are left alone. A call that cannot be filled (no such page, no such heading) shows a warning with the reason.

A ` ```view ` block in the text it shows is drawn as a query view, not as code, and `$this` in it (and in `[[?query]]`) is **the page the text is inserted in**, never the page it comes from. Changes you make to such a view's settings last only while it is shown; the source is not touched. In the same way `${this.name}` in the text is a property of the page the text is inserted in (see [Values from properties](../writing/linking.md#values-from-properties-)), so one shared block shows each page's own value.

## Snippets

A snippet is a piece of text you use in many pages: a sign-off, a disclaimer, a list of contacts, a standard paragraph. It is kept once, and every page that shows it shows the same text; change it once and they all change.

**Inserting one.** Type `/` at the start of a line and choose **Snippet**. A window lists the workspace's snippets with the start of each; type to narrow the list.

- **Insert** (Enter) shows the snippet itself: `![[@sign-off]]` is written in the page and drawn as the snippet's text. Hover it and click **Edit** to change the snippet, for every page.
- **Insert as Copy** (Alt+Enter) puts the snippet's text in the page as it is now, as ordinary text to change on this page only. It no longer follows the snippet.
- **A Page or Section…** shows a page instead, or the part of it under one heading: it starts `![[` and offers the pages (add `#Heading` after the name for one section).

You can also type `![[@` anywhere: the snippets are offered first, then templates.

**Making one.** Select some text, right-click it and choose **Make a Snippet…**: give it a name, and the text is kept as a snippet and shown where it was. Or choose **New Snippet…** in the Snippet window and write its text there.

**Where they are kept.** Each snippet is one Markdown file in the workspace's settings folder, `.cave-notes/snippets/`, named after the snippet (`sign-off.md`), so they sync with the workspace like everything else in it. You can open the folder with **Open Workspace Config Folder** (see below) to rename, change or delete them; a file you put there yourself is a snippet too. A snippet can hold several parts under headings, each shown on its own with `![[@name#Heading]]`.

A snippet with the same name as a template wins: `![[@name]]` shows the snippet.

## Templates

A template is a page with `template: true` in its properties. Template pages never show in the page tree.

Where it lives decides where it is offered:

- **As a sub-page of any page.** It is offered for that page's sub-pages, and for theirs, down the tree.
- **In `.cave-notes/templates/`.** It is offered everywhere in the workspace (these need no `template: true`). The folder syncs with the workspace. A template is **one file**, or a **template set**: a notes page in the templates folder (its readme) with a folder of the same name; every page in that folder is a template, offered by its own name, and the readme itself is not. A template can also be added from a file (**Start from → Add a template from a file…** in the New Page window; see [Workspace settings files](../workspaces/workspace-files.md#adding-a-plugin-export-styles-or-a-template-from-a-file)). Pages you add to `templates/` from the settings folder (the **Show unlisted files / templates** button opens it) are templates, and the app keeps its own built-in templates in the same place in its own folder.

When two templates share a name, the nearest one wins.

### What a new page gets

- **Choosing one.** *New Page* has a *Start from* list when templates are on offer: the default, *Blank page*, or any template by name.
- **A default for sub-pages.** Put `childTemplate: Name` in a page's properties, or in one of its `children:` blocks, and new sub-pages start from that template. A page's own setting beats its parents'.
- **Applying one to an existing page.** Right-click a page → *Apply Template…*. If the page already has content, it asks before replacing it; Ctrl+Z undoes it.

A page made from a template gets its text and its other properties. `template` and `childTemplate` are not copied, so it is not itself a template. In the text:

- `{{title}}` becomes the page's title, and `{{date}}` today's date (2026-10-17).
- A `# title` heading is added if the template has none.

### Template pages can hold dynamic blocks

A template may contain `![[…]]` calls. They are copied as calls, so a page made from the template keeps showing the shared content.

### Example

`Projects/Task.md`:

```markdown
---
template: true
status: todo
---
## Notes for {{title}}

![[@checklist]]
```

`Projects.md`:

```markdown
---
childTemplate: Task
---
```

`.cave-notes/templates/checklist.md` holds the checklist; edit it once (or via Edit on any page that shows it) and every task changes.

## Seeing and editing your templates

**Show Unlisted Files/Templates.** A page with `template: true` counts as `hidden: all` unless it has a `hidden` property of its own (`hidden: false` makes a template an ordinary page). The button beside **New** in the sidebar toolbar shows every page hidden from the page tree (`hidden: files`, `tree`, `all` or `true`), templates and others (outlined with a dashed border, in italics); click it again to hide them. The arrow beside it opens a small menu with the same switch. Templates stay out of search and queries; to list them in a query use `template:true`.

**The workspace config folder.** *Open Workspace Config Folder* in that menu opens the workspace's `.cave-notes` folder in a new tab, as a light workspace: a page tree, the editor and nothing else (no index, no schema of its own, no search). It makes the `.cave-notes` folder if it is missing, but no files: you make them yourself with New Page. A new page at the top level is a `.yaml` settings file (the settings can stay in separate files or move into any one file, see [Workspace settings files](../workspaces/workspace-files.md)); a page inside `templates` is a Markdown template. Templates open as pages; the YAML files open as plain text, without the Markdown preview. The tab wears the workspace's colour and a gear.

## Templates of the app

Templates kept in the app config folder (`templates/`, opened with **Open App Config Folder** from the arrow beside *Show unlisted files and templates*; see [Workspace settings files](../workspaces/workspace-files.md#the-app-config-folder)) are offered in every workspace, after the workspace's own: a template of the workspace with the same name wins. In the template list they are marked as coming from *the app*.
