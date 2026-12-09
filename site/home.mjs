// The home page of the website. build.mjs passes in its helpers, so the header, footer and icons match the docs pages.

export function homePage({ head, headerBar, footer, searchDialog, icon, esc, REPO, VERSION }) {
  const doc = (stem) => `docs/${stem}/`;
  const feature = (ic, title, text, link, label) => `<a class="feature card" href="${link}">
      <span class="feature-icon">${icon(ic, 22)}</span>
      <h3>${title}</h3>
      <p>${text}</p>
      <span class="more">${label} ${icon('arrow-right', 14)}</span>
    </a>`;

  // A drawing of the app's window, made of the same parts as the real one (HTML, not a screenshot)
  const row = (depth, ic, name, opts = {}) => `<div class="m-row${opts.current ? ' current' : ''}" style="--d:${depth}">${opts.kids === undefined ? '<span class="m-chev-space"></span>' : `<span class="m-chev${opts.kids ? ' open' : ''}">${icon('chevron-right', 12)}</span>`}${icon(ic, 14)}<span>${name}</span>${opts.dot ? '<span class="m-dot" title="Indicator"></span>' : ''}</div>`;
  const mock = `<div class="mock" role="img" aria-label="The Cave Notes window: a page tree on the left, the page Garden with a table of plants in the middle, and its outline on the right">
  <div class="m-header">
    <span class="m-btns">${icon('arrow-left', 14)}${icon('arrow-right', 14)}</span>
    <span class="m-tabs"><span class="m-tab active">${icon('sprout', 14)}Garden</span><span class="m-tab">${icon('feather', 14)}Writing</span><span class="m-tab">${icon('book-open', 14)}Reading</span></span>
    <span class="m-btns">${icon('clock', 14)}${icon('puzzle', 14)}${icon('menu', 14)}</span>
  </div>
  <div class="m-body">
    <div class="m-side">
      <div class="m-switch"><span class="on">Pages</span><span>Search</span></div>
      <div class="m-new">${icon('plus', 14)}<span>Garden</span><small>14 pages</small></div>
      ${row(0, 'sprout', 'Garden', { kids: true, current: true })}
      ${row(1, 'file-text', 'Tomatoes', { dot: true })}
      ${row(1, 'file-text', 'Beans')}
      ${row(1, 'file-text', 'Herbs', { kids: false })}
      ${row(1, 'file-text', 'Squash')}
      ${row(0, 'calendar', 'Journal', { kids: false })}
      ${row(0, 'map', 'Plans', { kids: false })}
      ${row(0, 'archive', 'Archive', { kids: false })}
      <div class="m-sync"><span style="width:100%"></span><span style="width:62%"></span></div>
    </div>
    <div class="m-page">
      <div class="m-props"><span class="k">children:</span> <span class="v">status: planned</span> <span class="more">+1 more</span></div>
      <div class="m-h1">Garden</div>
      <p>Plans and notes for the vegetable beds. The table below lists every plant under this page, and keeps itself up to date.</p>
      <div class="m-view">
        <div class="m-view-bar"><span class="m-vtab on">${icon('table-2', 13)}Plants</span><span class="m-vtab">${icon('kanban', 13)}Board</span><span class="m-new-btn">${icon('plus', 13)}New</span></div>
        <table>
          <thead><tr><th>Title</th><th>Status</th><th>Planted</th></tr></thead>
          <tbody>
            <tr><td><span class="m-link">Tomatoes</span></td><td><span class="chip green">growing</span></td><td>2026-05-01</td></tr>
            <tr><td><span class="m-link">Beans</span></td><td><span class="chip yellow">seeded</span></td><td>2026-05-12</td></tr>
            <tr><td><span class="m-link">Squash</span></td><td><span class="chip blue">planned</span></td><td></td></tr>
            <tr><td><span class="m-link">Herbs</span></td><td><span class="chip green">growing</span></td><td>2026-04-20</td></tr>
          </tbody>
        </table>
      </div>
      <div class="m-h2">Beds</div>
      <p>Beans go in the <span class="m-wiki">north bed</span> again this year, after the ${'<span class="m-mark">'}tomatoes${'</span>'}.</p>
      <div class="m-subbar">${icon('folder-tree', 13)}<span>Tomatoes</span><span>Beans</span><span>Herbs</span><span>Squash</span><span class="dim">bed-plan.png</span></div>
    </div>
    <div class="m-outline">
      <div class="m-switch"><span class="on">Outline</span><span>Links</span></div>
      <div class="m-o l1">Garden</div>
      <div class="m-o l2">Beds</div>
      <div class="m-o l2">Watering</div>
      <div class="m-o l2">Harvest</div>
      <div class="m-count">212 words</div>
    </div>
  </div>
</div>`;

  return `${head({ title: 'Cave Notes: notes in place', description: 'Cave Notes is a notes app for Linux that keeps your notes as plain Markdown files in your own folders, arranged as a tree, with properties, live views and automations on top.', depth: 0 })}
<body class="home">
${headerBar({ depth: 0, active: 'home' })}
<main class="view home-view" id="main">
  <section class="hero">
    <div class="hero-text">
      <p class="eyebrow">${icon('folder-open', 14)} Notes in place</p>
      <h1>Your notes, in your folders, <span class="accent">as a tree of pages.</span></h1>
      <p class="lead">Cave Notes is a notes app for Linux that keeps every page as a plain Markdown file in a folder you choose. Pages nest inside pages, links stay correct when you move things, and properties, live views and automations sit on top, without ever locking your notes away.</p>
      <div class="cta">
        <a class="pill-button suggested" href="#download">${icon('download', 16)} Download for Linux</a>
        <a class="pill-button" href="${doc('introduction/first-workspace')}">${icon('book-open', 16)} Your first workspace</a>
      </div>
      <p class="fine">Free and open source · Version ${esc(VERSION)} · Android app in progress</p>
    </div>
    ${mock}
  </section>

  <section class="band">
    <h2>A folder you already own</h2>
    <div class="how">
      <div class="how-files card">
        <div class="how-title">${icon('folder', 16)} ~/Notes</div>
<pre><code><span class="f">Garden.md</span>
<span class="d">Garden/</span>
  <span class="f">Tomatoes.md</span>
  <span class="f">Beans.md</span>
  <span class="o">bed-plan.png</span>
<span class="f">Journal.md</span>
<span class="d">.cave-notes/</span>   <span class="c"># settings only</span></code></pre>
      </div>
      <div class="how-text">
        <p><strong>A page with sub-pages is a file and a folder of the same name.</strong> That is the whole idea. The page tree in Cave Notes is your folder tree, so the notes make sense in a file manager, a sync program or another editor, and they would still make sense if Cave Notes disappeared tomorrow.</p>
        <p>The search index, version history and undo journals live in the app's own data folder, never among your notes. Sync with Syncthing, a network folder or a cloud drive; when two computers change the same page, the versions are merged word by word, and nothing you typed is thrown away.</p>
        <p><a href="${doc('workspaces/sync-and-conflicts')}">How Cave Notes handles plain files ${icon('arrow-right', 14)}</a></p>
      </div>
    </div>
  </section>

  <section class="band">
    <h2>Everything a page can do</h2>
    <div class="features">
      ${feature('pen-line', 'Write in Markdown, see it formatted', 'The editor shows the page formatted and reveals the marks only where you type. Lists renumber themselves, quotes curl, and the formatting menu is a right-click away.', doc('writing/editing'), 'Editing a page')}
      ${feature('link-2', 'Links that survive moves', 'Link pages with <code>[[wikilinks]]</code> or ordinary Markdown links. Rename or move a page and every link to it is rewritten, with a preview and an undo.', doc('writing/linking'), 'Links and embeds')}
      ${feature('table-2', 'Properties and live views', 'Give pages properties like <code>status</code> and <code>due</code>, hand them down to sub-pages, and show any set of pages as a table, board, gallery or calendar.', doc('organizing/views'), 'Views')}
      ${feature('sigma', 'Formulas over your pages', 'Totals, counts, averages and dates worked out from the pages a query finds, right in a sentence or as a property.', doc('organizing/formulas'), 'Formulas')}
      ${feature('zap', 'Automations', 'Rules in plain YAML: archive finished tasks, repeat chores, roll over the day, remind you of due dates, and run your own scripts, safely.', doc('automation'), 'Automations')}
      ${feature('presentation', 'Export and present', 'Word, OpenDocument and PDF with styles you design, headers, footers and footnotes; and any page as slides with a presenter view.', doc('exporting'), 'Exporting and presenting')}
      ${feature('search', 'Fast search with filters', 'Full-text search with property filters, dates like <code>due:&lt;$now.day</code>, and AND, OR and NOT, across a whole workspace.', doc('organizing/queries'), 'Queries')}
      ${feature('shield-check', 'Careful with your computer', 'Pages from anywhere are drawn safely; scripts run sandboxed and only after you allow them; shell commands are off until you switch them on.', doc('the-app/security'), 'What protects your computer')}
    </div>
  </section>

  <section class="band" id="download">
    <h2>Download</h2>
    <div class="downloads">
      <div class="card download">
        <span class="feature-icon">${icon('monitor', 22)}</span>
        <h3>Linux (AppImage)</h3>
        <p>One file: download it, make it executable and run it. It adds itself to your app menu and updates itself (keeping the previous version, in case).</p>
        <p><a class="pill-button suggested" href="${REPO}/releases/latest">${icon('download', 16)} Latest release</a></p>
        <p class="fine">Two builds: <code>Cave_Notes-…-x86_64.AppImage</code> needs <code>libfuse2</code>; the <code>-uruntime</code> one needs nothing extra.</p>
      </div>
      <div class="card download">
        <span class="feature-icon">${icon('smartphone', 22)}</span>
        <h3>Android</h3>
        <p>The same notes on your phone, in a folder you choose and sync yourself. The Android app is in progress; you can build it from the source today.</p>
        <p><a class="pill-button" href="${doc('the-app/android')}">${icon('book-open', 16)} The Android app</a></p>
      </div>
      <div class="card download">
        <span class="feature-icon">${icon('code', 22)}</span>
        <h3>From the source</h3>
        <p>Node.js, Electron and SQLite. Clone the repository and <code>npm install</code>, then <code>npm start</code> in <code>apps/desktop</code>.</p>
        <p><a class="pill-button" href="${REPO}#building">${icon('git-branch', 16)} Build it yourself</a></p>
      </div>
    </div>
  </section>

  <section class="band start">
    <h2>Start here</h2>
    <ol class="steps">
      <li><a href="${doc('introduction/first-workspace')}"><strong>Your first workspace</strong><span>Ten minutes from an empty folder to a tree of pages with a live table.</span></a></li>
      <li><a href="${doc('introduction/the-window')}"><strong>The window</strong><span>The parts of the screen, and what each is for.</span></a></li>
      <li><a href="${doc('organizing')}"><strong>Organizing your notes</strong><span>Properties, views, queries and formulas.</span></a></li>
    </ol>
  </section>
  ${footer(0)}
</main>
${searchDialog(0)}
<script src="assets/site.js" defer></script>
</body>
</html>
`;
}
