---
order: 6
---

# HTML in a page

A page can hold HTML as well as Markdown. How much of it is drawn depends on where it is written.

## In a line of text, or a block of its own

A few tags are drawn right in the page, the way Markdown is: the tags hide until the cursor comes to them.

```
Press <kbd>Ctrl</kbd>+<kbd>S</kbd>. H<sub>2</sub>O, x<sup>2</sup>, <mark>marked</mark>, <u>underlined</u>,
<span style="color: teal">a colour</span>, a line<br>break.
```

A block of HTML on lines of its own (`<details>`, `<div align="center">`, a `<table>`) is drawn as well, and shows its text again
while the cursor is in it:

```
<details>
<summary>More</summary>

Hidden until opened.
</details>
```

Only plain formatting comes through: the usual text and block tags, tables, lists, `<details>`, links to the web, pictures in the
workspace, and simple styles (colours, fonts, sizes, alignment, borders, spacing). Scripts, event handlers (`onclick` and the
like), forms, frames, styles that place an element somewhere else or load something, and pictures from the internet are left
out, and a short note under the block says what was. This HTML can never cover the app's own buttons or menus.

## An ```html block: HTML with its own CSS, and scripts

For more, write a fenced block with the language `html`:

````
```html
<style>
  .card { padding: 1em; border-radius: 12px; background: #2a6; color: white; }
</style>
<div class="card">Anything HTML and CSS can draw.</div>
<script>
  document.querySelector('.card').textContent += ' Drawn at ' + new Date().toLocaleTimeString();
</script>
```
````

The block is drawn in a **sealed frame**: its CSS applies only inside it, and it can draw anything a web page can. It is as
tall as what it draws. **Edit HTML** (at its top right, when the pointer is over it) shows its text again.

What the frame cannot do, with or without scripts:

- reach the app, the window around it, your other pages, or any file (pictures of the workspace are the exception: a
  `<img src="…">` with a path in the workspace is shown);
- load or send anything over the internet, post a form, or go to another address;
- open windows or dialogs, or keep anything in the browser's storage.

A script can ask for the page it is in: `await cave.page()` gives its `title`, `path` and `properties` (the attributes at
the top of the page). Use this to draw something from the page's own attributes.

### When its scripts run

Scripts run on their own in a block **you wrote in this app**. A block that came from somewhere else (by sync from another
computer, from a plugin, from a rule, or written by another program) is drawn **without its scripts**, with a **Run scripts**
button under it. Press it once you have looked at the block; after that, that block's scripts run whenever the page is
open, until the block is changed by something other than you.

A script that never stops slows only its own frame: the editor and the other blocks go on.

On Android, ```html blocks are drawn with their HTML and CSS, but their scripts run only in the desktop app.

## Limits

In a line of text or a block of its own:

- only the tags and styles listed above; `class` and `id` are left out (so HTML cannot borrow the app's own look), and
  `position`, `transform`, negative margins and anything with `url(…)` are taken out of styles;
- font sizes are capped (at 72px or 4em); in a line of text an element is never taken out of the line (`display`, `float`
  and widths are dropped there);
- pictures from the internet are not shown (a tracking picture would tell someone you opened the page); only pictures in the
  workspace;
- links go to the web, an email address or a place in the page; they open in your browser, never in the app.

In an ```html block:

- nothing outside the frame: no internet (no `fetch`, no pictures, fonts or scripts from a web address), no storage
  (`localStorage`, cookies), no forms, no new windows or dialogs, no other address; fonts and pictures can come from `data:`
  addresses or the workspace;
- the frame is at most 20,000 pixels tall;
- `cave.page()` is the only way to ask the app for anything, and it only reads;
- each block runs in a process of its own, which takes some memory: a page with dozens of them is slower to open;
- a block whose scripts have not been allowed still shows its HTML and CSS, but nothing in it runs.

Allowing a block's scripts is kept on this computer, for that block's exact text in that workspace: change the block (or let
sync change it) and it is asked about again. **Preferences → Sync and automation → Forget all approvals and refusals**
forgets it. See [What protects your computer, and the limits](../the-app/security.md) for the whole picture.

## Exporting

Word, OpenDocument and PDF exports show the text of HTML in a page, without its formatting; an ```html block is exported as
code.
