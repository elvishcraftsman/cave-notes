// Builds the Cave Notes website into site/dist: a home page and the documentation (docs/), as plain HTML, CSS and a
// little JavaScript, so it can be served by GitHub Pages or any web server. Run: node site/build.mjs
//
// The pages keep the documentation's tree: `organizing.md` and the folder `organizing/` become /docs/organizing/ and the
// pages under it. Links between .md files become links between the pages, and headings get the same ids the app gives
// them, so `page.md#heading` links work in both places.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import MarkdownIt from 'markdown-it';
import mdContainer from 'markdown-it-container';
import mdFootnote from 'markdown-it-footnote';
import hljs from 'highlight.js';
import YAML from 'yaml';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DOCS = path.join(ROOT, 'docs');
const OUT = path.join(HERE, 'dist');
const REPO = 'https://github.com/elvishcraftsman/cave-notes';
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

// ---------------------------------------------------------------------------------------------------------------------
// Icons: the same Lucide set the app uses (apps/desktop/src/renderer/components/lucide.ts)

const LUCIDE = Object.fromEntries([...fs.readFileSync(path.join(ROOT, 'apps/desktop/src/renderer/components/lucide.ts'), 'utf8').split('export const LUCIDE_TAGS')[0].matchAll(/^ {2}"([\w-]+)": "([^"]+)",?$/gm)].map((m) => [m[1], m[2]]));
function icon(name, size = 16, cls = '') {
  const d = LUCIDE[name];
  if (!d) throw new Error(`no icon ${name}`);
  const paths = d.split(/\s+(?=[mM])/).map((p) => `<path d="${p}"/>`).join('');
  return `<svg class="icon ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}
const GITHUB = '<svg class="icon" width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>';

// ---------------------------------------------------------------------------------------------------------------------
// The pages of the documentation

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** "Hello, World!" -> "hello-world": the same as the app's outline (packages/editor/src/outline.ts). */
const slugify = (text) => {
  const s = text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '').replace(/ /g, '-');
  return s === '' ? 'section' : s;
};
const plain = (text) => text.replace(/!?\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_~`]+/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

function readPages() {
  const pages = new Map();
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      if (name.startsWith('.')) continue;
      const abs = path.join(dir, name);
      if (fs.statSync(abs).isDirectory()) walk(abs);
      else if (name.endsWith('.md')) {
        const rel = path.relative(DOCS, abs).split(path.sep).join('/');
        const raw = fs.readFileSync(abs, 'utf8');
        const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw);
        const meta = fm ? YAML.parse(fm[1]) ?? {} : {};
        const body = fm ? raw.slice(fm[0].length) : raw;
        const h1 = /^# (.+)$/m.exec(body);
        const stem = rel.replace(/\.md$/, '');
        pages.set(rel, {
          rel,
          stem,
          url: `docs/${stem}/`,
          order: typeof meta.order === 'number' ? meta.order : 999,
          title: h1 ? plain(h1[1]) : path.basename(stem),
          body,
          parent: stem.includes('/') ? `${stem.slice(0, stem.lastIndexOf('/'))}.md` : null,
          children: [],
        });
      }
    }
  };
  walk(DOCS);
  for (const p of pages.values()) if (p.parent) pages.get(p.parent)?.children.push(p);
  const sort = (list) => list.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
  for (const p of pages.values()) sort(p.children);
  const top = sort([...pages.values()].filter((p) => !p.parent));
  return { pages, top };
}

const { pages, top } = readPages();
/** Pages in reading order: each page, then its sub-pages. */
const reading = [];
(function flat(list) {
  for (const p of list) {
    reading.push(p);
    flat(p.children);
  }
})(top);

/** A link from one page of the site (a folder like "docs/organizing/") to another ("docs/organizing/views/#x"). */
function relUrl(fromDir, to) {
  const [target, frag] = to.split('#');
  let r = path.posix.relative(fromDir || '.', target || '.');
  if (target.endsWith('/') && r !== '') r += '/';
  if (r === '') r = './';
  return frag ? `${r}#${frag}` : r;
}

// ---------------------------------------------------------------------------------------------------------------------
// Markdown

