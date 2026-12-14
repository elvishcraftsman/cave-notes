// Ctrl+Click and Shift+Click on rows of a view tick them, anchored at the chosen row. Run: node e2e/run.mjs e2e/view-modclick.cjs
const fs = require('node:fs');
const path = require('node:path');
module.exports = async ({ win, app }) => {
  const ws = process.env.CAVE_SAMPLE ?? '/tmp/cave-sample';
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
  // a real click (pointer and mouse events, with modifiers) on the note cell of row i
  const click = async (i, modifiers = []) => {
    const r = await js(`(() => { const td = [...document.querySelectorAll('.vb-table tbody tr[data-record]')][${i}].querySelector('td[data-col="note"]'); td.scrollIntoView({ block: 'center' }); const b = td.getBoundingClientRect(); return { x: Math.round(b.left + 8), y: Math.round(b.top + b.height / 2) }; })()`);
    await sleep(100);
    win.webContents.sendInputEvent({ type: 'mouseMove', x: r.x, y: r.y, modifiers });
    win.webContents.sendInputEvent({ type: 'mouseDown', x: r.x, y: r.y, button: 'left', clickCount: 1, modifiers });
    win.webContents.sendInputEvent({ type: 'mouseUp', x: r.x, y: r.y, button: 'left', clickCount: 1, modifiers });
    await sleep(250);
  };
  const ticked = () => js(`[...document.querySelectorAll('.vb-table tbody tr[data-record]')].map((tr, i) => tr.classList.contains('selected') ? i : -1).filter((i) => i >= 0).join(',')`);
  const current = () => js(`[...document.querySelectorAll('.vb-table tbody tr[data-record]')].findIndex((tr) => tr.classList.contains('vb-current'))`);
  const editing = () => js(`Boolean(document.querySelector('.vb-table input.vb-input[type=text]'))`);
  try {
    win.setSize(1360, 840);
    fs.mkdirSync(path.join(ws, 'Rows'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'Rows.md'), '# Rows\n\n```view\ntype: table\nquery: under:$this\nsort: title\ncolumns: [title, note]\n```\n');
    for (const n of ['A', 'B', 'C', 'D', 'E']) fs.writeFileSync(path.join(ws, 'Rows', `${n}.md`), `---\nnote: ${n.toLowerCase()}\n---\n# ${n}\n`);
    await waitFor('window.__cave && window.__cave.workspace.value && window.__cave.tree.rows.length > 0', 'workspace');
    await waitFor("window.__cave.indexStatus.value.state === 'ready'", 'indexing');
    await sleep(800);
    await js(`window.__cave.openPage('Rows.md', { reveal: true })`);
    await waitFor(`document.querySelectorAll('.vb-table tbody tr[data-record]').length === 5`, 'five rows');
    await sleep(500);

    await click(1);
    check((await current()) === 1, 'a plain click chooses the row');
    check((await ticked()) === '', 'a plain click ticks nothing');
    if (await editing()) { await js(`document.querySelector('.vb-table input.vb-input[type=text]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await sleep(200); }

    await click(3, ['control']);
    check((await ticked()) === '1,3', 'Ctrl+Click ticks the chosen row and the one clicked');
    check(!(await editing()), 'Ctrl+Click does not start editing the cell');
    check((await current()) === 3, 'Ctrl+Click chooses the row clicked');

    await click(4, ['control']);
    check((await ticked()) === '1,3,4', 'another Ctrl+Click adds that row');
    await click(3, ['control']);
    check((await ticked()) === '1,4', 'Ctrl+Click on a ticked row unticks it');
    await click(0, ['control']);
    check((await ticked()) === '0,1,4', 'the row unticked by Ctrl+Click is not ticked again as the anchor');

    await js(`document.querySelector('.vb-selection button[aria-label*="Clear"], .vb-selection .vb-clear')?.click()`);
    await js(`[...document.querySelectorAll('.vb-table tbody tr.selected td.vb-select input')].forEach((b) => b.click())`);
    await sleep(200);
    check((await ticked()) === '', 'ticks cleared');

    await click(1);
    if (await editing()) { await js(`document.querySelector('.vb-table input.vb-input[type=text]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await sleep(200); }
    await click(3, ['shift']);
    check((await ticked()) === '1,2,3', 'Shift+Click ticks the range from the chosen row');
    check((await current()) === 1, 'Shift+Click leaves the chosen row where it was');
    check(!(await editing()), 'Shift+Click does not start editing the cell');
    await click(0, ['shift']);
    check((await ticked()) === '0,1,2,3', 'Shift+Click above the anchor ticks upward from it');
    check(!(await js(`String(getSelection())`)), 'Shift+Click selects no text');
    console.log('[e2e] ALL CHECKS PASSED');
  } catch (e) {
    console.error('[e2e] FAILED', e);
    process.exitCode = 1;
  }
  app.quit();
};
