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
    fs.writeFileSync(path.join(ws, 'Pasted diagram.md'), '# Pasted diagram\n\n- Sources\n   ```mermaid\n   flowchart LR\n         Definitely Scripture --- Definitely not Scripture\n     Definitely not Scripture --- Maybe Scripture\n     ```\n- After\n');
    await js(`${ctl}.openPage('Pasted diagram.md', { reveal: true, focus: true })`);
    await waitFor(`${ctl}.editor.text().includes('Definitely')`, 'the pasted diagram page');
    await cursorAt('- After');
    await waitFor(`document.querySelector('.cm-mermaid-block .mm-error')`, 'the error shown');
    const msg = await js(`document.querySelector('.mm-error-text > span').textContent`);
    console.log('[e2e] error:', msg);
    const shown = await js(`(document.querySelector('.mm-fix pre') || {}).textContent`);
    console.log('[e2e] suggested:', JSON.stringify(shown));
    check(msg.startsWith('Line 2') && shown === 'A[Definitely Scripture] --- B[Definitely not Scripture]\nB --- C[Maybe Scripture]', 'the error shows how to write the diagram, the same words as the same box');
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
    // and it shows: the line's text starts further in than the line above it, and the box starts at the item's text
    const xs = await js(`(() => { const v = ${ctl}.editor.view; const d = v.state.doc; const c = v.contentDOM.getBoundingClientRect().left; const at = (needle) => { const l = d.line(d.lineAt(d.toString().indexOf(needle)).number); const lead = /^\\s*/.exec(l.text)[0].length; return Math.round(v.coordsAtPos(l.from + lead, 1).left - c); }; const box = [...document.querySelectorAll('.cm-li-code')][0]; const item = [...document.querySelectorAll('.cm-line')].find((l) => l.textContent.includes('Sources')); return { chart: at('flowchart LR'), words: at('Definitely Scripture'), box: Math.round(box.getBoundingClientRect().left + parseFloat(getComputedStyle(box).borderLeftWidth) - c), text: Math.round(item.getBoundingClientRect().left + parseFloat(getComputedStyle(item).paddingLeft) - c) }; })()`);
    console.log('[e2e] positions:', JSON.stringify(xs));
    check(xs.words - xs.chart > 10, 'the indented line is drawn further in');
    check(Math.abs(xs.box - xs.text) <= 2, 'the code box starts where the item’s text does');
    // Use this: the diagram written as suggested, still in the item, and drawn
    await cursorAt('- After');
    await waitFor(`document.querySelector('[data-mermaid-fix]')`, 'the Use this button');
    await js(`document.querySelector('[data-mermaid-fix]').click()`);
    await waitFor(`document.querySelector('.cm-mermaid-block svg')`, 'the fixed diagram drawn');
    now = await text();
    console.log('[e2e] after Use this:\n' + now);
    check(now.includes('- Sources\n   ```mermaid\n   flowchart LR\n     A[Definitely Scripture] --- B[Definitely not Scripture]\n     B --- C[Maybe Scripture]\n     ```\n- After'), 'Use this writes the diagram into the item, and it is drawn');
    await waitFor(`document.querySelectorAll('.cm-mermaid-block svg .node').length > 0`, 'the boxes drawn');
    const boxes = await js(`[...document.querySelectorAll('.cm-mermaid-block svg .node')].map((n) => n.id + ':' + n.textContent.trim()).join(' | ')`);
    console.log('[e2e] boxes:', boxes);
    check(['Definitely Scripture', 'Definitely not Scripture', 'Maybe Scripture'].every((t) => boxes.split(' | ').filter((b) => b.endsWith(':' + t)).length === 1), 'three boxes, not four');

    // 7. a diagram pasted just under item 8, not indented into it: Tab on its fence moves it (and the lettered list after it) in
    const quad = ['  ```mermaid', 'quadrantChart', '    title Books of the NT', '    x-axis In --> Out', '    quadrant-1 All heretical books', '  ```'];
    fs.writeFileSync(path.join(ws, 'Canon.md'), ['# Canon', '', '8. The actual situation', ...quad, 'a. The four options', 'b. But it’s not infallible', '     i. ~diagram showing how evidence makes it to the Christian', 'c. Responses', '   i. “You wouldn’t have the Bible if it weren’t for us!”', '      1) Us = the church?', '      2) Us = a council of your church?', '9. Paste here', '', '10. Last', ''].join('\n'));
    await js(`${ctl}.openPage('Canon.md', { reveal: true, focus: true })`);
    await waitFor(`${ctl}.editor.text().includes('quadrantChart')`, 'the canon page');
    await cursorAt('  ```mermaid', 5);
    await tab(false);
    now = await text();
    console.log('[e2e] after Tab on the fence:\n' + now);
    check(now.includes('8. The actual situation\n   ```mermaid\n   quadrantChart\n       title Books of the NT\n       x-axis In --> Out\n       quadrant-1 All heretical books\n   ```\n   a. The four options\n   b. But it’s not infallible\n        i. ~diagram'), 'Tab on the fence moves the diagram into item 8, and the lettered list after it');
    check(now.includes('\n   c. Responses\n      i. “You wouldn’t have the Bible if it weren’t for us!”\n         1) Us = the church?') && now.includes('\n9. Paste here'), 'the levels under it keep their places, and 9. stays the next item');
    // a real paste of the same diagram after the text of item 9
    require('electron').clipboard.writeText(quad.join('\n'));
    await cursorAt('9. Paste here');
    wc.paste();
    await waitFor(`${ctl}.editor.text().split('quadrantChart').length === 3`, 'the paste');
    now = await text();
    check(now.includes('9. Paste here\n   ```mermaid\n   quadrantChart\n       title Books of the NT\n       x-axis In --> Out\n       quadrant-1 All heretical books\n   ```\n\n10. Last'), 'a diagram pasted after an item’s text goes in the item, lined up');
    await cursorAt('10. Last');
    await waitFor(`document.querySelectorAll('.cm-mermaid-block.cm-li-block svg').length === 2`, 'both drawn as part of their items');
    check(true, 'both diagrams are drawn as part of their items');
    console.log('[e2e] ALL CHECKS PASSED');
  } catch (e) {
    console.error('[e2e] FAILED', e);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
};
