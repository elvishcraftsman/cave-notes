#!/usr/bin/env bash
# Build the website and put it on the gh-pages branch of the GitHub repository, which GitHub Pages serves.
#
#   site/publish.sh            build, then push to the gh-pages branch of the "origin" remote
#   site/publish.sh --no-push  only build (the result is in site/dist; open site/dist/index.html or run `npm run serve`)
#
# Once, in the repository's settings on GitHub: Pages -> Build and deployment -> Source: Deploy from a branch ->
# Branch: gh-pages, folder / (root). The site is then at https://elvishcraftsman.github.io/cave-notes/
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -d node_modules ]; then npm ci --no-audit --no-fund; fi
node build.mjs

[ "${1:-}" = "--no-push" ] && exit 0

url=$(git -C .. remote get-url origin)
rev=$(git -C .. rev-parse --short HEAD)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp -r dist/. "$work/"
cd "$work"
git init -q -b gh-pages
git add -A
git -c user.name="$(git -C "$OLDPWD/.." config user.name || echo 'Cave Notes')" -c user.email="$(git -C "$OLDPWD/.." config user.email || echo 'noreply@example.com')" commit -q -m "Website built from $rev"
# the branch holds only the latest build, so it is replaced each time
git push -f "$url" gh-pages
echo "Published. GitHub Pages updates the site within a minute or two."
