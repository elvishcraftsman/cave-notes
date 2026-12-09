---
order: 1
---

# Presenting

## Presenting, screens and the presenter's view

**Preferences, Presentations** chooses the screen the slides are shown on (*Automatic* takes a screen other than the one the app is on, when there is one; *Ask each time* lists the screens by their names and sizes each time you present, with a box to keep the one you pick). `Esc` in the slides ends the show.

While you present, a **presenter's view** shows you the slide on the screen, your notes for it and a clock, and lets you move the slides. It comes in two forms:

- **The presenter pane**, in this window. A page that only has a few `::: slide` blocks always gets it: the pane opens by itself when you present, and goes when the show ends. For a presentation page, switch on **Presenter's view for presentations** and choose **Show it in: A pane in this window**.
- **The presenter window**, a window of its own with the slide on the screen, the next one, your notes and a clock: for a presentation page, switch on **Presenter's view for presentations** and choose **Show it in: Its own window**. **Presenter window on** chooses its screen (by default the one with the app). With one screen only, the slides fill it and this window is behind them (`Alt+Tab` reaches it).

### The presenter pane

The pane is along the **bottom of the page** or in the **right-hand sidebar** (**Presenter pane at** in the preferences, or the button in the pane itself, which moves it there and then). At the bottom it is a tab beside the page's sub-pages; in the sidebar, a tab beside the outline and the links. It opens on its own tab, and the other tabs stay a click away while you present.

It shows:

- **The slides**, all in one strip and each as large as the pane allows: across the pane at the bottom of the page, down it in the sidebar. The slide on the screen is highlighted (with the letters of its notes) and comes to the front of the strip, with the next one after it, then the rest. Scroll the strip to look ahead or back (at the bottom the mouse wheel scrolls it sideways); click a slide to show it.
- **The notes** of the slide on the screen, lettered as on the slide (see [Notes for the presenter](../presentations.md#notes-for-the-presenter)), in a box of their own that scrolls: at the right of the strip at the bottom, below it in the sidebar.
- **The controls**: back and on (‹ ›), the slide's number, the time since the show started, the button that moves the pane, and **End**, which ends the show.

The pane and the slides follow each other: a slide changed in the slides (keys, a click) shows in the pane, and one picked in the pane shows on the screen. With the keyboard in the pane, the arrow keys, `Page Up`/`Page Down`, `Home` and `End` move the slides too.

## Screens on Wayland

A program on Wayland cannot choose where its window goes, so choosing a screen works differently there: the slide window asks the browser engine for full screen on the chosen screen. If that is not available the window opens full screen on whichever screen the desktop picks. To get exact placement, start the app with `--ozone-platform=x11`, which runs it through XWayland.
