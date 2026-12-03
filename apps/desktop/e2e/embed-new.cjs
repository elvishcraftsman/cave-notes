// The New button of a view inside an embedded page gets the focus back after a row is added. Run: node e2e/run.mjs e2e/embed-new.cjs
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
  const focusInfo = () => js(`(() => { const a = document.activeElement; return a ? (a.matches('.vb-new') ? 'NEW' + (a.closest('.cm-embed, .cn-embed, [class*="embed"]') ? ' (embedded)' : '') : a.tagName + '.' + a.className) : 'none'; })()`);
  try {
    fs.mkdirSync(path.join(ws, 'Tasks'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'Tasks', 'One.md'), '# One\n');
    fs.writeFileSync(path.join(ws, 'Board.md'), '# Board\n\n```view\ntype: table\nquery: under:Tasks\ncolumns: [title]\n```\n');
    fs.writeFileSync(path.join(ws, 'Host.md'), '# Host\n\nBefore.\n\n![[Board]]\n\nAfter.\n');
    await waitFor('window.__cave && window.__cave.workspace.value && window.__cave.tree.rows.length > 0', 'workspace');
    await waitFor("window.__cave.indexStatus.value.state === 'ready'", 'indexing');
    await sleep(800);
    await js(`window.__cave.openPage('Host.md', { reveal: true })`);
    await waitFor(`document.querySelector('.vb-new')`, 'the embedded view');
    const rounds = [[1, 'Two', 'enter', 'click'], [2, 'Three', 'save', 'key'], [3, 'Four', 'enter', 'key']];
    for (const [round, title, how, start] of rounds) {
      if (round === 3) {
        // a view written in the page itself, not embedded
        await js(`window.__cave.openPage('Board.md', { reveal: true })`);
        await waitFor(`document.querySelector('.vb-new') && !document.querySelector('.cm-embed .vb-new')`, 'the view in its own page');
        await js(`document.querySelector('.vb-new').focus()`);
      }
      // the next page is started from the New button that has the focus, as a person would: Enter on it
      if (start === 'key') await js(`(() => { const b = document.activeElement; if (!b || !b.matches('.vb-new')) throw new Error('the focus is not on New'); b.click(); })()`);
      else await js(`document.querySelector('.vb-new').click()`);
      await waitFor(`document.activeElement && document.activeElement.matches('.vb-newrow .vb-new-title')`, `the new row's title box (${round})`);
      await js(`document.execCommand('insertText', false, '${title}')`);
      if (how === 'save') await js(`document.querySelector('[data-save-new]').click()`);
      else await js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
      for (let i = 0; i < 50 && !fs.existsSync(path.join(ws, 'Tasks', `${title}.md`)); i++) await sleep(100);
      check(fs.existsSync(path.join(ws, 'Tasks', `${title}.md`)), `round ${round}: the page was made`);
      const seen = [];
      for (let i = 0; i < 30; i++) { seen.push(await focusInfo()); await sleep(100); }
      console.log(`[e2e] round ${round} focus over 2s:`, JSON.stringify([...new Set(seen)]), 'last', seen[seen.length - 1]);
      check(seen[seen.length - 1].startsWith('NEW'), `round ${round}: the New button has the focus afterwards`);
    }
    console.log('[e2e] ALL CHECKS PASSED');
  } catch (e) {
    console.error('[e2e] FAILED', e);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
};