function highlight(code, lang) {
  const l = (lang || '').toLowerCase();
  const alias = { view: 'yaml', yml: 'yaml', sh: 'bash', zsh: 'bash', shell: 'bash', js: 'javascript', ts: 'typescript', md: 'markdown', caveignore: 'bash', gitignore: 'bash' };
  const name = alias[l] ?? l;
  if (name && hljs.getLanguage(name)) return hljs.highlight(code, { language: name, ignoreIllegals: true }).value;
  return esc(code);
}

function markdown(ctx) {
  const md = new MarkdownIt({ html: true, linkify: false, typographer: false });
  md.use(mdFootnote);
  // `::: name` blocks (slides, columns, hanging indents …): a div with the names as classes
  md.use(mdContainer, 'any', {
    validate: () => true,
    render: (tokens, idx) => {
      const t = tokens[idx];
      if (t.nesting === 1) {
        const names = t.info.trim().split(/\s+/).filter((n) => /^[\w-]+$/.test(n));
        return `<div class="cn-block ${names.map((n) => `cn-${n}`).join(' ')}">${names.length ? `<span class="cn-block-label">::: ${esc(names.join(' '))}</span>` : ''}\n`;
      }
      return '</div>\n';
    },
  });

  // headings get the app's ids
  md.core.ruler.push('heading_ids', (state) => {
    const seen = new Map();
    for (let i = 0; i < state.tokens.length; i++) {
      const t = state.tokens[i];
      if (t.type !== 'heading_open') continue;
      const text = plain(state.tokens[i + 1].content);
      const base = slugify(text);
      let slug = base;
      while (seen.has(slug)) {
        const n = (seen.get(base) ?? 0) + 1;
        seen.set(base, n);
        slug = `${base}-${n}`;
      }
      seen.set(slug, 0);
      t.attrSet('id', slug);
      ctx.headings.push({ level: Number(t.tag.slice(1)), text, slug });
    }
  });

  // links between .md pages become links between the site's pages
  md.core.ruler.push('page_links', (state) => {
    const visit = (tokens) => {
      for (const t of tokens) {
        if (t.children) visit(t.children);
        if (t.type !== 'link_open') continue;
        const href = t.attrGet('href') ?? '';
        if (/^[a-z]+:/i.test(href)) {
          t.attrSet('rel', 'noopener');
          continue;
        }
        if (href.startsWith('#')) continue;
        const [file, frag] = href.split('#');
        if (!file.endsWith('.md')) continue;
        const target = path.posix.normalize(path.posix.join(path.posix.dirname(ctx.page.rel), file));
        const p = pages.get(target);
        if (!p) {
          ctx.broken.push(`${ctx.page.rel}: ${href}`);
          continue;
        }
        t.attrSet('href', relUrl(ctx.page.url, frag ? `${p.url}#${frag}` : p.url));
      }
    };
    visit(state.tokens);
  });

  // [[Page]] in the text: shown as a wiki link, but not followed (the examples name pages of your own workspace)
  md.inline.ruler.before('link', 'wikilink', (state, silent) => {
    const src = state.src.slice(state.pos);
    const m = /^!?\[\[([^\]\n]+)\]\]/.exec(src);
    if (!m) return false;
    if (!silent) {
      const t = state.push('html_inline', '', 0);
      t.content = `<span class="wikilink">${esc(m[0])}</span>`;
    }
    state.pos += m[0].length;
    return true;
  });

  md.renderer.rules.fence = (tokens, idx) => {
    const t = tokens[idx];
    const lang = t.info.trim().split(/\s+/)[0] ?? '';
    if (lang === 'mermaid') {
      ctx.mermaid = true;
      return `<figure class="diagram"><pre class="mermaid">${esc(t.content)}</pre></figure>\n`;
    }
    const label = lang ? `<span class="code-lang">${esc(lang)}</span>` : '';
    return `<div class="code">${label}<button class="copy" type="button" title="Copy" aria-label="Copy">${icon('copy', 14)}</button><pre><code class="hljs${lang ? ` language-${esc(lang)}` : ''}">${highlight(t.content, lang)}</code></pre></div>\n`;
  };
  md.renderer.rules.table_open = () => '<div class="table-wrap"><table>\n';
  md.renderer.rules.table_close = () => '</table></div>\n';
  return md;
}

