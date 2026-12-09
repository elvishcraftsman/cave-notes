---
order: 2
---

# Reserved properties

The property names Cave Notes itself reads. In the editor they are underlined with dots; rest the pointer on one to read what it does. A name the app cannot use (a theme or export style that does not exist, say) gets a wavy underline; see [Properties ▸ Help while you type](../organizing/properties.md#help-while-you-type-hints-completion-and-checks).

| Name | Where | What it does |
|---|---|---|
| `icon` | an icon name | The page's icon in the page tree and, in a gallery, in place of its initial. Set it from the page's right-click menu (**Set Icon…**). |
| `indicatorText` | text | Puts a **dot** at the right edge of the page's row in the page tree, to point the page out (a rule can set it: see [Actions](../automation/actions.md)). Hover over the dot to read the text, or click it for the text and two choices: **Dismiss** removes the `indicatorText` property, and **Ignore All for This Page** sets `ignoreIndicators: true`. |
| `ignoreIndicators` | `true` | The page never shows an indicator dot, whatever sets `indicatorText`. To undo it, right-click the page in the tree and choose **Show Indicators Again** (or remove the property by hand). |
| `hidden` | text or list | Where the page is hidden: `tree` (the page tree; `files` means the same), `children` (the sub-page bar), `search` (the search pane) and `queries` (views, rules and every other query; `query` means the same). Name one, several (`tree, children` or a list) or use `all` or `true` for all four. `false`, a missing property or any other word hides nothing. A query that names `hidden` finds hidden pages again: `hidden:queries` finds every page hidden from queries, `hidden: all` and `true` ones included. Rules and views still see pages that are only hidden from the tree, the sub-page bar or the search pane. The sidebar's **Show Unlisted Files/Templates** button shows the pages hidden from the tree (`files`, `tree`, `all` or `true`). Can be handed down with `children:`. A page with `template: true` is `hidden: all` unless it has a `hidden` of its own. |
| `exportStyle` | any property | The name of the export style set the page is exported in (see [Export styles](../exporting/export-styles.md)); the export window starts with it. A page that has one also shows its **page count** under the outline, next to the word count. Can be handed down with `children:`, so one line can set the style of a whole folder of chapters. A name that matches no style falls back to *Clean* (and the count is marked with ⚠). |
| `presentation` | own only | `true` makes the page a presentation: all of it is slides (see [Presentations](../exporting/presentations.md)). The sidebar then lists the slides and shows a **slide count** instead of a page count. Any other page can hold slides in `::: slide` blocks. |
| `presentationTheme` | own only | The slide theme of the page's slides, whether it is a presentation or has `::: slide` blocks. It does not make the page a presentation. Without it, the first theme (**Clean**) is used. |
| `template` | any property | `true` marks a template (see [Templates and dynamic blocks](../organizing/templates.md)). Counts as `hidden: all` unless the page sets `hidden` itself. |
| `aliases` | own only | Other names that `[[wikilinks]]` accept for this page. |
| `order` | own only | Sorts pages in the tree, lowest first. |
| `title` | own only | The page's title, when it has no title heading (a `# Heading` that is the first thing on the page, after the frontmatter; a level-1 heading further down is a section, not the title). |
| `children` | own only | Holds `children:` blocks. It is not a property. |
| `defaults`, `inheritance` | inside a block | The block's settings. They cannot be property names there. |
| `attributes`, `color`, `icon` | a settings file | Global properties, and the workspace's look. |

- `aliases`, `order` and `title` describe one page. They are never handed down, and global or block entries for them are ignored with a warning.
- `inherit`, `original`, `default` and `none` can't be used as plain values. A page can't have `priority: none` meaning the word itself.
- Names are not case-sensitive: `Status` and `status` are the same property.
- Types (dates, choices, numbers) come from the `schema:` section of the settings files. They are separate from inheritance.

A mistake in a `children:` block (an unknown `defaults` value, say) shows as a warning on that page, and the rest of the block still applies.
