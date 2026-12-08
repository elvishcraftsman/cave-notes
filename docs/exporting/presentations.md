---
order: 2
---

# Presentations

Any page can be a presentation. Put `presentation: true` in its attributes (the YAML at the top), and `presentationTheme:` to name a theme (without it, the first theme, **Clean**, is used):

```yaml
---
presentation: true
presentationTheme: Clean
---
```

In a presentation, the outline in the right sidebar lists the **slides** instead of the headings: each is a small card with its number, its title and the start of its text, the current one is outlined, and a click goes to it.

That is all there is to it: the theme decides how the slides look, and the page gets a **Present** button beside the Plugins button.

`presentationTheme:` alone does not make a page a presentation: it only says how the page's slides look, so a page that is not a presentation can have one too (see the next section). A page that was made a presentation with `presentationTheme:` alone, before there was a `presentation:` attribute, needs `presentation: true` added. **Preview slides…** shows the slides one at a time and lets you change the theme and the layout of each slide; **Present** (or **Present full screen**) shows them full screen in a window of their own (Right and Down arrows, Page Down, Space or a click go to the next slide; Left and Up arrows, Page Up or Backspace go back; `Esc` ends the show). The preview takes the same keys; **Export as PDF…** and **Export as HTML…** save a file with the pictures inside. PowerPoint (`.pptx`) and OpenDocument (`.odp`) export are planned; everything here is designed so that it will carry over.

## Slides in an ordinary page

A page that is not a presentation can still have slides: put them in blocks marked `slide`.

```markdown
# Lesson three

Notes for the class, as usual.

::: slide
# Grace
## A short introduction

---

# Three points

- It is a gift
- It is not earned
:::

More notes.
```

Only what is in the `::: slide` blocks is slides; the rest of the page is not. Inside a block, slides are separated the way a presentation's are (below): by `---`, `+++`, or a heading after something that is not a heading. Each block starts a new slide, and a page can have as many blocks as it needs. A `::: slide` block can be in a list item too (indent its colon lines to the item's text).

A page with slide blocks gets the **Present** button: the preview, **Present** and the slide exports go through its slides one by one, in the page's `presentationTheme` if it has one. Each block has a **Preview** button at the end of its opening `::: slide` line: it opens the preview at that block's first slide. Presenter's notes (`[^note]`, below) in the blocks work as they do in a presentation. The outline in the sidebar still lists the page's headings.

**Export Page…** on such a page asks what to export:

| Choice | What you get |
|---|---|
| **The page** | The page in a Word, OpenDocument or PDF file, as for any page. The slide blocks are part of it, as ordinary text. |
| **The slides** | The slides alone, as a PDF or an HTML page, as **Export as PDF…** and **Export as HTML…** in the Present menu make them. |
| **The page, with the slides after it** | One PDF: the page in its export style, then the slides, each on a page of its own at the slide size. |

## Slides

A horizontal rule on a line of its own, `---`, ends a slide. So does `+++` on a line of its own, the line that starts a new page in a Word, OpenDocument or PDF export, so the same page can be exported both ways. A `---` or `+++` inside a code block, a table or the attributes is not a break. Inside a `::: name` block (such as `left` or `right`, below), a `---` on a line of its own **does** start a new slide, but a `+++` or a heading does not. A `---` right under a line of text ends the slide too: in a presentation or a `::: slide` block it is not the underline of a heading, as it is elsewhere in Markdown.

**Blank slides.** Nothing but white space before a `---` (or `+++`), after one, or between two, is a blank slide: the theme's background and nothing on it. So `---` twice, with only an empty line between, puts a blank slide there, and a `---` at the end of a `::: slide` block adds a blank slide after the block's last one. Footnotes written after the last `---` are not a slide.

A heading that comes after something that is not a heading starts a new slide by itself, so a rule is not needed there. A heading right after another heading (a title and its subtitle) stays on the same slide, and so do headings inside a `left` or `right` block.

```markdown
# Grace
## A short introduction

---

# Three points

- It is a gift
- It is not earned
- It changes us

---

# The mosaic

![The floor](floor.jpg)

*Floor mosaic, fourth century*
```

