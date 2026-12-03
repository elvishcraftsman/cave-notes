---
order: 5
---

# Diagrams

A diagram written as text, in [Mermaid](https://mermaid.js.org), is drawn as a picture in the page. Write a fenced block with the language `mermaid`:

````
```mermaid
flowchart TD
  A([Start]) --> B{Ready?}
  B -->|yes| C[Ship it]
  B -->|no| D(Wait)
  D --> B
```
````

Or type `/diagram` at the start of a line and choose **Diagram (Mermaid)**: a small flowchart to start from, with the cursor in its text. Move the cursor away and the text becomes the diagram. The text stays in the page as it is, so the page is still plain Markdown, and Obsidian (and GitHub, and many other programs) draw the same block the same way.

Mermaid draws many kinds of diagrams: flowcharts, sequence diagrams, class, state and entity–relationship diagrams, Gantt charts, timelines, mind maps, pie charts and more. See [its documentation](https://mermaid.js.org/intro/) for how to write each one.

## Editing

| To | Do |
|---|---|
| Change the diagram | click into it with the keyboard, double-click it, or the `</>` button at its top right; it shows its text until the cursor leaves |
| Delete it | right-click ▸ **Delete Diagram** (Undo brings it back) |

A diagram with a mistake in it says, in plain words, what is wrong and on which line of its text, and for the common mistakes how to write it instead. For example, a box whose words have spaces in them needs a short id and its words in brackets, and after that it is just its id:

````
```mermaid
flowchart LR
  Definitely Scripture --- Definitely not Scripture
  Definitely not Scripture --- Maybe Scripture
```
````

is a mistake: words with spaces can't stand on their own. Mermaid reads it written this way, as three boxes joined by lines:

````
```mermaid
flowchart LR
  A[Definitely Scripture] --- B[Definitely not Scripture]
  B --- C[Maybe Scripture]
```
````

The message shows the lines written that way (the same words always become the same box), and **Use this** puts them into the page (Undo takes it back). Click the message to go to that line and fix it. **Mermaid's message** under it unfolds what Mermaid itself said.

A diagram can be part of a list item, so the list goes on after it: see [Code blocks ▸ In a list](code-blocks.md#in-a-list).

Diagrams follow the app's light or dark theme. Mermaid itself is loaded the first time a page has a diagram, so it does not slow down starting the app.

## Diagrams and canvases

A diagram and a [canvas](canvas.md) do different jobs:

- A **diagram** is text. Mermaid places every box itself: you say what joins what, never where it goes. It is quick to write, sits inside a page, and has kinds of diagram a canvas cannot draw (sequence diagrams, Gantt charts and the rest).
- A **canvas** is a page of its own where you put every card by hand, and its cards can be pages, pictures and web links as well as text.

### Convert to Canvas

A flowchart (`flowchart …` or `graph …`) can be made into a canvas, to go on arranging it by hand: the canvas button at the diagram's top right, or right-click ▸ **Convert to Canvas…**. It asks for a name and makes a new canvas where a new page would go, laid out as Mermaid drew the diagram, then opens it in a new tab.

- every box becomes a note card with its text, and its shape where a canvas has one (rectangle, rounded, pill, ellipse, diamond; other shapes become rounded cards);
- every link becomes an arrow, with its label, and with arrow heads as in the diagram (`---` none, `<-->` both ends); a dotted link (`-.->`) becomes a dashed arrow and a thick one (`==>`) a thicker arrow;
- two links between the same two boxes go round different sides, so both can be seen;
- every `subgraph` becomes a group around its cards;
- colours are kept: fills and borders from `style A fill:#…,stroke:#…` and from classes (`classDef`, `A:::name`), and the colour, width and dashes of links from `linkStyle`. Colours have to be written as `#rgb` or `#rrggbb`.

The diagram stays in the page as it was. The two are not linked afterwards: changing one does not change the other. Text colours, fonts, rounded corners given in styles, and click actions are not carried over.

## In exports

A page exported as PDF, Word or OpenDocument, or shown as slides, has its diagrams as pictures: on a white page, in Mermaid's light colours, whatever the app's theme. In a PDF and on slides they stay sharp at any size; Word and OpenDocument get a picture at twice the size it is printed, to look clean on paper. A diagram wider than the page is made smaller to fit it. The export preview shows them as they will be printed.

A diagram with a mistake in it is printed as its text. So is one that cannot be made into a picture for Word or OpenDocument (a few kinds of Mermaid diagram draw their labels in a way that cannot be turned into a picture); in a PDF it is still drawn.

## Limits

- Only flowcharts can be converted to a canvas.
