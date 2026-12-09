---
order: 2
---

# Themes and layouts

## Layouts

A layout is how a slide is arranged. These come with every theme:

| Layout | Used when the slide has |
|---|---|
| `title` | A title and a subtitle |
| `section` | Only a title |
| `title-content` | A title and text (the default). `content`, its old name, still works |
| `content-only` | Text and no title: the text has the slide to itself |
| `quote` | A quotation, large and in the middle, with who said it under it (and perhaps a title) |
| `compare` | Blocks on both the left and the right |
| `image-right`, `image-left` | Text and one image (on the left if it says so, otherwise on the right) |
| `picture` | An image (and perhaps a title and caption) |
| `gallery` | Several images: they are arranged to fill the slide as well as they can |

**Choosing a layout yourself.** In the preview, pick a layout from **Layout of this slide**. It wraps the slide in a block, which you can also write by hand (four colons, so that it can hold blocks marked `left` and `right`):

```markdown
:::: {layout=compare}
# Two ways
...
::::
```

Choose **Automatic** to take the wrapper away and let the rules decide again.

## Which kinds get which layout

The table of rules is a short YAML list in the workspace's settings (any file in `.cave-notes`), under `presentation-rules:`. The first rule a slide fits is used; your rules come before the built-in ones.

```yaml
presentation-rules:
  - when: [title, text+, caption]      # a title, some text and a caption
    layout: figure
  - when: [title?, text+]
    sides: none                        # no left or right blocks
    layout: title-content
```

`when` lists the kinds a slide may have, in any order (a slide with a kind that is not listed does not fit):

| Written | Means |
|---|---|
| `title` | exactly one |
| `text+` | one or more |
| `caption*` | any number, even none |
| `subtitle?` | none or one |
| `text\|text-left\|text-right+` | one or more of any of those |
| `image` | `landscape` or `portrait` |

`sides` is optional: `left` or `right` (a block is marked that side and none the other), `both`, or `none`.

## Themes

