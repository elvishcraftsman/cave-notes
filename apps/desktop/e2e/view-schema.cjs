// A view with its own schema, and views of CSV files made from the New View dialog. Run: node e2e/run.mjs e2e/view-schema.cjs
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
      await sleep(100);
    }
    await shot('failed');
    throw new Error(`timeout waiting for ${what}`);
  };
  const until = async (fn, what) => { for (let i = 0; i < 80; i++) { if (fn()) return; await sleep(100); } await shot('failed'); throw new Error(`timeout waiting for ${what}`); };
  const check = (c, w) => { if (!c) throw new Error(`CHECK FAILED: ${w}`); console.log('[e2e] ok:', w); };
  const read = (rel) => fs.readFileSync(path.join(ws, rel), 'utf8');
  const has = (rel) => fs.existsSync(path.join(ws, rel));
  const shot = async (n) => { await sleep(350); fs.writeFileSync(path.join(shots, `${n}.png`), (await win.webContents.capturePage()).toPNG()); };
  const type = (sel, v) => js(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const pick = (sel, v) => js(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const click = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).click()`);
  const drop = (name, text) => js(`(() => { const d = new DataTransfer(); d.items.add(new File([${JSON.stringify(text)}], ${JSON.stringify(name)})); const i = document.querySelector('[data-rows-file]'); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const options = (sel) => js(`[...document.querySelector(${JSON.stringify(sel)}).options].map((o) => o.value).filter(Boolean)`);
  try {
    win.setSize(1360, 860);
    fs.mkdirSync(path.join(ws, 'Churches'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'Churches.view'), '---\nschema:\n  group:\n    type: select\n    values: ["Early church", "Catholic & Orthodox"]\n  done: checkbox\nviews:\n  - name: All\n    type: table\n    query: under:$this\n    columns: [title, group, done]\n  - name: By group\n    type: kanban\n    query: under:$this\n    group: group\n---\n');
    fs.writeFileSync(path.join(ws, 'Churches', 'Ignatius.md'), '# Ignatius\n');
    fs.writeFileSync(path.join(ws, 'Churches', 'Aquinas.md'), '# Aquinas\n');
    await waitFor('window.__cave && window.__cave.workspace.value && window.__cave.tree.rows.length > 0', 'workspace');
    await waitFor("window.__cave.indexStatus.value.state === 'ready'", 'indexing');
    await sleep(800);

    // ---- a schema of its own
    await js(`window.__cave.openPage('Churches.view', { reveal: true })`);
    await waitFor(`document.querySelectorAll('.vb-table tbody tr').length === 2`, 'two rows');
    await waitFor(`document.querySelector('.vb-table td[data-col=group] select')`, 'a dropdown');
    check(JSON.stringify(await options('.vb-table td[data-col=group] select')) === '["Early church","Catholic & Orthodox"]', 'the dropdown offers the choices of the view');
    check((await js(`document.querySelectorAll('.vb-table input.vb-checkbox').length`)) === 2, 'and its other kinds are used too');
    check(await js(`!window.__cave.facetKeys.value.some((k) => k.key === 'group' && k.values)`), 'the workspace knows nothing of them');
    await pick('.vb-table td[data-path="Churches/Aquinas.md"][data-col=group] select', 'Catholic & Orthodox');
    await until(() => /group: Catholic & Orthodox/.test(read('Churches/Aquinas.md')), 'the value in the page');
    check(true, 'choosing writes the value into the page');
    await shot('01-schema-table');
    await js(`document.querySelectorAll('[data-view-tab]')[1].click()`);
    await waitFor(`document.querySelector('.view-block.t-kanban')`, 'the board');
    await sleep(500);
    const board = await js(`document.querySelector('.view-block').innerText`);
    check(/Early church/.test(board) && /Catholic & Orthodox/.test(board), 'the board has a column for each choice, empty ones too');
    await shot('02-schema-board');
    await js(`document.querySelectorAll('[data-view-tab]')[0].click()`);
    await waitFor(`document.querySelector('.vb-add-prop')`, 'the + of the table');
    await click('.vb-add-prop');
    await waitFor(`document.querySelector('.dialog-check input')`, 'the tick box');
    check(await js(`document.querySelector('.dialog-check input').checked`), 'a view with a schema offers to keep a new property to itself');
    await type('.field input', 'born');
    await pick('.field select', 'date');
    await shot('03-new-property');
    await click('.dialog-actions .suggested');
    await until(() => /born: *\{ *type: date *\}/.test(read('Churches.view')), 'the property in the view file');
    check(!has('.cave-notes/schema.yaml') || !/born/.test(read('.cave-notes/schema.yaml')), 'the new property is described in the view file, not in the workspace');

    // ---- a CSV file from this computer
    await js(`window.__cave.newViewFile('top')`);
    await waitFor(`document.querySelector('[data-view-name]')`, 'the New View dialog');
    await click('input[value=file]');
    await sleep(100);
    await drop('books.csv', 'Title,Group,Pages\nConfessions,Early church,400\nSumma,,3000\n');
    await shot('04-new-view');
    check((await js(`document.querySelector('[data-view-name]').value`)) === 'books', 'the view takes the name of the file');
    await type('[data-view-name]', 'Reading');
    await click('[data-rows-ok]');
    await waitFor(`document.querySelectorAll('.vb-table tbody tr').length === 2 && document.querySelector('.vb-foot .vb-file')`, 'the records');
    check(/^ *- type: table\n +source: books\.csv$/m.test(read('Reading.view')), 'the view names the file');
    check(read('Reading/books.csv').startsWith('Title,Group,Pages\nConfessions'), 'the file is copied in as it is');
    await shot('05-csv-view');

    // ---- a schema over the columns of a CSV file
    fs.writeFileSync(path.join(ws, 'Reading.view'), read('Reading.view').replace('---\n', '---\nschema:\n  group: { type: select, values: ["Early church", "Catholic & Orthodox"] }\n  nope: date\n'));
    await waitFor(`document.querySelector('.vb-table td[data-col=Group] select')`, 'a dropdown in the CSV view');
    check(/no column called “nope”/.test(await js(`document.querySelector('[data-schema-strays]').innerText`)), 'a name no column has is pointed out');
    await js(`(() => { const s = document.querySelectorAll('.vb-table td[data-col=Group] select')[1]; s.value = 'Catholic & Orthodox'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await until(() => /Summa,Catholic & Orthodox,3000/.test(read('Reading/books.csv')), 'the value in the CSV file');
    check(true, 'the dropdown writes into the CSV file');
    await shot('06-csv-schema');

    // ---- a new CSV file
    await js(`window.__cave.newViewFile('top')`);
    await waitFor(`document.querySelector('[data-view-name]')`, 'the New View dialog');
    await type('[data-view-name]', 'Visits');
    await click('input[value=new]');
    await waitFor(`document.querySelector('[data-new-columns]')`, 'the columns box');
    await click('[data-rows-ok]');
    await waitFor(`document.querySelector('.field-error')`, 'the missing columns said');
    await type('[data-new-columns]', 'title, group, date');
    await click('[data-rows-ok]');
    await until(() => has('Visits/Visits.csv'), 'the new file');
    check(read('Visits/Visits.csv') === 'title,group,date\n', 'the new file has its columns');
    await waitFor(`document.querySelector('.vb-new') && /no records/.test(document.querySelector('.view-block').innerText)`, 'the empty view');
    await click('.vb-new');
    await waitFor(`document.querySelector('[data-new-row] textarea, [data-new-row] input')`, 'the new row');
    await shot('07-new-csv');

    // ---- pages, then a file after all
    await js(`window.__cave.newViewFile('top')`);
    await waitFor(`document.querySelector('[data-view-name]')`, 'the New View dialog');
    await type('[data-view-name]', 'Later');
    await click('[data-rows-ok]');
    await waitFor(`document.querySelector('[data-use-file]')`, 'the offer to show a CSV file');
    check(/query: under:\$this/.test(read('Later.view')), 'pages are still what a plain new view shows');
    await shot('08-empty-pages');
    await click('[data-use-file]');
    await waitFor(`document.querySelector('input[value=have]:not(:disabled)')`, 'files of the workspace');
    await click('input[value=have]');
    await waitFor(`document.querySelector('[data-have-file]')`, 'the list of files');
    await waitFor(`[...document.querySelector('[data-have-file]').options].some((o) => o.value === 'Reading/books.csv')`, 'the CSV file in the list');
    await pick('[data-have-file]', 'Reading/books.csv');
    await shot('09-choose-file');
    await click('[data-rows-ok]');
    await waitFor(`document.querySelectorAll('.vb-table tbody tr').length === 2`, 'the records of the chosen file');
    await until(() => /source: Reading\/books\.csv/.test(read('Later.view')), 'the source');
    check(!/query/.test(read('Later.view')), 'an existing view changes from pages to a file');
    await click('[data-vb-expand]');
    await waitFor(`document.querySelector('button[data-view-rows]')`, 'the Rows button');
    await shot('10-rows-button');
    await click('button[data-view-rows]');
    await waitFor(`document.querySelector('[data-have-file]')?.value === 'Reading/books.csv'`, 'the file it shows now');
    await click('input[value=pages]');
    await click('[data-rows-ok]');
    await until(() => /query: under:\$this/.test(read('Later.view')) && !/source/.test(read('Later.view')), 'pages again');
    check(true, 'and back again');
    console.log('[e2e] ALL CHECKS PASSED');
  } catch (e) {
    console.error('[e2e] FAILED', e);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
};
