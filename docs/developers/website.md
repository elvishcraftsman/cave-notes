---
order: 3
---

# The website

The website (a home page and this documentation) is built from the `docs` folder by the scripts in `site/`, into plain HTML that GitHub Pages serves at `https://elvishcraftsman.github.io/cave-notes/`.

```sh
cd site
npm ci                 # once
npm run build          # builds into site/dist
npm run serve          # look at it: http://localhost:8080/cave-notes/
./publish.sh           # build, then push the result to the gh-pages branch
```

Once, on GitHub: **Settings → Pages → Build and deployment → Deploy from a branch**, branch `gh-pages`, folder `/ (root)`.

## How the documentation becomes pages

- Each page keeps its place in the tree: `organizing.md` becomes `/docs/organizing/` and `organizing/views.md` becomes `/docs/organizing/views/`. Pages are ordered by their `order:` property, as in the app.
- Headings get the same ids the app gives them, so a link like `views.md#view-settings` works in both places. A link to a page or heading that does not exist stops the build, and a test (`apps/desktop/test/docs-links.test.ts`) checks the same while the app is tested, together with every page and heading the app's own code opens.
- The home page is `site/home.mjs`. The look (`site/assets/site.css`) follows the app's own: its colours, fonts, icons and accent shades.

## Moving or renaming a documentation page

Change the links to it in the other pages, and the places in the code that open it: `apps/desktop/src/renderer/helpTopics.ts` (the Help window's list) and any `{ page, heading }` help link. The test above lists whatever still points at the old place.
