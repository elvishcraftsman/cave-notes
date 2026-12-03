// The Back button's menu: the pages before, go to one, open them in new tabs beside this one. Run: node e2e/run.mjs e2e/history-menu.cjs
module.exports = async ({ win, app }) => {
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
  const ctl = 'window.__cave';
  const tabs = () => js(`${ctl}.tabs.value.map((t) => t.path)`);
  const active = () => js(`${ctl}.activeTab.path`);
  const rightClick = (label) => js(`document.querySelector('.nav-buttons button[aria-label="${label}"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`);
  const items = () => js(`[...document.querySelectorAll('.floating-menu .menu-item, [role="menu"] .menu-item')].map((b) => b.querySelector('.menu-label').textContent)`);
  try {
    await waitFor(`${ctl} && ${ctl}.workspace.value && ${ctl}.tree.rows.length > 0`, 'workspace');
    await waitFor(`${ctl}.indexStatus.value.state === 'ready'`, 'indexing');
    await sleep(500);
    for (const p of ['Welcome.md', 'Projects.md', 'Theology.md', 'Notes.md']) {
      await js(`${ctl}.openPage('${p}', { reveal: true })`);
      await sleep(300);
    }
    const start = await active();
    console.log('[e2e] on', start, 'tabs', JSON.stringify(await tabs()));
    await rightClick('Back');
    await waitFor(`document.querySelector('.menu-item .menu-trailing')`, 'the history menu');
    const labels = await items();
    console.log('[e2e] menu:', JSON.stringify(labels));
    check(labels[0] === 'Theology' && labels[1] === 'Projects' && labels[2] === 'Welcome', 'the pages before, nearest first');
    check(labels[labels.length - 1].startsWith('Open All'), 'and a row to open them all');

    // the button at the end of a row: a new tab beside this one, staying here; the menu stays open
    const before = (await tabs()).length;
    await js(`[...document.querySelectorAll('.menu-item')][2].querySelector('.menu-trailing').click()`);
    await sleep(300);
    await js(`[...document.querySelectorAll('.menu-item')][0].querySelector('.menu-trailing').click()`);
    await sleep(300);
    const t = await tabs();
    console.log('[e2e] tabs now', JSON.stringify(t));
    check(t.length === before + 2, 'two new tabs');
    const here = t.indexOf(start);
    check(t[here + 1] === 'Welcome.md' && t[here + 2] === 'Theology.md', 'beside this tab, in the order they were opened');
    check((await active()) === start, 'still on the same page');
    check(await js(`!!document.querySelector('.menu-item .menu-trailing')`), 'the menu stays open to open more');

    // a click on a row goes back to that page in this tab
    await js(`[...document.querySelectorAll('.menu-item')][1].click()`);
    await waitFor(`${ctl}.activeTab.path === 'Projects.md'`, 'gone back two pages');
    check(true, 'a row goes to that page in this tab');
    check(await js(`${ctl}.canGoForward.value`), 'and Forward can come back');
    await rightClick('Forward');
    await waitFor(`document.querySelector('.menu-item .menu-trailing')`, 'the forward menu');
    const fwd = await items();
    console.log('[e2e] forward menu:', JSON.stringify(fwd));
    check(fwd[0] === 'Theology' && fwd[1] === 'Notes', 'Forward lists the pages after, nearest first');
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);

    // a new tab opened this way works when it is clicked
    const id = await js(`${ctl}.tabs.value.find((t) => t.path === 'Welcome.md').id`);
    await js(`${ctl}.activateTab('${id}')`);
    await waitFor(`${ctl}.activeTab.path === 'Welcome.md' && ${ctl}.editor.text().length > 0`, 'the new tab shows its page');
    check(true, 'the new tab opens its page when chosen');
    console.log('[e2e] ALL CHECKS PASSED');
  } catch (e) {
    console.error('[e2e] FAILED', e);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
};
