---
order: 2
---

# The window

A Cave Notes window has a title bar with tabs, the page sidebar on the left, the page in the middle and the outline sidebar on the right.

## The title bar

- **Tabs.** Each tab shows one workspace (or one file opened on its own). A tab wears the workspace's accent colour and icon, which you choose in Workspace Preferences. `Ctrl+T` opens a new tab, `Alt+1`…`Alt+9` jump to a tab, and dragging a tab out of the window opens it in a window of its own. The **+** beside the tabs opens a workspace or a folder.
- **Back and Forward** move through the pages you opened in this tab (`Alt+Left`, `Alt+Right`). Right-click either button for the list.
- **History** lists the recent undo steps, messages and automation runs.
- **Plugins** lists the rules and plugins that change the selected text; see [Plugins](../automation/plugins.md).
- The **outline** button shows or hides the right sidebar.
- **The main menu** (the button at the far right) has New Page, Open Folder…, Export Page…, Preferences…, Keyboard Shortcuts and Help. The row of small buttons at its top is **Undo**, **Redo**, **Page History** (earlier versions of the page) and **Undo Last Move or Rename**.

## The page sidebar

The left sidebar has two panes, switched at its top: **Pages**, the page tree, and **Search** (`Ctrl+Shift+F`), which searches every page with words and [queries](../organizing/queries.md).

Above the tree is the **New page** button (`Ctrl+N`) with an arrow for where the new page goes: inside the open page, beside it, or at the top level. Right-click a page in the tree for everything else you can do with it: rename (`F2`), move, duplicate, set an icon or properties, open it in a new tab, reveal it in the file manager, move it to the trash.

Branches you have not used for a few seconds fold away by themselves, so the tree stays short (Preferences can turn this off or change the wait); the branch of the open page never folds. The bars at the bottom of the sidebar show the index being built, one per workspace.

`F9` shows or hides the page sidebar.

## The page

The editor shows the page formatted, and shows the Markdown marks only where you are typing; see [Editing a page](../writing/editing.md). The `</>` button at its top right shows the plain Markdown source instead (on a view file: its settings and properties as text). Beside the zoom controls at the top left, the two arrow buttons jump to the very top and the very bottom of the page; just after a jump, the button you used takes you back to where you were.

The **sub-page bar** at the bottom of the page lists the page's sub-pages, and can show every file in its folder: notes and files of other kinds (pictures, PDFs, documents), which open in their own programs.

## The outline sidebar

The right sidebar (`Shift+F9`) has tabs:

- **Outline**: the headings of the page; click one to go there. Numbered lists are listed too, in a lighter colour (a preference turns this off).
- **Links**: the pages and web addresses this page links to, the pages that link to it, and links into other workspaces.
- **Notes**: the highlights and comments of the page, when it has any; see [Highlights and comments](../writing/comments.md).
- **Preview** and **Find**: on a page with database views, the record chosen in a view and a search through all of a view's records; see [Choosing a record](../organizing/views.md#choosing-a-record-preview-and-find). A view file has only these two tabs.

At the bottom it counts the words of the page (or of the selection) and, when the page names an export style, its pages.

## Help and preferences

`F1` opens Help: this documentation, the keyboard shortcuts, the logs and **About**. `Ctrl+,` opens [Preferences](../workspaces/preferences.md), with a tab for the app and one for the workspace.

On a phone the sidebars and the menu fold into one drawer; see [The Android app](../the-app/android.md).
