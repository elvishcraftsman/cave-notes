---
order: 2
---

# Presentations

Any page can be a presentation. Put `presentation: true` in its properties (the YAML at the top), and `presentationTheme:` to name a theme (without it, the first theme, **Clean**, is used):

```yaml
---
presentation: true
presentationTheme: Clean
---
```

In a presentation, the outline in the right sidebar lists the **slides** instead of the headings: each is a small card with its number, its title and the start of its text, the current one is outlined, and a click goes to it.

That is all there is to it: the theme decides how the slides look, and the page gets a **Present** button beside the Plugins button.

`presentationTheme:` alone does not make a page a presentation: it only says how the page's slides look, so a page that is not a presentation can have one too (see the next section). A page that was made a presentation with `presentationTheme:` alone, before there was a `presentation:` property, needs `presentation: true` added. **Preview slides…** shows the slides one at a time and lets you change the theme and the layout of each slide; **Present** (or **Present full screen**) shows them full screen in a window of their own (Right and Down arrows, Page Down, Space or a click go to the next slide; Left and Up arrows, Page Up or Backspace go back; `Esc` ends the show). The preview takes the same keys; **Export as PDF…** and **Export as HTML…** save a file with the pictures inside. PowerPoint (`.pptx`) and OpenDocument (`.odp`) export are planned; everything here is designed so that it will carry over.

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
| **Page only** | The page in a Word, OpenDocument or PDF file, as if the slide blocks were not there: nothing of them is printed or listed in a `${toc()}`. This is what you get unless you choose another. |
| **Page with slide text** | The same, with the text of the slide blocks where they stand, in the page's export style. |
| **Slides only** | The slides alone, as a PDF or an HTML page, as **Export as PDF…** and **Export as HTML…** in the Present menu make them. |
| **Page, then slides** | One PDF: the page in its export style, without the slide blocks, then the slides, each on a page of its own at the slide size. |

## Slides

A horizontal rule on a line of its own, `---`, ends a slide. So does `+++` on a line of its own, the line that starts a new page in a Word, OpenDocument or PDF export, so the same page can be exported both ways. A `---` or `+++` inside a code block, a table or the properties is not a break. Inside a `::: name` block (such as `left` or `right`, below), a `---` on a line of its own **does** start a new slide, but a `+++` or a heading does not. A `---` right under a line of text ends the slide too: in a presentation or a `::: slide` block it is not the underline of a heading, as it is elsewhere in Markdown.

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

## More about slides

- [Presenting](presentations/presenting.md): full screen, the presenter's view and screens
- [Themes and layouts](presentations/themes-and-layouts.md): how slides look, and writing your own
