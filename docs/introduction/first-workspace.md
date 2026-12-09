---
order: 1
---

# Your first workspace

This walk-through takes about ten minutes. You will make a small garden journal: a few pages in a tree, a link between them, a property on each plant, and a table that lists the plants by itself.

## 1. Open a folder

Make an empty folder somewhere in your home folder, for example `~/Notes/Garden`. In Cave Notes press `Ctrl+O` (or choose **Open Folder…**) and pick it.

That is all it takes: any folder can be a workspace. Cave Notes keeps its settings in a `.cave-notes` folder inside it, and everything else (the search index, history) in its own data folder, so your folder holds only your notes. If the folder is inside another workspace, you are asked whether it should become a workspace of its own.

## 2. Make a page

Press `Ctrl+N`, or click the **+** at the top of the page sidebar on the left. Call the page *Garden* and type a few lines:

```markdown
# Garden

Plans and notes for the vegetable beds.
```

The page is the file `Garden.md` in your folder. There is nothing to save: Cave Notes writes the file as you type. The editor shows the text formatted, and shows the Markdown marks (`#`, `**`) only on the line you are typing in.

## 3. Add sub-pages

With *Garden* open, click the small arrow beside the **+** and choose to put new pages **inside the open page**. Then make two pages, *Tomatoes* and *Beans*.

They appear under *Garden* in the page tree. On disk, Cave Notes has made a folder beside the page with the same name:

```
Garden.md
Garden/
  Tomatoes.md
  Beans.md
```

That is the whole idea of Cave Notes: a page with sub-pages is a file plus a folder of the same name. Use the arrow keys in the tree: Up and Down open pages, Right goes into a page's sub-pages and Left goes back up. Drag a page in the tree to move it.

## 4. Link two pages

On the *Beans* page, type `[[Tom`. Cave Notes suggests *Tomatoes*; press Enter to finish the link. `Ctrl+Click` follows it.

If you rename or move *Tomatoes* later, the link is updated for you. The right sidebar's **Links** tab lists the links on a page and the pages that link to it.

## 5. Give the plants properties

At the very top of *Tomatoes*, add a header between two `---` lines:

```yaml
---
status: growing
planted: 2026-05-01
---
```

These are the page's **properties**. Give *Beans* `status: seeded` and a `planted` date too. Cave Notes sees that `planted` holds dates, so it can sort and filter by them.

## 6. List the plants in a table

Go back to *Garden* and press `Ctrl+Alt+V` (**Insert a database view**), or type this block yourself:

````markdown
```view
type: table
query: under:$this
```
````

The block becomes a table of every page under *Garden*, with their properties as columns. `under:$this` is a **query**: it means "the pages under this page". Click a cell to change a value; the change is written into that page's file. Click **+ New** above the table to add another plant.

Try `type: kanban` with `group: status` for a board you can drag cards across.

## 7. Hand a property down

New plants should start as `planned`. Put this in the header of *Garden*:

```yaml
---
children:
  status: planned
---
```

Every page under *Garden* now has `status: planned`, unless it says otherwise in its own header, as *Tomatoes* and *Beans* do. This is **inheritance**, and it reaches every level of sub-pages.

## Where next

- [The window](the-window.md): the parts of the screen.
- [Editing a page](../writing/editing.md): lists, formatting and the keys.
- [Properties](../organizing/properties.md), [Views](../organizing/views.md) and [Queries](../organizing/queries.md): what you used in steps 5 and 6, in full.
- [Handing properties down](../organizing/inheritance.md): more about step 7.
- [Templates](../organizing/templates.md): start new pages with text already in them.