## What a slide holds

Every block of a slide is one of these **kinds**, and the kinds decide the layout:

| Kind | What it is |
|---|---|
| `title` | The larger heading of the slide (its highest heading level) |
| `subtitle` | A smaller heading, after the title |
| `text` | Anything else: paragraphs, lists, quotes, code, tables. Neighbouring pieces are one block |
| `quote` | A quotation (`> …`) that is all the slide has, besides perhaps a title and the line saying who said it |
| `text-left`, `text-right` | Text in a block marked `left` or `right` (below) |
| `landscape`, `portrait` | An image, by its shape (wider than tall, or taller than wide) |
| `caption` | An all-italic paragraph right after an image, or a block marked `caption`; on a quote slide, a paragraph right after the quotation that starts with a dash (`— Augustine`) |

**Left and right.** Put text or images in a block named `left` or `right`, in the same notation as other styled blocks (see [Export styles](export-styles.md)):

```markdown
::: left
Things we know.
:::

::: right
![The map](map.png)
:::
```

**A column, or an alignment.** In an export, `right` is a paragraph style that right-aligns text; on a slide it means the right-hand column. So a plain `left` or `right` block does whichever the slide can: it goes into that side's column when the slide's layout has one (as `compare` does), and otherwise its text stays where it is and is aligned to that side. A page therefore reads the same as slides and as a Word or PDF file. To say exactly which you mean, use one of these:

| Block | On a slide | In an export |
|---|---|---|
| `::: right`, `::: left` | That side's column if the layout has one; otherwise aligned to that side | Right-aligned (`right`); nothing (`left`) |
| `::: column-right`, `::: column-left` (or `::: {side=right}`) | Always that side's column. A layout without one puts the text with the rest, as it is | Ordinary text |
| `::: align-right`, `::: align-left`, `::: align-center`, `::: align-justify` (or `::: {align=right}`) | Always aligned, never a column, and the layout is chosen as if the block were not there | Aligned the same way |
| `::: center` | Centred | Centred |
| `::: noindent` | No first-line indent | No first-line indent |

Only a `left`/`right` or `column-…` block counts as a side when a layout is chosen (`sides:` in the rules, below). Several names combine, and an `align-…` one wins over the alignment a `left` or `right` would give: `::: right align-center` is the right column when there is one and centred text when there is not.

```markdown
Does he think that he has Christ, … he dares to set up another altar

::: align-right
—Cyprian
:::
```

A single image can say its side with `{.left}` or `{.right}` after it: `![The map](map.png){.right}`. `{.portrait}` and `{.landscape}` set its shape when it cannot be told from the file.

## Notes for the presenter

A footnote whose label begins with `note` is a presenter's note: `[^note]`, `[^note2]`, `[^note-intro]`. Write the text anywhere in the page, such as right under its slide:

```markdown
# Grace

It is a gift[^note], not a wage.

[^note]: Pause here. Ask who has read Romans 4.
```

Notes never show on the slides the audience sees. In the presenter window and the presenter pane each one appears as a small superscript letter in the text where it is referred to (**a**, **b**, … **z**, **aa**, **ab**, …, starting again on each slide), without taking up any room, so the lines break exactly as they do on the audience's screen, and its text is listed under the slide. Other footnotes are not shown on slides.

## Presenting, screens and the presenter's view

**Preferences, Presentations** chooses the screen the slides are shown on (*Automatic* takes a screen other than the one the app is on, when there is one; *Ask each time* lists the screens by their names and sizes each time you present, with a box to keep the one you pick). `Esc` in the slides ends the show.

While you present, a **presenter's view** shows you the slide on the screen, your notes for it and a clock, and lets you move the slides. It comes in two forms:

- **The presenter pane**, in this window. A page that only has a few `::: slide` blocks always gets it: the pane opens by itself when you present, and goes when the show ends. For a presentation page, switch on **Presenter's view for presentations** and choose **Show it in: A pane in this window**.
- **The presenter window**, a window of its own with the slide on the screen, the next one, your notes and a clock: for a presentation page, switch on **Presenter's view for presentations** and choose **Show it in: Its own window**. **Presenter window on** chooses its screen (by default the one with the app). With one screen only, the slides fill it and this window is behind them (`Alt+Tab` reaches it).

