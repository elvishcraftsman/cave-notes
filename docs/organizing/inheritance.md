---
order: 2
---

# Handing properties down

A page can hand properties to the pages below it, so a whole project, a reading list or a set of tasks shares values without writing them into every file. Nothing is copied: the values are worked out when the pages are indexed, and each file keeps only what you wrote in it.

A page gets properties from three places, from weakest to strongest: the workspace's **global properties**, the **`children:` blocks** of the pages above it, and **its own header**.

## The rules

1. A page's own properties apply to that page only. They are never passed down by themselves.
2. Global properties and `children:` blocks are passed down. A page's own properties do not interrupt them: if a page overrides `status`, its sub-pages still get the value that came from above.
3. A `children:` block reaches all sub-pages at every depth, unless you limit it.
4. A sub-page can override a handed-down value for itself, or for its own sub-pages with a `children:` block of its own. Only the properties it names change.
5. A property is replaced as a whole. A list does not merge with another list.
6. The file itself is never rewritten. Inheritance is worked out when the page is indexed.

## Global properties

Put them under `attributes:` in a settings file of the workspace (`.cave-notes/workspace.yaml` is the usual one; see [Workspace settings files](../workspaces/workspace-files.md)). Keep the other keys (`color`, `icon`) as they are.

```yaml
attributes:
  status: idea
  lang: en
```

Every page now has `status: idea` and `lang: en` unless something stronger says otherwise. Changes apply as soon as you save the file.

## `children:` blocks

```yaml
---
children:
  status: todo
  owner: Ann
---
```

All sub-pages, at any depth, get `status: todo` and `owner: Ann`.

A block has two optional settings, then the properties to hand down.

| Setting | Values | Meaning |
|---|---|---|
| `defaults` | `default` (if omitted), `inherit`, `original`, `none`, or a link to a page | What happens to properties the block does not list |
| `inheritance` | `all` (if omitted), `children` | How far the block reaches |

**`defaults`**

| Value | Sub-pages get |
|---|---|
| `default` | Nothing extra. They keep whatever the workspace and the pages above hand down. |
| `inherit` | Every property this page has, including its own, at every depth. |
| `original` | Back to the workspace's global values. Whatever the pages above handed down is dropped. |
| `none` | A blank slate: no properties except those listed. Every depth below is blank too. This page keeps its own. |
| a link | Every property of the page you link to, at every depth. |

```yaml
children:
  defaults: "[[Chapter Template]]"
```

Put the link in quotes. A page that can't be found changes nothing, and the page holding the block shows a warning. Change the linked page and every page that follows it updates. Only a link to a page works here; use `inherit` to follow the page the block is in.

```yaml
children:
  defaults: inherit
```

**`inheritance`**

| Value | Reaches |
|---|---|
| `all` | Every sub-page, at every depth. |
| `children` | Only the pages directly below. Their sub-pages are not affected. |

```yaml
children:
  inheritance: children
  status: todo
```

### Several blocks

Make `children:` a list. Each list item can have its own `inheritance`, so different properties can reach different distances.

`defaults` only needs to appear in one item, in any position. Every item's `defaults` is applied first, then every item's properties, top to bottom; a later item wins when two set the same property.

```yaml
children:
  - defaults: inherit
    inheritance: children    # direct sub-pages copy everything from this page
  - color: red               # every sub-page, at every depth, gets this
```

An item that has `defaults` uses its own `inheritance` for them. Here, only the direct sub-pages copy this page's values; `color` still reaches every depth.

## Empty, `none` and the three words

Use these as a whole value, on a page or inside a `children:` block. Capitals don't matter.

A **blank value** (`due:`, with nothing or only spaces after it) means the property is **there, with nothing in it**. Pages show it as an empty field in views, ready to fill in. It is how to give every sub-page a `due` before anyone has chosen a date. `none` is the opposite: the property is not there at all.

```yaml
children:
  due:            # every sub-page has a due date, empty for now
  reviewer: none  # and none has a reviewer
```

An empty property has no type of its own. Declare it in the `schema:` section (or in Workspace Preferences, under YAML) as `due: {type: date}` so its field is a date picker before any page has a date. Without that, it takes the type of the other values of the same name, and is a text field when nobody has set one.

In the workspace's `attributes:`, a blank value gives every page the property, empty. `inherit` and `none` there mean the same as leaving it out, since nothing is above the workspace.

