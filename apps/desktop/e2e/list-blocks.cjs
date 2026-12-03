// Blocks inside list items: the slash menu's diagram, a typed fence, the code block button and a view's settings keep the block
// in its item. Run: node e2e/run.mjs e2e/list-blocks.cjs
const fs = require('node:fs');
const path = require('node:path');
module.exports = async ({ win, app }) => {
  const ws = process.env.CAVE_SAMPLE ?? '/tmp/cave-sample';
  const wc = win.webContents;
  const js = (c) => wc.executeJavaScript(c, true);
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
  const read = () => fs.readFileSync(path.join(ws, 'View in a list.md'), 'utf8');
  const text = () => js(`${ctl}.editor.text()`);
  // choose an option of the completion popup, as a click does
  const choose = (label) => js(`(() => { const li = [...document.querySelectorAll('.cm-tooltip-autocomplete li')].find((l) => l.textContent.includes(${JSON.stringify(label)})); if (!li) throw new Error('no option ' + ${JSON.stringify(label)}); for (const t of ['mousedown', 'mouseup', 'click']) li.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, button: 0 })); })()`);
  const typeEach = async (s) => { for (const ch of s) { await wc.insertText(ch); await sleep(20); } };
  const cursorAt = (needle, offset = needle.length) => js(`(() => { const v = ${ctl}.editor.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf(${JSON.stringify(needle)}) + ${offset} } }); })()`);
  try {
    fs.mkdirSync(path.join(ws, 'Tasks'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'Tasks', 'One.md'), '# One\n');
    fs.writeFileSync(path.join(ws, 'Tasks', 'Two.md'), '# Two\n');
    fs.writeFileSync(path.join(ws, 'View in a list.md'), '# View in a list\n\n1. First\n\n   ```view\n   type: table\n   query: under:Tasks\n   columns: [title]\n   ```\n2. Second\n');
    fs.writeFileSync(path.join(ws, 'In a list.md'), '# In a list\n\n1. First\n2. Second\n\n   \n3. Third\n4. \n5. Fifth\n6. \n7. Seventh\n');
    await waitFor(`${ctl} && ${ctl}.workspace.value && ${ctl}.tree.rows.length > 0`, 'workspace');
    await waitFor(`${ctl}.indexStatus.value.state === 'ready'`, 'indexing');
    await sleep(500);
    await js(`${ctl}.openPage('In a list.md', { reveal: true, focus: true })`);
    await waitFor(`${ctl}.editor.text().includes('Seventh')`, 'the page');

    // 1. the slash menu on the blank line inside item 2: a diagram, inside the item
    await cursorAt('2. Second\n\n   ', '2. Second\n\n   '.length);
    await typeEach('/diagram');
    await waitFor(`document.querySelector('.cm-tooltip-autocomplete') && document.querySelector('.cm-tooltip-autocomplete').textContent.includes('Diagram (Mermaid)')`, 'the slash menu offers the diagram');
    check(true, 'the slash menu offers Diagram (Mermaid)');
    await choose('Diagram (Mermaid)');
    await waitFor(`${ctl}.editor.text().includes('mermaid')`, 'the diagram inserted');
    check((await text()).includes('2. Second\n\n   ```mermaid\n   flowchart TD\n     A[Start] --> B[Finish]\n   ```\n3. Third'), 'the diagram goes in the item, indented to its text');
    // leave the diagram's text, so it is drawn
    await cursorAt('7. Seventh');
    await waitFor(`document.querySelector('.cm-mermaid-block svg')`, 'the diagram drawn');
    const ml = await js(`getComputedStyle(document.querySelector('.cm-mermaid-block')).marginLeft`);
    const pad = await js(`getComputedStyle([...document.querySelectorAll('.cm-line')].find((l) => l.textContent.includes('Second'))).paddingLeft`);
    check(ml === pad && parseFloat(ml) > 0, `the diagram is drawn in line with the item's text (${ml})`);

    // 2. the slash menu on an empty item: a view as the item's first block
    await cursorAt('4. ');
    await typeEach('/database view');
    await waitFor(`document.querySelector('.cm-tooltip-autocomplete')`, 'the slash menu on an empty item');
    check(true, 'the slash menu opens on an empty item');
    await choose('Database view');
    await waitFor(`${ctl}.editor.text().includes('4. \\u0060\\u0060\\u0060view')`, 'the view inserted');
    check(/4\. ```view\n   type: table\n   query: under:\$this\n   ```\n5\. Fifth/.test(await text()), 'the view is the item’s first block, the list goes on');

    // 3. three backticks typed on an empty item close the fence under its text
    await cursorAt('6. ');
    await typeEach('```');
    check((await text()).includes('6. ```\n   ```\n7. Seventh'), 'three backticks on an empty item close the fence before the next item');

    // 4. {>> closes as a comment
    await cursorAt('7. Seventh');
    await typeEach(' {>>');
    check((await text()).includes('7. Seventh {>><<}'), 'a comment closes itself');

    // 5. a view inside an item: changing its sort keeps every line in the item
    await js(`${ctl}.openPage('View in a list.md', { reveal: true, focus: true })`);
    await waitFor(`${ctl}.editor.text().includes('under:Tasks')`, 'the page with a view');
    await cursorAt('2. Second');
    await waitFor(`document.querySelector('.cm-view-block .vb-th')`, 'the view drawn');
    check(await js(`document.querySelector('.cm-view-block').classList.contains('cm-li-block')`), 'the view is drawn as part of the item');
    // a setting that is written back: the view's type
    await js(`document.querySelector('.cm-view-block .vb-expand').click()`);
    await waitFor(`document.querySelector('.cm-view-block [data-view-type-select]')`, 'the view controls');
    await js(`(() => { const s = document.querySelector('.cm-view-block [data-view-type-select]'); s.value = 'list'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    for (let i = 0; i < 60 && !/type: list/.test(read()); i++) await sleep(100);
    console.log('[e2e] editor after the change:\n' + (await text()) + '\n[e2e] select value: ' + (await js(`(document.querySelector('.cm-view-block [data-view-type-select]') || {}).value`)) + ' saveState ' + (await js(`${ctl}.saveState.value`)));
    const lines = read().split('\n');
    const open = lines.findIndex((l) => l.includes('```view'));
    const close = lines.findIndex((l, i) => i > open && l.trim() === '```');
    check(/type: list/.test(read()), 'the change was written');
    check(lines.slice(open, close + 1).every((l) => l === '' || l.startsWith('   ')), 'every line of the view stays indented in the item');
    check(read().includes('```\n2. Second'), 'and the list goes on after it');

    // 6. a diagram pasted into a top-level item, with a mistake: a plain message, a click goes to the line, Tab indents the line
    fs.writeFileSync(path.join(ws, 'Pasted diagram.md'), '# Pasted diagram\n\n- Sources\n   ```mermaid\n   flowchart LR\n         Definitely Scripture --- Maybe??\n     ```\n- After\n');
    await js(`${ctl}.openPage('Pasted diagram.md', { reveal: true, focus: true })`);
    await waitFor(`${ctl}.editor.text().includes('Definitely')`, 'the pasted diagram page');
    await cursorAt('- After');
    await waitFor(`document.querySelector('.cm-mermaid-block .mm-error')`, 'the error shown');
    const msg = await js(`document.querySelector('.mm-error-text > span').textContent`);
    console.log('[e2e] error:', msg);
    check(msg.includes('A[Definitely Scripture] --- B[Maybe??]') && msg.startsWith('Line 2'), 'the error says how to write the line');
    check(await js(`!!document.querySelector('.mm-error-detail') && !document.querySelector('.mm-error-detail').open`), 'Mermaid’s own message is there, folded');
    await js(`document.querySelector('.mm-error > span, .mm-error-text > span').click()`);
    await sleep(200);
    const at = await js(`(() => { const v = ${ctl}.editor.view; return v.state.doc.lineAt(v.state.selection.main.head).text; })()`);
    check(at.includes('Definitely Scripture'), 'clicking the error puts the cursor on that line');
    const tab = (shift) => js(`${ctl}.editor.view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: ${shift}, bubbles: true, cancelable: true }))`);
    for (let i = 0; i < 5; i++) await tab(true);
    let now = await text();
    check(now.includes('\n   flowchart LR\n   Definitely Scripture') && now.startsWith('# Pasted diagram\n\n- Sources'), 'Shift+Tab outdents the line to the block’s indent, not the item');
    await tab(false);
    now = await text();
    check(now.includes('\n     Definitely Scripture') && now.includes('\n- Sources'), 'Tab indents only that line');
    // the fixed line is drawn
    await js(`(() => { const v = ${ctl}.editor.view; const l = v.state.doc.lineAt(v.state.selection.main.head); v.dispatch({ changes: { from: l.from, to: l.to, insert: '     A[Definitely Scripture] --- B[Maybe??]' } }); })()`);
    await cursorAt('- After');
    await waitFor(`document.querySelector('.cm-mermaid-block svg')`, 'the fixed diagram drawn');
    check(true, 'written as suggested, the diagram is drawn');
    console.log('[e2e] ALL CHECKS PASSED');
  } catch (e) {
    console.error('[e2e] FAILED', e);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
};