### The presenter pane

The pane is along the **bottom of the page** or in the **right-hand sidebar** (**Presenter pane at** in the preferences, or the button in the pane itself, which moves it there and then). At the bottom it is a tab beside the page's sub-pages; in the sidebar, a tab beside the outline and the links. It opens on its own tab, and the other tabs stay a click away while you present.

It shows:

- **The slides**, all in one strip and each as large as the pane allows: across the pane at the bottom of the page, down it in the sidebar. The slide on the screen is highlighted (with the letters of its notes) and comes to the front of the strip, with the next one after it, then the rest. Scroll the strip to look ahead or back (at the bottom the mouse wheel scrolls it sideways); click a slide to show it.
- **The notes** of the slide on the screen, lettered as on the slide (see [Notes for the presenter](#notes-for-the-presenter)), in a box of their own that scrolls: at the right of the strip at the bottom, below it in the sidebar.
- **The controls**: back and on (‹ ›), the slide's number, the time since the show started, the button that moves the pane, and **End**, which ends the show.

The pane and the slides follow each other: a slide changed in the slides (keys, a click) shows in the pane, and one picked in the pane shows on the screen. With the keyboard in the pane, the arrow keys, `Page Up`/`Page Down`, `Home` and `End` move the slides too.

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

A theme styles its text with the same entries an [export style](export-styles.md) uses — `body:`, `h1` … `h6` and `list:` — and they mean the same things. Everything here is for the whole theme, in every layout; a region can still set its own (see [One box at a time](#one-box-at-a-time)).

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

## Pictures

A picture written at the end of a line of text goes on the right of that text, and one at the start of it on the left:

```markdown
Consumerism and comfort![sofa](<sofa.jpg>)
```

(A picture in the middle of a sentence, or in a list item or quotation, stays where it is.) In the slide layouts `image-left` and `image-right` the picture sits against the edge of the slide, and the title and text make room for it.

**Size.** By default a picture is scaled to fit a box as tall as the slide and `imageWidth` percent of its width (55; set `imageWidth:` in the theme to change it). A landscape picture therefore takes 55% of the width; a portrait one is scaled up until it takes that much or the whole height. In the preview, the **Expand to slide height** button makes it as tall as the slide (and **Shrink** goes back); it is grayed out when that would change nothing, as with a tall portrait picture. It is written as `fit=tall`.

**Settings** go in braces after the picture:

```markdown
![sofa](sofa.jpg){.right crop="[10%, 0, 5%, 0]" width=40% fit=tall}
```

| Setting | Meaning |
|---|---|
| `.left`, `.right` | which side the picture is on |
| `crop="[left, top, right, bottom]"` | what to cut off, in `%`, `px`, `in` or `mm` (no unit: `px`). Measured on the picture itself; an inch is 96 of its pixels. |
| `width=`, `height=` | a size of its own, measured on the slide (a 16:9 slide is 13.33 × 7.5 in); `%` is of the slide's width or height |
| `fit=tall` | as tall as the slide |
| `.background` | the picture is the slide's background (see below) |
| `dim=40%` | darken a background picture |

**Crop and size…** in the preview opens the picture with a frame to drag, the four numbers in the unit you like, and a live view of the slide.

## A picture behind the slide

```markdown
![](mountains.jpg){.background dim=35%}
```

fills the whole slide behind its text (`dim` darkens it so the text can be read). In the preview, **Use as background** does the same to a picture already on the slide.

## Presenter's notes

`[^note]`, `[^note2]`, … are the presenter's notes. In the editor they are lettered a, b, c … afresh on each slide, as in the presenter's window, and they take no part in the numbering of the other footnotes.

## Screens on Wayland

A program on Wayland cannot choose where its window goes, so choosing a screen works differently there: the slide window asks the browser engine for full screen on the chosen screen. If that is not available the window opens full screen on whichever screen the desktop picks. To get exact placement, start the app with `--ozone-platform=x11`, which runs it through XWayland.
