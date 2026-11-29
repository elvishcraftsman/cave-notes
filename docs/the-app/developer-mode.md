---
order: 5
---

# Developer mode and themes

Cave Notes is a web page in a window, so its look is CSS and its parts are HTML. **Developer mode** lets you see them, and **custom CSS** lets you change them, for a colour you like better, a bigger text, or a whole theme.

## Developer mode

Turn it on in **Preferences → Developer**. It is off by default.

- Every right-click menu gets an **Inspect** item at its end. It opens the developer tools (the same ones as in a web browser) on the element you right-clicked, so you can read its HTML, see which CSS rules apply to it, and try out changes. This works in the menus the app draws for pages, tabs, the page tree, search results, the children bar and views, in the canvas menu, and in the editor's formatting menu. Some menus open from a button rather than a right-click (the main menu, for one); those have no Inspect item, because there is no element under the pointer to point at. Right-click the button instead.
- **F12** or **Ctrl+Shift+I** shows and hides the developer tools; so does **View → Developer Tools** in the menu bar, and the button in Preferences → Developer.
- Changes made in the developer tools last until the window is reloaded or the app is restarted. To keep a change, put it in your custom CSS.

Turning developer mode off hides the items and closes the developer tools.

## Custom CSS

Cave Notes reads two optional files and applies them on top of its own styles:

| File | Applies to |
|---|---|
| `custom.css` in the **app config folder** (the *app-config/.cave-notes* folder in the app's data folder; **Preferences → Developer → Edit the app's custom.css** opens it, making the file if it is not there) | every window and workspace |
| `custom.css` in a **workspace's `.cave-notes` folder** (**Edit this workspace's custom.css**) | only while a tab of that workspace is shown; applied after the app's file, so it wins |

A saved change shows in the open windows within a couple of seconds, with no restart. A file bigger than 1 MB is cut off at 1 MB. **Preferences → Developer → Use custom CSS** turns both files off without deleting them, and so does starting with `--safe-mode` (for that start only), which is the way out of a stylesheet that made the window unusable.

The CSS can only style the page: it cannot load anything from the internet (the page's security policy allows only pictures from the app, from your workspace, and `data:` addresses) and it cannot run code. `@import` of a web address does not work; paste what you need into the file. Because a workspace's file travels with the workspace (through sync, or a shared folder), only keep what you would be glad to see on every computer that opens it.

### Changing the colours

The look is made of CSS variables, set on `:root`, once for the dark look and once for the light one. Change them with the same selectors, which are more specific than a plain `:root` (a plain `:root { … }` rule loses against them):

```css
:root[data-theme='dark']  { --view-bg: #1b1b1b; --sidebar-bg: #222222; }
:root[data-theme='light'] { --view-bg: #fffdf7; }
```

The variables, with their meaning:

| Variable | What it colours |
|---|---|
| `--window-bg`, `--window-fg` | the window behind everything, and its text |
| `--view-bg`, `--view-fg` | the page you write in, and its text |
| `--headerbar-bg`, `--headerbar-fg`, `--headerbar-border` | the title bar and the tab strip |
| `--sidebar-bg`, `--sidebar-border` | the page and outline sidebars |
| `--popover-bg`, `--dialog-bg` | menus, and dialogs |
| `--entry-bg` | text boxes |
| `--card-bg` | cards, and the rows of tables in views |
| `--border` | lines and outlines |
| `--dim-fg` | quiet text: hints, captions |
| `--hover-bg`, `--active-bg`, `--selected-bg` | what is under the pointer, pressed, and selected |
| `--accent-bg`, `--accent-fg`, `--accent-color` | the accent: buttons and highlights, the text on them, and accent-coloured text |
| `--destructive-bg`, `--destructive-color` | delete buttons and warnings of loss |
| `--success-color`, `--warning-color` | good and cautionary messages |
| `--shadow`, `--toast-bg`, `--scroll-thumb` | shadows, the pop-up messages, and scroll bars |

Not colours, and the same in both looks:

| Variable | What it sets |
|---|---|
| `--ui-font`, `--mono-font`, `--serif-font` | the typefaces of the interface, of code, and of the serif style of pages |
| `--editor-font`, `--editor-font-size` | the typeface and size of the text of pages (the size is set on the page itself by Preferences → Appearance, so a rule of yours needs `!important` to win) |
| `--radius`, `--radius-lg`, `--radius-bar` | how round corners are |

**The accent follows the workspace.** Each workspace can choose its own accent colour, and the app sets `--accent-bg`, `--accent-fg`, `--accent-color` and the title bar's colours on the page itself for the tab being shown. A rule in your file loses against that unless it says `!important`:

```css
:root { --accent-bg: #c05621 !important; --accent-fg: #fff !important; }
```

Doing so gives up the per-workspace accents. To keep them, leave the accent alone.

### Changing the layout and shapes

Any CSS works, using the selectors you find with Inspect. For example, fully rounded buttons:

```css
.pill-button { border-radius: 999px; }
```

Two things to know:

- **Only the variables above, `data-theme`, `data-developer-mode` and the fonts are kept stable.** Class names and the shape of the HTML belong to the app, and a new version may change them; a stylesheet that depends on them may need an update after an app update. Safe mode and *Use custom CSS* are the way out when one does.
- The editor's text is drawn by its own parts (CodeMirror, inside `.cm-editor`); style it through `.cm-editor`, `.cm-content` and `.cm-line` selectors.

### Sharing a theme

A theme is just a `custom.css`. To share one, send the file; whoever receives it puts it in their app config folder (or a workspace's `.cave-notes` folder, to give a workspace its own look) and turns on *Use custom CSS*. A theme that changes only variables keeps working across versions best.

## On Android

The Android app has no developer mode and no custom CSS.