function renderPage(page) {
  const ctx = { page, headings: [], broken: [], mermaid: false };
  const html = markdown(ctx).render(page.body.replace(/^\s*# .+\n+/, ''));
  return { html, ...ctx };
}

// ---------------------------------------------------------------------------------------------------------------------
// Layout

const THEME_SCRIPT = `<script>try{var t=localStorage.getItem('cn-theme');if(t)document.documentElement.dataset.theme=t;}catch(e){}</script>`;

function head({ title, description, depth, extra = '' }) {
  const up = '../'.repeat(depth);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
${extra}
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="icon" href="${up}assets/cave-notes.svg" type="image/svg+xml">
<link rel="stylesheet" href="${up}assets/site.css">
${THEME_SCRIPT}
</head>`;
}

function headerBar({ depth, active }) {
  const up = '../'.repeat(depth) || './';
  const tab = (key, href, ic, label) => `<a class="tab${active === key ? ' active' : ''}" href="${href}"${active === key ? ' aria-current="page"' : ''}>${icon(ic, 16, 'tab-icon')}<span class="tab-title">${label}</span></a>`;
  return `<header class="headerbar">
  <button class="icon-button only-narrow" type="button" data-toggle="drawer" title="Pages and outline" aria-label="Pages and outline">${icon('menu')}</button>
  <a class="brand" href="${up}"><img src="${up}assets/cave-notes.svg" alt="" width="24" height="24"><span>Cave Notes</span></a>
  <nav class="tabbar" aria-label="Site">
    ${tab('home', up, 'house', 'Home')}
    ${tab('docs', `${up}docs/introduction/`, 'book-open', 'Documentation')}
    ${tab('download', `${up}#download`, 'download', 'Download')}
  </nav>
  <div class="hb-right">
    <button class="icon-button" type="button" data-toggle="search" title="Search the documentation (/)" aria-label="Search the documentation">${icon('search')}</button>
    <button class="icon-button" type="button" data-toggle="theme" title="Light or dark" aria-label="Light or dark theme">${icon('sun-moon')}</button>
    <a class="icon-button" href="${REPO}" title="Cave Notes on GitHub" aria-label="Cave Notes on GitHub">${GITHUB}</a>
  </div>
</header>`;
}

function searchDialog(depth) {
  return `<div class="search-overlay" hidden data-root="${'../'.repeat(depth) || './'}">
  <div class="search-box" role="dialog" aria-label="Search the documentation">
    <div class="search-entry">${icon('search')}<input type="search" placeholder="Search the documentation" aria-label="Search" autocomplete="off" spellcheck="false"><kbd>Esc</kbd></div>
    <ol class="search-results" role="listbox"></ol>
  </div>
</div>`;
}

function treeHtml(current) {
  const open = new Set();
  for (let p = current; p; p = p.parent ? pages.get(p.parent) : null) open.add(p.rel);
  const item = (p) => {
    const here = p === current;
    const kids = p.children.length
      ? `<ul role="group">${p.children.map(item).join('')}</ul>`
      : '';
    const toggle = p.children.length ? `<button class="tree-toggle" type="button" aria-label="Show or hide the pages under ${esc(p.title)}" aria-expanded="${open.has(p.rel)}">${icon('chevron-right', 14)}</button>` : '<span class="tree-toggle-space"></span>';
    return `<li class="${open.has(p.rel) ? 'open' : ''}"><div class="tree-row${here ? ' current' : ''}">${toggle}<a href="${relUrl(current.url, p.url)}"${here ? ' aria-current="page"' : ''}>${esc(p.title)}</a></div>${kids}</li>`;
  };
  return `<ul class="tree" role="tree">${top.map(item).join('')}</ul>`;
}

function outlineHtml(headings) {
  const list = headings.filter((h) => h.level >= 2 && h.level <= 3);
  if (list.length === 0) return '<p class="dim">This page has no sections.</p>';
  return `<ol class="outline">${list.map((h) => `<li class="lvl${h.level}"><a href="#${h.slug}">${esc(h.text)}</a></li>`).join('')}</ol>`;
}

function footer(depth) {
  const up = '../'.repeat(depth) || './';
  return `<footer class="site-footer">
  <span>Cave Notes ${esc(VERSION)} · <a href="${REPO}/blob/main/LICENSE">MIT-0 licence</a> · <a href="${REPO}">Source on GitHub</a></span>
  <span><a href="${up}docs/introduction/">Documentation</a> · <a href="${REPO}/releases">Releases</a> · <a href="${REPO}/issues">Report a problem</a></span>
</footer>`;
}

function docPage(page) {
  const r = renderPage(page);
  const depth = page.url.split('/').length - 1;
  const i = reading.indexOf(page);
  const prev = reading[i - 1];
  const next = reading[i + 1];
  const crumbs = [];
  for (let p = page.parent ? pages.get(page.parent) : null; p; p = p.parent ? pages.get(p.parent) : null) crumbs.unshift(p);
  const sub = page.children.length
    ? `<nav class="subpage-bar" aria-label="Sub-pages"><h2 class="subpage-title">${icon('folder-tree', 16)} In this section</h2><ul>${page.children.map((c) => `<li><a href="${relUrl(page.url, c.url)}">${icon('file-text', 16)}<span>${esc(c.title)}</span></a></li>`).join('')}</ul></nav>`
    : '';
  const nav = `<nav class="pager" aria-label="Previous and next page">${prev ? `<a class="prev" href="${relUrl(page.url, prev.url)}">${icon('arrow-left', 16)}<span><small>Previous</small>${esc(prev.title)}</span></a>` : '<span></span>'}${next ? `<a class="next" href="${relUrl(page.url, next.url)}"><span><small>Next</small>${esc(next.title)}</span>${icon('arrow-right', 16)}</a>` : '<span></span>'}</nav>`;
  const mermaid = r.mermaid ? `<script type="module">import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';mermaid.initialize({startOnLoad:true,theme:document.documentElement.dataset.theme==='light'||(!document.documentElement.dataset.theme&&matchMedia('(prefers-color-scheme: light)').matches)?'default':'dark'});</script>` : '';
  const description = plain(page.body.replace(/^\s*# .+\n+/, '').split(/\n\n/).find((b) => b.trim() && !b.startsWith('#') && !b.startsWith('```') && !b.startsWith('|') && !b.startsWith('-')) ?? page.title).slice(0, 200);
  const html = `${head({ title: `${page.title} · Cave Notes`, description, depth })}
<body class="docs">
${headerBar({ depth, active: 'docs' })}
<div class="window">
  <aside class="sidebar left" aria-label="Pages">
    <div class="sidebar-top"><button class="find-button" type="button" data-toggle="search">${icon('search', 14)}<span>Search</span><kbd>/</kbd></button></div>
    <nav class="tree-scroll" aria-label="Documentation">${treeHtml(page)}</nav>
  </aside>
  <main class="view" id="main">
    <article class="page">
      ${crumbs.length ? `<nav class="crumbs" aria-label="Where this page is">${crumbs.map((c) => `<a href="${relUrl(page.url, c.url)}">${esc(c.title)}</a>`).join(`${icon('chevron-right', 12)}`)}</nav>` : ''}
      <h1 id="${slugify(page.title)}">${esc(page.title)}</h1>
      ${r.html}
      ${sub}
      ${nav}
    </article>
    ${footer(depth)}
  </main>
  <aside class="sidebar right" aria-label="Outline">
    <div class="pane-switch"><span class="pane-tab active">Outline</span></div>
    ${outlineHtml(r.headings)}
    <p class="edit-link"><a href="${REPO}/blob/main/docs/${page.rel}">${icon('pen-line', 14)} Edit this page on GitHub</a></p>
  </aside>
</div>
<div class="scrim" data-toggle="drawer"></div>
${searchDialog(depth)}
<script src="${'../'.repeat(depth)}assets/site.js" defer></script>
${mermaid}
</body>
</html>
`;
  return { html, broken: r.broken };
}

// ---------------------------------------------------------------------------------------------------------------------
// The search index: one entry per section of every page

function searchIndex() {
  const docs = [];
  let id = 0;
  for (const p of reading) {
    const lines = p.body.split('\n');
    let fence = null;
    let cur = { heading: '', slug: '', text: [] };
    const sections = [cur];
    for (const line of lines) {
      const f = /^\s*(`{3,}|~{3,})/.exec(line);
      if (f && !fence) fence = f[1];
      else if (fence && new RegExp(`^\\s*${fence[0]}{${fence.length},}\\s*$`).test(line)) fence = null;
      const h = !fence && /^(#{2,3}) (.+)$/.exec(line);
      if (h) {
        cur = { heading: plain(h[2]), slug: slugify(plain(h[2])), text: [] };
        sections.push(cur);
      } else if (!/^# /.test(line) && !/^\s*(`{3,}|~{3,})/.test(line)) cur.text.push(line);
    }
    for (const s of sections) {
      const text = plain(s.text.join(' ').replace(/[|#>-]+/g, ' ')).slice(0, 4000);
      if (!s.heading && !text) continue;
      docs.push({ id: id++, t: p.title, h: s.heading, u: s.slug ? `${p.url}#${s.slug}` : p.url, x: text });
    }
  }
  return docs;
}

// ---------------------------------------------------------------------------------------------------------------------
// Build

function write(rel, content) {
  const abs = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

fs.rmSync(OUT, { recursive: true, force: true });
const broken = [];
for (const p of pages.values()) {
  const r = docPage(p);
  broken.push(...r.broken);
  write(`${p.url}index.html`, r.html);
}
// /docs/ itself goes to the first page
write('docs/index.html', `<!DOCTYPE html><meta charset="utf-8"><title>Cave Notes documentation</title><meta http-equiv="refresh" content="0; url=introduction/"><link rel="canonical" href="introduction/"><a href="introduction/">Cave Notes documentation</a>`);

const { homePage } = await import('./home.mjs');
write('index.html', homePage({ head, headerBar, footer, searchDialog, icon, esc, REPO, VERSION, top, relUrl }));
write('404.html', `${head({ title: 'Not found · Cave Notes', description: 'This page does not exist.', depth: 0, extra: `<base href="${process.env.SITE_BASE ?? '/cave-notes/'}">` })}
<body class="notfound">${headerBar({ depth: 0, active: '' })}<main class="view"><div class="empty-state">${icon('search-x', 48)}<h1>There is no such page</h1><p>It may have moved when the documentation was reorganized.</p><p><a class="pill-button suggested" href="docs/introduction/">Go to the documentation</a> <button class="pill-button" type="button" data-toggle="search">Search</button></p></div></main>${searchDialog(0)}<script src="assets/site.js" defer></script></body></html>`);

write('search-index.json', JSON.stringify(searchIndex()));
// assets
fs.mkdirSync(path.join(OUT, 'assets'), { recursive: true });
for (const f of fs.readdirSync(path.join(HERE, 'assets'))) fs.copyFileSync(path.join(HERE, 'assets', f), path.join(OUT, 'assets', f));
fs.copyFileSync(path.join(ROOT, 'cave-notes.svg'), path.join(OUT, 'assets/cave-notes.svg'));
fs.copyFileSync(path.join(HERE, 'node_modules/minisearch/dist/umd/index.js'), path.join(OUT, 'assets/minisearch.js'));
const fonts = path.join(OUT, 'assets/fonts');
fs.mkdirSync(fonts, { recursive: true });
for (const [pkg, files] of [['cantarell', ['cantarell-latin-400-normal.woff2', 'cantarell-latin-700-normal.woff2', 'cantarell-latin-400-italic.woff2', 'cantarell-latin-ext-400-normal.woff2', 'cantarell-latin-ext-700-normal.woff2']], ['source-code-pro', ['source-code-pro-latin-400-normal.woff2', 'source-code-pro-latin-600-normal.woff2']]]) {
  for (const f of files) fs.copyFileSync(path.join(HERE, 'node_modules/@fontsource', pkg, 'files', f), path.join(fonts, f));
}
// GitHub Pages: serve the files as they are (no Jekyll)
write('.nojekyll', '');

if (broken.length) {
  console.error(`Broken links:\n  ${broken.join('\n  ')}`);
  process.exitCode = 1;
}
console.log(`Built ${pages.size} documentation pages and the home page into ${path.relative(process.cwd(), OUT) || OUT}`);
