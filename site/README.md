# The Cave Notes website

A home page and the documentation (`docs/` at the top of the repository), built into plain HTML for GitHub Pages.

```sh
cd site
npm ci                 # once
npm run build          # builds into site/dist
npm run serve          # look at it: http://localhost:8080/cave-notes/
./publish.sh           # build and push to the gh-pages branch
```

- `build.mjs` turns every page of `docs/` into `docs/<path>/index.html`, keeping the documentation's tree, its `order:` and
  the app's heading ids, so `page.md#heading` links work on the site as they do in the app. A broken link stops the build.
- `home.mjs` is the home page. `assets/` holds the CSS and the small script (theme, search, page tree, copy buttons).
- Icons come from the app's own Lucide set; fonts (Cantarell, Source Code Pro) are bundled, so the site loads nothing from
  other servers except Mermaid, on the one page that has a diagram.
- The site is served at `/cave-notes/`; `404.html` uses that as its base. For a domain of your own, build with
  `SITE_BASE=/ npm run build`.

Once, on GitHub: **Settings → Pages → Build and deployment → Deploy from a branch → `gh-pages`, `/ (root)`**.