A theme is colours, fonts and a set of layouts. The built-in themes have wide margins (10% of the slide at the sides and the top) and large text (52 pt for the body on a 13.3 in slide), with 1.5 lines between paragraphs and the same small gap between all items of a list, at any level; a theme can change them (see [Body text, headings and spacing](#body-text-headings-and-spacing), below). Four come with the app: **Clean**, **Midnight**, **Paper** and **Bold**. They are kept in a plugin that comes with the app, **Presentation themes**, as an ordinary `presentation-themes:` file (`styles/presentation-themes.yaml`) in the app's config folder, so you can read them there and change them, and a theme of the same name in a workspace wins over it. A theme's title is always larger than its text: text never grows past 80% of the size the title shrank to, and headings inside the text are larger and bold. Write your own under `presentation-themes:`, starting from one of them with `base:`:

```yaml
presentation-themes:
  Church:
    base: Paper
    accent: "#6b2d5c"
    font: Crimson Pro
    background: "#fffdf8"
    layouts:
      title-content:
        regions:
          body: { size: 32 }          # change one box, keep the rest
```

Theme settings: `size` (`16:9` or `4:3`), `background`, `color`, `font`, `headingFont`, `fontSize`, `accent`, `imageWidth`, `body:`, `h1` … `h6`, `list:`, `title:`, `subtitle:` and `caption:` (all below), `css`, and `layouts`. Anything you leave out comes from the base theme.

### Body text, headings and spacing

A theme styles its text with the same entries an [export style](../export-styles.md) uses — `body:`, `h1` … `h6` and `list:` — and they mean the same things. Everything here is for the whole theme, in every layout; a region can still set its own (see [One box at a time](#one-box-at-a-time)).

```yaml
presentation-themes:
  Lecture:
    base: Paper
    body: { font: Libre Baskerville, size: 44pt, lineHeight: 1.35, spaceAfter: 0.6em, justify: true }
    h2: { size: 1.1em, color: "#8a3b12", italic: true, bold: false, before: 0.8em, after: 0.2em }
    list: { spacing: 0.3em, indent: 1.5em }
    title: { font: Crimson Pro, italic: true, lineHeight: 1.0 }
    subtitle: { color: "#555555" }
```

#### Body text

| Setting | Meaning | Default |
|---|---|---|
| `body.font`, `body.size`, `body.color` | The type of the text: the same as the theme's `font`, `fontSize` and `color`. | from the base theme |
| `body.lineHeight` | Line spacing, as a multiple of the type size: `1.5` is one and a half lines, `2` is double. | `1.25` |
| `body.spaceAfter` | The gap **below each paragraph**, list, quotation, table or code block, before whatever comes next. | `1.875em` (1.5 lines) |
| `body.firstLineIndent` (or `body.indent`) | How far the **first line** of each paragraph is pushed in. Not used in lists, quotations, tables, titles, subtitles or captions. | `0` |
| `body.justify` | `true` spreads each line of the text to both edges of its box. Titles, subtitles, captions and quotations keep their own alignment. | `false` |
| `list.spacing` | The gap **between the items** of a list, at every level. | `0.4em` |
| `list.indent` | How far each level of a list is moved in; the bullet or number hangs in that space. | `1.3em` |

The spacing settings can also be written at the top of the theme, without `body:` (`lineHeight: 1.4`, `spaceAfter: 0.8em`); one written at the top wins over the same one in `body:`. `body.indentAfterHeading` is not used on slides.

#### Headings in the text: `h1` … `h6`

These style the headings **inside** a slide's text, such as a heading in a `left` or `right` block (elsewhere, a heading after text starts a new slide). The slide's own title and subtitle are not these: they are boxes of their own (below).

| Setting | Meaning | Default |
|---|---|---|
| `size` | The heading's size. In `em`, times the text's size; in `pt` (or a bare number), its size when the text is at the theme's `fontSize`. Either way it shrinks with the text when the text is made smaller to fit. | `1.4em`, `1.25em`, `1.12em`, then `1em` |
| `font`, `color` | The heading's font and colour. | the text's |
| `bold`, `italic` | | bold, not italic |
| `lineHeight` | Line spacing of the heading, as for the body. | `1.15` |
| `before` | The gap **above** the heading. None at the top of a box. | `0` |
| `after` | The gap **below** the heading, in place of `spaceAfter`. | `0.4em` |

A heading's `before` and `after` in `em` are times **the heading's own size**, as in CSS; in `pt` they are fixed.

#### The title, subtitle and caption of every layout: `title:`, `subtitle:`, `caption:`

The slide's title, subtitle and caption are boxes of each layout. Written at the top of a theme, `title:`, `subtitle:` and `caption:` set those boxes in **every** layout at once. They take every region setting except where the box is and what it holds (`at`, `holds`, `side`, `anchor` and `grid` stay the layout's): `font`, `size`, `color`, `bold`, `italic`, `align`, `valign`, `background`, `padding`, `fit`, `lineHeight`, `css`. A layout that sets the box itself still wins:

```yaml
presentation-themes:
  Lecture:
    title: { color: "#8a3b12", lineHeight: 1.0 }   # every layout's title…
    layouts:
      section:
        regions:
          title: { color: "#000000" }              # …except this one's colour
```

An export style's `title:` (`fromPage:`) means something else and is not used here.

#### Units

On a slide the text shrinks to fit its box, so a length written in **`em`** (times the text's size) is the one to use: it shrinks with the text and keeps the slide in proportion. A length in **`pt`**, or a bare number, is points, as in an export style. Gaps in points stay that size however small the text gets; a heading's `size` in points is the exception, described above. `cm`, `mm` and `in` are not used on slides. `lineHeight` is a plain number, as in an export style.

#### One box at a time

Every region takes the spacing settings (`lineHeight`, `spaceAfter`, `firstLineIndent` and `list:`) for its own text only, over the theme's:

```yaml
    layouts:
      title-content:
        regions:
          body: { lineHeight: 1.15, spaceAfter: 0.4em, list: { spacing: 0.2em } }
```

#### How this differs from an export style

A slide is not a page, so a few things work differently:

- The slide's title and subtitle are styled with `title:` and `subtitle:`, not `h1` and `h2`: on a slide the largest heading is the title whatever its level, and it sits in a box of its own.
- An export style's lengths in `cm` or `in` have no meaning on a slide, whose size is fixed; use `em` or `pt`.
- When text is made smaller to fit its box (`fit: shrink`), the spacing and the headings' sizes are part of the reckoning: wider spacing or larger headings give smaller text, and tighter spacing larger.

All of these carry over to PowerPoint and OpenDocument presentations when those exports come (as fonts, sizes, line spacing, space before and after a paragraph, and indents), so they are not CSS and the preview does not warn about them. If you set the same things in `css:`, through the variables the slides use (`--lh`, `--para`, `--indent`, `--item`, `--list`, and `--tlh` for a title box's line height), the CSS wins in the preview, the PDF and the HTML.

### Writing your own layout

A layout is a list of named boxes, **regions**, each placed with four numbers: `at: [x, y, width, height]`, in percent of the slide. That is the whole model:

```yaml
presentation-themes:
  Church:
    layouts:
      trio:
        regions:
          title:  { at: [5, 5, 90, 15], size: 36, bold: true, valign: middle }
          left:   { at: [5, 25, 28, 65], side: left }
          middle: { at: [36, 25, 28, 65], holds: [text] }
          right:  { at: [67, 25, 28, 65], side: right }
```

Use it with `:::: {layout=trio}` or from a rule. A region takes the blocks it **holds**: by default what its name says (`title`, `subtitle`, `body`, `left`, `right`, `image`, `images`, `caption`), or what you list in `holds:`. `side: left` or `right` makes it take blocks of that side.

Region settings: `at`, `holds`, `side`, `font`, `size` (pt), `color`, `bold`, `italic`, `align` (`left`, `center`, `right`, `justify`), `valign` (`top`, `middle`, `bottom`), `background`, `padding` (percent of the slide's width), `fit` (`shrink`, the default for text, makes text smaller until it fits; or `none`), `grid` (arrange several images to fill the box), `lineHeight`, `spaceAfter`, `firstLineIndent` and `list:` (see [One box at a time](#one-box-at-a-time)), and `css`. A region set to `null` is taken away from a layout you start from.

### CSS, and what will carry over

`css:` on a theme (a whole stylesheet: slides are `.slide`, with `.layout-NAME`, and boxes are `.r.r-NAME`), on a layout, or on a region (declarations such as `border-left: 4px solid red`) can do anything a web page can. It shows in the preview, the PDF and the HTML, but **not** in PowerPoint or OpenDocument files when those formats come: they only have boxes, positions, fonts and colours. The preview warns you when a theme uses CSS. A theme made only of regions and the settings above carries over completely.
