// Views of data files, Vega-Lite charts, ${toc()} and abbreviations in the real app. Run: node e2e/run.mjs e2e/data-charts.cjs
const fs = require('node:fs');
const path = require('node:path');
module.exports = async ({ win, app }) => {
  const shots = process.env.CAVE_SHOTS;
  const ws = process.env.CAVE_SAMPLE ?? '/tmp/cave-sample';
  const js = (c) => win.webContents.executeJavaScript(c, true);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (expr, what, ms = 15000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await js(`Boolean(${expr})`)) return;
      await sleep(80);
    }
    throw new Error(`timeout waiting for ${what}`);
  };
  const check = (c, w) => { if (!c) throw new Error(`CHECK FAILED: ${w}`); console.log('[e2e] ok:', w); };
  const shot = async (n) => {
    await sleep(400);
    const img = await Promise.race([win.webContents.capturePage(), sleep(5000).then(() => null)]);
    if (img) fs.writeFileSync(path.join(shots, `${n}.png`), img.toPNG());
  };
  const read = (f) => fs.readFileSync(path.join(ws, f), 'utf8');
  const CSV = 'Title,Release Date,Pages,Shelf,Read,Author\nParadise Lost,1667-08-20,453,Poetry,TRUE,[[Milton]]\nComus,1634-09-29,60,Drama,FALSE,[[Milton]]\n"Emile, or On Education",1762-05-01,501,Essays,FALSE,Rousseau\nThe Prelude,1850-07-01,,Poetry,FALSE,Wordsworth\n';
  const bad = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') bad.push(e.message); });
  try {
    win.setSize(1400, 900);
    fs.writeFileSync(path.join(ws, 'books.csv'), CSV);
    fs.writeFileSync(path.join(ws, 'hours.json'), JSON.stringify({ log: [{ day: '2026-12-01', hours: 3, who: { name: 'Ann' } }, { day: '2026-12-02', hours: 5, who: { name: 'Bo' } }] }, null, 2));
    fs.writeFileSync(path.join(ws, 'Milton.md'), '# Milton\n\n```view\ntype: list\nsource: books.csv\nquery: author:$this\n```\n');
    fs.writeFileSync(path.join(ws, 'Books.md'), [
      '# Books', '', '## Contents', '', '${toc()}', '', '## The table', '', 'The LXX and the OT.', '', '```view', 'views:',
      '  - name: All', '    source: books.csv', '    sort: release_date', '    footer:', '      pages: sum',
      '  - name: Shelves', '    type: kanban', '    source: books.csv', '    group: shelf',
      '  - name: Dates', '    type: calendar', '    source: books.csv', '    date: release_date', '```', '',
      '## A missing file', '', '```view', 'source: nope.csv', '```', '', '*[LXX]: Septuagint', '*[OT]: Old Testament', ''].join('\n'));
    const bar = ['```vega-lite', 'data: { source: books.csv, query: "has:pages" }', 'mark: bar', 'encoding:', '  x: { field: Pages, type: quantitative }', '  y: { field: Title, type: nominal, title: null }', '  color: { field: Shelf, type: nominal }', '```'];
    fs.writeFileSync(path.join(ws, 'Charts.md'), ['# Charts', '', ...bar, '',
      '```vega-lite', '{', '\t"data": {"url": "hours.json"}, "mark": {"type": "line", "point": true},', '\t"encoding": {"x": {"field": "day", "type": "temporal", "axis": {"format": "%b %d"}}, "y": {"field": "hours", "type": "quantitative"}}', '}', '```', '',
      '```vega-lite', 'data: { query: "has:status" }', 'mark: bar', 'encoding:', '  x: { field: status, type: nominal }', '  y: { aggregate: count }', '```', '',
      '```vega-lite', 'data: { url: books.csv }', 'mark: bar', 'encoding:', '  x: { field: pagez, type: quantitative }', '```', '',
      '```vega-lite', 'data: { url: "https://example.com/a.csv" }', 'mark: bar', '```', ''].join('\n'));
    await waitFor('window.__cave && window.__cave.workspace.value && window.__cave.tree.rows.length > 0', 'workspace');
    await waitFor("window.__cave.indexStatus.value.state === 'ready'", 'indexing');
    await waitFor("window.__cave.tree.rows.some((r) => r.path === 'Charts.md')", 'the new pages in the tree').catch(() => {});

    // ---- views of a data file
    await js(`window.__cave.openPage('Books.md', { reveal: true })`);
    await waitFor(`document.querySelectorAll('.vb-table tbody tr').length === 4`, 'four records in the table');
    const cells = (n) => js(`[...document.querySelectorAll('.vb-table tbody tr')][${n}].innerText.replace(/\\s+/g, ' ')`);
    check((await js(`[...document.querySelectorAll('.vb-table thead th[data-col]')].map((t) => t.dataset.col).join()`)) === 'Title,Release Date,Pages,Shelf,Read,Author', 'every column of the file, under its own name');
    check(/Comus/.test(await cells(0)) && /Prelude/.test(await cells(3)), 'sorted by release_date, which is “Release Date”');
    check(/1,?014/.test(await js(`document.querySelector('.vb-total').innerText`)), 'a sum under the column');
    check((await js(`document.querySelectorAll('.vb-select').length`)) === 0, 'no boxes to tick for moving pages about');
    check((await js(`[...document.querySelectorAll('.cm-toc-row')].map((r) => r.innerText).join('|')`)) === 'The table|A missing file', 'the table of contents');
    check((await js(`[...document.querySelectorAll('.cm-abbr')].map((r) => r.title).join('|')`)) === 'Septuagint|Old Testament', 'abbreviations have their meaning as a tooltip');
    await shot('data-table');
    // edit a number
    const cell = (t, c) => `[...document.querySelectorAll('.vb-table tbody tr')].find((r) => r.innerText.includes(${JSON.stringify(t)})).querySelector('td[data-col=${JSON.stringify(c)}]')`;
    await js(`${cell('Prelude', 'Pages')}.querySelector('.vb-cell-text').click()`);
    await waitFor(`${cell('Prelude', 'Pages')}.querySelector('input')`, 'the cell to edit');
    await js(`(() => { const i = ${cell('Prelude', 'Pages')}.querySelector('input'); i.value = '300'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
    for (let i = 0; i < 50 && read('books.csv') === CSV; i++) await sleep(60);
    check(read('books.csv') === CSV.replace('1850-07-01,,', '1850-07-01,300,'), 'only that cell changed in the file');
    await waitFor(`/1,?314/.test(document.querySelector('.vb-total').innerText)`, 'the sum follows');
    // a tick box written as the file writes it
    await js(`${cell('Comus', 'Read')}.querySelector('input[type=checkbox]').click()`);
    for (let i = 0; i < 50 && !read('books.csv').includes('Drama,TRUE'); i++) await sleep(60);
    check(read('books.csv').includes('60,Drama,TRUE'), 'TRUE, as the file has it');
    await js(`window.__cave.undoAttribute()`);
    check(read('books.csv').includes('60,Drama,FALSE'), 'undo puts it back');
    // a new record
    await waitFor(`document.querySelector('[data-new-page]')`, 'the New button');
    await js(`document.querySelector('[data-new-page]').click()`);
    await waitFor(`document.querySelector('[data-new-row]')`, 'the fields of a new record');
    check((await js(`[...document.querySelectorAll('[data-new-row] [aria-label]')].map((x) => x.getAttribute('aria-label')).join()`)).startsWith('Title,Release Date,Pages,Shelf,Read,Author'), 'a field for each column');
    await js(`(() => { const f = (l, v) => { const i = document.querySelector('[data-new-row] [aria-label="' + l + '"]'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); }; f('Title', 'Lycidas'); f('Shelf', 'Poetry'); })()`);
    await sleep(100);
    await js(`document.querySelector('[data-save-new]').click()`);
    await waitFor(`document.querySelectorAll('.vb-table tbody tr').length === 5`, 'the new record in the table');
    check(read('books.csv').endsWith('\nLycidas,,,Poetry,,\n'), 'the new record at the end of the file');
    // its menu: delete it
    await js(`${cell('Lycidas', 'Title')}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 300 }))`);
    await waitFor(`[...document.querySelectorAll('[role=menuitem]')].some((x) => x.innerText.includes('Delete Record'))`, 'the menu of a record');
    check(!(await js(`[...document.querySelectorAll('[role=menuitem]')].some((x) => /Rename|Move to/.test(x.innerText))`)), 'nothing in it that is about pages');
    await js(`[...document.querySelectorAll('[role=menuitem]')].find((x) => x.innerText.includes('Delete Record')).click()`);
    await waitFor(`document.querySelectorAll('.vb-table tbody tr').length === 4`, 'the record gone');
    check(!read('books.csv').includes('Lycidas'), 'and from the file');
    // Preview and Find
    await js(`${cell('Paradise', 'Shelf')}.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
    await js(`window.__cave.showRecord()`);
    await waitFor(`document.querySelector('.record-preview')`, 'the Preview pane');
    check(/Paradise Lost[\s\S]*books\.csv[\s\S]*Poetry/.test(await js(`document.querySelector('.record-preview').innerText`)), 'the chosen record in Preview');
    check(!(await js(`document.querySelector('[data-preview-open]')`)), 'no page to open');
    await js(`window.__cave.setRightTab('find')`);
    await waitFor(`document.querySelector('.find-input')`, 'the Find pane');
    await js(`(() => { const i = document.querySelector('.find-input'); i.value = 'educ'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await waitFor(`document.querySelectorAll('.find-hit').length === 1 && document.querySelector('.find-hit').innerText.includes('Emile')`, 'Find looks through the records');
    // filters
    await js(`document.querySelector('[data-vb-expand]').click()`);
    await waitFor(`document.querySelector('[data-panel=filter]')`, 'the controls');
    await js(`document.querySelector('[data-panel=filter]').click()`);
    await waitFor(`document.querySelector('.fb-add')`, 'the filters');
    check((await js(`[...document.querySelector('.fb-add').options].map((o) => o.text).join()`)).endsWith('Title,Release Date,Pages,Shelf,Read,Author'), 'the filters are about the columns');
    await js(`(() => { const i = document.querySelector('.fb-text-input'); i.focus(); i.value = 'release_date:<1700-01-01'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await waitFor(`document.querySelectorAll('.vb-table tbody tr').length === 2`, 'the filter at work');
    await waitFor(`/2 records/.test(document.querySelector('.fb-count')?.innerText ?? '')`, 'how many records it matches');
    await shot('data-filter');
    // board and calendar
    await js(`document.querySelector('[data-view-tab="1"]').click()`);
    await waitFor(`document.querySelectorAll('.vb-col').length === 3`, 'a board by shelf');
    check(!/Title/.test(await js(`document.querySelector('.vb-kcard').innerText`)), 'a card by its name, once');
    await shot('data-board');
    await js(`document.querySelector('[data-view-tab="2"]').click()`);
    await waitFor(`document.querySelector('.vb-calendar .vb-event')`, 'a calendar');
    check(/no file “nope\.csv”/.test(await js(`document.querySelector('[data-file-error]').innerText`)), 'a missing file is said in words');
    // the other way round: an author's books
    await js(`window.__cave.openPage('Milton.md', { reveal: true })`);
    await waitFor(`document.querySelectorAll('.vb-list li').length === 2`, 'the records that name this page');

    // ---- charts
    await js(`window.__cave.openPage('Charts.md', { reveal: true })`);
    await waitFor(`document.querySelectorAll('.chart-block').length === 5`, 'five charts', 20000);
    await waitFor(`document.querySelectorAll('.chart-block .chart svg').length === 3`, 'three drawn', 20000);
    const errs = await js(`[...document.querySelectorAll('.chart-block .mm-error')].map((e) => e.innerText).join('|')`);
    check(/no field “pagez”\. It has Title/.test(errs) && /not from the web/.test(errs), `the others say why (${errs})`);
    const svgText = (n) => js(`[...document.querySelectorAll('.chart-block')][${n}].querySelector('.chart svg').textContent`);
    check(/Paradise Lost/.test(await svgText(0)) && /The Prelude/.test(await svgText(0)), 'bars from the CSV');
    check(/Dec 01/.test(await svgText(1)) && !/Nov 30/.test(await svgText(1)), 'days are the days written, not the evening before');
    check(/draft/.test(await svgText(2)), 'counts over pages');
    const w = await js(`(() => { const b = document.querySelector('.chart-block .chart'); return [b.clientWidth, b.querySelector('svg').getBoundingClientRect().width]; })()`);
    check(Math.abs(w[0] - w[1]) < 12, `as wide as the text (${w.join(' / ')})`);
    await shot('charts-dark');
    // the file changes: so does the chart
    fs.writeFileSync(path.join(ws, 'books.csv'), read('books.csv').replace('The Prelude', 'Kubla Khan'));
    await waitFor(`document.querySelector('.chart svg')?.textContent.includes('Kubla Khan')`, 'the chart follows the file');
    await js(`document.documentElement.dataset.theme = 'light'`);
    await sleep(1200);
    await shot('charts-light');
    // ---- exports
    const { dialog } = require('electron');
    const out = fs.mkdtempSync('/tmp/cave-export-');
    let next = '';
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: next });
    const JSZip = require('jszip');
    const text = (f) => require('node:child_process').execFileSync('pdftotext', ['-layout', path.join(out, f), '-'], { encoding: 'utf8' });
    for (const [page, format] of [['Charts', 'docx'], ['Charts', 'pdf'], ['Books', 'pdf']]) {
      await js(`window.__cave.openPage('${page}.md', { reveal: true })`);
      await waitFor(`window.__cave.current.value?.path === '${page}.md' && window.__cave.editor.text().startsWith('# ${page}')`, page);
      next = path.join(out, `${page}.${format}`);
      check(await js(`window.__cave.exportPage({ format: '${format}', markdown: window.__cave.editor.text(), title: '${page}', style: window.__cave.exportStyleSets()[0].set })`), `${page} exported as ${format}`);
      await js(`window.__cave.closeDialog && window.__cave.closeDialog()`);
    }
    const docx = await JSZip.loadAsync(fs.readFileSync(path.join(out, 'Charts.docx')));
    check(Object.keys(docx.files).filter((f) => /^word\/media\/.+\.png$/.test(f)).length === 3, 'Word has a picture of each chart');
    check(/Paradise Lost/.test(text('Charts.pdf')) && !/vega|quantitative.*\n.*quantitative.*\n.*color/.test(text('Charts.pdf')), 'the PDF has the charts');
    check(/The table\s+[. ]*1\b/.test(text('Books.pdf')) && !/LXX\]/.test(text('Books.pdf')), 'the PDF’s table of contents has page numbers, and no definitions are printed');
    fs.copyFileSync(path.join(out, 'Books.pdf'), path.join(shots, 'Books.pdf'));
    fs.copyFileSync(path.join(out, 'Charts.pdf'), path.join(shots, 'Charts.pdf'));
    const real = bad.filter((m) => !/Failed to load resource/.test(m));
    check(real.length === 0, `no errors in the console${real.length ? `: ${real[0]}` : ''}`);
    console.log('[e2e] ALL CHECKS PASSED');
  } catch (e) {
    console.error('[e2e] FAILED', e);
    console.error(bad.slice(0, 5));
    await shot('failure').catch(() => {});
    process.exitCode = 1;
  } finally {
    app.quit();
  }
};
