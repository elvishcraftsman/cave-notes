// Table cells of several lines (Shift+Enter), list tables, and vertical text. Run: node e2e/run.mjs e2e/table-blocks.cjs
const fs = require('node:fs');
const path = require('node:path');
module.exports = async ({ win, app }) => {
  const ws = process.env.CAVE_SAMPLE ?? '/tmp/cave-sample';
  const shots = process.env.CAVE_SHOTS;
  const js = (c) => win.webContents.executeJavaScript(c, true);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (expr, what, ms = 15000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await js(`Boolean(${expr})`)) return;
      await sleep(100);
    }
    throw new Error(`timeout waiting for ${what}`);
  };
  const check = (c, w) => { if (!c) throw new Error(`CHECK FAILED: ${w}`); console.log('[e2e] ok:', w); };
  const read = (rel) => fs.readFileSync(path.join(ws, rel), 'utf8');
  const key = async (keyCode, modifiers = []) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    if (keyCode.length === 1) win.webContents.sendInputEvent({ type: 'char', keyCode, modifiers });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    await sleep(40);
  };
  const type = async (text) => { for (const ch of text) await key(ch); };
  const shot = async (n) => { await sleep(300); fs.writeFileSync(path.join(shots, `${n}.png`), (await win.webContents.capturePage()).toPNG()); };
  const focusCell = async (r, c) => {
    await js(`document.querySelector('.cm-table-wrap [data-r="${r}"][data-c="${c}"]').focus()`);
    await sleep(100);
    await key('End');
  };
  try {
    win.setSize(1100, 840);
    fs.writeFileSync(path.join(ws, 'Blocks.md'), '# Blocks\n\nIntro\n\n| Item | Notes |\n| --- | --- |\n| One | first |\n| Two | second |\n\nEnd\n');
    await waitFor('window.__cave && window.__cave.workspace.value && window.__cave.tree.rows.length > 0', 'workspace');
    await waitFor("window.__cave.indexStatus.value.state === 'ready'", 'indexing');
    await sleep(800);
    await js(`window.__cave.openPage('Blocks.md', { reveal: true })`);
    await waitFor(`document.querySelector('.cm-table-wrap [data-r="1"][data-c="1"]')`, 'grid');
    win.focus();
    win.webContents.focus();
    await sleep(600);

    // two lines of text in a pipe table: a <br>
    await focusCell(1, 1);
    await key('Return', ['shift']);
    await type('more');
    await sleep(200);
    check(await js(`document.activeElement.textContent === 'first\\nmore'`), 'Shift+Enter puts a new line in the cell');
    await key('Up');
    check(await js(`document.activeElement.dataset.r === '1'`), 'Up on the second line of a cell stays in the cell');
    await key('Up');
    check(await js(`document.activeElement.dataset.r === '0'`), 'Up on its first line goes to the cell above');
    for (let i = 0; i < 50 && !/first<br>more/.test(read('Blocks.md')); i++) await sleep(100);
    check(/\| One +\| first<br>more +\|/.test(read('Blocks.md')), 'two lines of text stay a pipe table, with <br>');
    check(await js(`document.querySelectorAll('.cm-table-wrap [data-r="1"][data-c="1"] br').length === 1`), 'the line break shows in the grid');

    // paragraphs and a list: a list table
    await focusCell(2, 1);
    await key('Return', ['shift']);
    await key('Return', ['shift']);
    await type('- a');
    await key('Return', ['shift']);
    await type('- b');
    await key('Tab');
    for (let i = 0; i < 50 && !/::: table/.test(read('Blocks.md')); i++) await sleep(100);
    const text = read('Blocks.md');
    check(text.includes('::: table\n- - Item\n  - Notes\n- - One\n  - first<br>more\n- - Two\n  - second\n\n    - a\n    - b\n- -\n  -\n:::'), 'a cell given a list makes the table a list table, in a ::: table block');
    await waitFor(`document.querySelector('.cm-table-wrap .cm-cell-blocks')`, 'list table grid');
    check(await js(`[...document.querySelectorAll('.cm-table-wrap [data-r="2"][data-c="1"] li')].map((l) => l.textContent).join() === 'a,b'`), 'the cell shows its list');
    check(await js(`document.activeElement && document.activeElement.dataset.r === '2' && document.activeElement.dataset.c === '0'`) || await js(`document.activeElement && document.activeElement.closest && !!document.activeElement.closest('.cm-table-wrap')`), 'Tab still moves on after the table is redrawn');
    await js(`document.activeElement.blur()`);

    // vertical text on the header row
    await js(`document.querySelectorAll('.cm-table-wrap [data-grip="row"] button')[0].click()`);
    await sleep(150);
    await js(`[...document.querySelectorAll('.cm-table-menu-item')].find((b) => b.textContent === 'Vertical text').click()`);
    for (let i = 0; i < 50 && !/vertical=r1/.test(read('Blocks.md')); i++) await sleep(100);
    check(/<!-- cave-table: vertical=r1 -->\n:::/.test(read('Blocks.md')), 'Vertical text on a row is written in the size comment');
    await waitFor(`document.querySelector('.cm-table-wrap .cm-cell-vertical')`, 'vertical cell');
    const box = await js(`(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('.cm-table-wrap [data-r="0"][data-c="1"]')); const b = r.getBoundingClientRect(); return { w: b.width, h: b.height }; })()`);
    check(box.h > box.w, `the text of a vertical header cell is drawn upright (${Math.round(box.w)}×${Math.round(box.h)})`);
    check(await js(`getComputedStyle(document.querySelector('.cm-table-wrap [data-r="0"][data-c="1"]')).writingMode === 'sideways-lr'`), 'the text runs upwards');
    await shot('table-blocks');
    console.log('[e2e] ALL CHECKS PASSED');
  } catch (e) {
    console.error('[e2e] FAILED', e);
    process.exitCode = 1;
  }
  app.quit();
};