| Word | Result |
|---|---|
| `inherit` | The parent's value (empty if the parent's is empty). If the parent has none, the property is left out. |
| `original` | The workspace's global value, whether a value or empty. If there is none, the property is left out. (`default` means the same here.) |
| `none` | The property is not there. |

Inside a `children:` block, `inherit` means *this page's* value, since that is the parent of the pages receiving it.

```yaml
status: inherit       # take my parent's status
due: original         # forget what the pages above set; use the workspace's due
reviewer: none        # no reviewer
```

## A folder without a page

`children:` lives in a page's frontmatter. A folder with no page file of its own can't hold one: create the page (`Folder.md` next to `Folder/`) and put the block there.

## Examples

**A to-do list.** On the parent page:

```yaml
children:
  done: false
```

Every task under it has `done: false`; tick one and only its own file changes. A view with `query: under:$this` lists them.

**A shared status for a whole project.** On the project page:

```yaml
children:
  project: River Bible
  status: planning
```

Every page in the project, however deep, is `planning`. A page that finishes sets `status: done` and its own sub-pages stay `planning`.

**Hide an archive.** On the Archive page:

```yaml
children:
  hidden: true
```

**A workspace-wide default.** In `workspace.yaml`: `attributes:` with `status: idea` under it. New pages are `idea` until something says otherwise. On a page that should never show it: `status: none`.

**A section with different rules.** The workspace says `status: idea`, but pages under Journal need no status and have a mood:

```yaml
children:
  defaults: none
  mood: unset
```

Everything below Journal is a blank slate with only `mood`. Anything the pages above handed down is gone, at every depth.

**Copy a page's settings to its sub-pages.** Chapter 1 has `author: Lynn` and `draft: 2`, and wants all of its pages to match:

```yaml
author: Lynn
draft: 2
children:
  defaults: inherit
```

**Only the next level.** A Season page gives its episodes a status, and nothing below them:

```yaml
children:
  inheritance: children
  status: unwatched
```

**Mixed.** A Project page: direct sub-pages copy its owner and status, and every page below gets a colour:

```yaml
owner: Ann
status: active
children:
  - defaults: inherit
    inheritance: children
  - color: blue
```

**Reset one value part-way down.** Everything under Projects is `todo`; the Done page resets it to the workspace's value:

```yaml
# Projects/Done.md
children:
  status: original
```

**Reset everything part-way down.**

```yaml
children:
  defaults: original
```

**Sub-pages that follow a template.** The page *Chapter Template* holds the settings; every page under Book follows it:

```yaml
# Book.md
children:
  defaults: "[[Chapter Template]]"
  inheritance: all
```

## Settings shared with every workspace (`!global`)

Tag a section of a workspace's settings files (any of them, see [Workspace settings files](../workspaces/workspace-files.md)) with `!global` and the other workspaces on the same computer can use it too:

```yaml
attributes: !global
  status: idea
queries: !global
  open-tasks: status:todo,doing
```

```yaml
schema: !global
  due: { type: date }
```

You can also tag **one entry** and share only that, keeping its neighbours private:

```yaml
rules:
  - !global              # this rule is shared
    id: stamp-finished
    on: { change: status, to: done }
    do: [ { set_property: { completed_at: "${today}" } } ]
  - id: only-here        # this one is not
queries:
  open: !global status:todo,doing   # a value tagged like this is read as text
  mine: status:todo
```

Only what is tagged is offered. A tag on a section in one file never shares the same section of another file (`rules: !global` in one file and a plain `rules:` in another share only the first).

This works for `attributes`, `schema`, `queries`, `relations` and `rules` (automation rules, see [Writing a rule](../automation/rules.md)). The tagged sections apply to their own workspace as usual. Because they live in that workspace's files, they travel with it when it syncs between your computers.

- **Asking first.** When a workspace has not been asked about an offered section (or the offer changed since), it shows a window listing what is offered and which workspaces should take it. The documentation and the settings (`.cave-notes`) folders take no shared settings, so they are never asked and never listed. Your answers are kept on this computer only, never inside a workspace, so syncing does not carry them to another computer.
- **The workspace wins.** A section the workspace leaves out takes the shared one. A section with entries is merged over it by name, and the workspace's own entries win. A section that is present but empty switches the shared one off for that workspace.
- **Switching it all off.** *Preferences → Workspaces → Settings shared between workspaces* (on by default). Off, a workspace neither takes nor offers anything.
