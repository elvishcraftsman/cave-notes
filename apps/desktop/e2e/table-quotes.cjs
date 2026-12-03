// Smart quotes in table cells. Run: node e2e/run.mjs e2e/table-quotes.cjs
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
  const type = async (text) => { for (const ch of text) { win.webContents.sendInputEvent({ type: 'char', keyCode: ch }); await sleep(30); } };
  const file = path.join(ws, 'Quotes.md');
  try {
    fs.writeFileSync(file, '# Quotes\n\n| A | B |\n|---|---|\n| one | two |\n| three | four |\n\nEnd.\n');
    await waitFor('window.__cave && window.__cave.workspace.value && window.__cave.tree.rows.length > 0', 'workspace');
    await waitFor("window.__cave.indexStatus.value.state === 'ready'", 'indexing');
    await sleep(500);
    await js(`window.__cave.openPage('Quotes.md', { reveal: true })`);
    await waitFor(`document.querySelectorAll('td.cm-table-cell').length === 4`, 'the table');
    win.focus();
    const cell = (i) => js(`(() => { const td = document.querySelectorAll('td.cm-table-cell')[${i}]; td.focus(); const r = document.createRange(); r.selectNodeContents(td); const s = getSelection(); s.removeAllRanges(); s.addRange(r); })()`);
    await cell(0);
    await type(`it's "fine" 'ok'`);
    await cell(1);
    await type("`a'b` and ${=1}");
    await cell(2);
    await type(`don't`);
    await js(`document.querySelectorAll('td.cm-table-cell')[2].blur()`);
    await sleep(800);
    const text = fs.readFileSync(file, 'utf8');
    console.log('[e2e] file:\n' + text);
    check(text.includes('| it’s “fine” ‘ok’ |'), 'curly quotes and apostrophes typed in a cell');
    check(text.includes("`a'b` and ${=1}"), 'code in a cell keeps its straight quote');
    check(text.includes('don’t'), 'an apostrophe in another cell');
    console.log('[e2e] ALL CHECKS PASSED');
  } catch (e) {
    console.error('[e2e] FAILED', e);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
};
