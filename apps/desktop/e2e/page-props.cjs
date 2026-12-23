// Properties of canvases, view files and plain-text notes, from the button at the top. Run: node e2e/run.mjs e2e/page-props.cjs
const fs = require('node:fs');
const path = require('node:path');
module.exports = async ({ win, app }) => {
  const shots = process.env.CAVE_SHOTS;
  const ws = process.env.CAVE_SAMPLE ?? '/tmp/cave-sample';
  const js = (c) => win.webContents.executeJavaScript(c, true);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (n) => { await sleep(350); fs.writeFileSync(path.join(shots, `${n}.png`), (await win.webContents.capturePage()).toPNG()); };
  const waitFor = async (expr, what) => { for (let i = 0; i < 120; i++) { if (await js(`Boolean(${expr})`)) return; await sleep(100); } await shot('failed'); throw new Error(`timeout waiting for ${what}`); };
  const until = async (fn, what) => { for (let i = 0; i < 100; i++) { if (fn()) return; await sleep(100); } await shot('failed'); throw new Error(`timeout waiting for ${what}`); };
  const check = (c, w) => { if (!c) throw new Error(`CHECK FAILED: ${w}`); console.log('[e2e] ok:', w); };
  const read = (rel) => fs.readFileSync(path.join(ws, rel), 'utf8');
  const type = (sel, v) => js(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const click = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).click()`);
  const open = async (p) => { await js(`window.__cave.openPage('${p}', { reveal: true })`); await waitFor(`window.__cave.current.value?.path === '${p}'`, p); await sleep(400); };
  const rows = () => js(`window.__cave.tree.rows.filter((r) => r.depth === 0 || r.level === 0 || true).map((r) => r.path ?? r.item?.path)`);
  try {
    win.setSize(1360, 860);
    const card = '{\n\t"nodes":[\n\t\t{"id":"a1","type":"text","text":"Grace","x":0,"y":0,"width":250,"height":60}\n\t],\n\t"edges":[]\n}';
    fs.writeFileSync(path.join(ws, 'Map A.canvas'), card);
    fs.writeFileSync(path.join(ws, 'Map B.canvas'), card);
    fs.mkdirSync(path.join(ws, 'Maps'));
    fs.writeFileSync(path.join(ws, 'Maps.md'), '# Maps\n');
    fs.writeFileSync(path.join(ws, 'Maps', 'One.canvas'), card);
    fs.writeFileSync(path.join(ws, 'Maps', 'Two.canvas'), card);
    fs.writeFileSync(path.join(ws, 'List.view'), '---\nviews:\n  - type: table\n    query: under:$this\n---\n');
    fs.writeFileSync(path.join(ws, 'Plain.txt'), 'Some text\n');
    await waitFor('window.__cave && window.__cave.workspace.value && window.__cave.tree.rows.length > 0', 'workspace');
    await waitFor("window.__cave.indexStatus.value.state === 'ready'", 'indexing');
    await sleep(800);

    await open('Map B.canvas');
    await waitFor(`window.__cave.canvasView.value`, 'the canvas');
    check(/Add properties/.test(await js(`document.querySelector('[data-page-props]').innerText`)), 'a canvas has the Add properties button');
    await shot('01-canvas');
    await click('[data-page-props]');
    await waitFor(`document.querySelector('[data-prop-name]')`, 'the dialog');
    await type('[data-prop-name]', 'order');
    await type('[data-prop-value]', '1');
    await click('[data-prop-add]');
    await waitFor(`document.querySelector('[data-prop=order]')`, 'the property in the list');
    await type('[data-prop-name]', 'status');
    await type('[data-prop-value]', 'todo');
    await shot('02-dialog');
    await click('[data-props-done]');
    await until(() => read('Map B.canvas') === `---\norder: 1\nstatus: todo\n---\n${card}`, 'the header in the file');
    check(true, 'the properties are written above the drawing, which is untouched');
    await waitFor(`document.querySelector('[data-page-props]')?.innerText.includes('2')`, 'the count');
    check(await js(`!!window.__cave.canvasView.value && window.__cave.canvasView.value.value ? true : !!document.querySelector('.cm-canvas-wrap')`), 'it is still drawn as a canvas');
    await waitFor(`(() => { const r = window.__cave.tree.rows.map((x) => x.path ?? x.item?.path); return r.indexOf('Map B.canvas') === 0; })()`, 'the canvas first in the tree');
    check(true, 'order: 1 puts the canvas first in the page tree');
    console.log('[e2e] tree:', JSON.stringify(await rows()));

    await js(`(() => { const cv = window.__cave.canvasView.value; cv.setText('a1', 'Grace and truth'); })()`);
    await until(() => /Grace and truth/.test(read('Map B.canvas')), 'the changed card');
    check(read('Map B.canvas').startsWith('---\norder: 1\nstatus: todo\n---\n{'), 'changing a card keeps the properties');
    await open('Map A.canvas');
    await open('Map B.canvas');
    await waitFor(`document.querySelector('.cm-canvas-wrap')`, 'the canvas again');
    check(true, 'the canvas opens again');

    await click('.source-view-button');
    await waitFor(`!document.querySelector('.cm-canvas-wrap') && document.querySelector('.cm-content').innerText.includes('order: 1')`, 'the text');
    await shot('03-as-text');
    await click('.source-view-button');
    await waitFor(`document.querySelector('.cm-canvas-wrap')`, 'the canvas after the text');
    check(true, 'and can be shown as text and back');
    await click('[data-page-props]');
    await waitFor(`document.querySelector('[data-prop=order] button')`, 'the list');
    await click('[data-prop=order] button');
    await waitFor(`!document.querySelector('[data-prop=order]')`, 'order gone');
    await click('[data-prop=status] button');
    await click('[data-props-done]');
    await until(() => read('Map B.canvas').startsWith('{\n\t"nodes"'), 'no header');
    check(true, 'without properties the file is plain JSON Canvas again');
    await open('Maps/Two.canvas');
    await js(`window.__cave.ws.reorderPage('Maps/Two.canvas', 'Maps/One.canvas')`);
    await until(() => /^---\norder: \d+\n---\n\{/.test(read('Maps/Two.canvas')), 'an order from dragging');
    await sleep(800);
    check(await js(`!!document.querySelector('.cm-canvas-wrap')`), 'dragging the open canvas to another place in the tree keeps it a canvas');

    await open('List.view');
    await waitFor(`document.querySelector('[data-page-props]')`, 'the button on a view file');
    check(/Add properties/.test(await js(`document.querySelector('[data-page-props]').innerText`)), 'the settings of a view file do not count as properties');
    await click('[data-page-props]');
    await waitFor(`document.querySelector('[data-prop-name]')`, 'the dialog');
    await type('[data-prop-name]', 'views');
    await type('[data-prop-value]', 'x');
    await click('[data-prop-add]');
    await waitFor(`document.querySelector('.field-error')`, 'a refusal');
    await type('[data-prop-name]', 'order');
    await type('[data-prop-value]', '1');
    await click('[data-props-done]');
    await until(() => /order: 1/.test(read('List.view')) && /query: under:\$this/.test(read('List.view')), 'order in the view file');
    check(await js(`!!document.querySelector('.view-block')`), 'a view file takes a property and stays a view');
    await shot('04-view');

    await js(`window.__cave.ws.setNoteTypes({ exts: ['.md', '.txt'], create: '.md' }, { exts: ['.md'], create: '.md' })`);
    await sleep(1500);
    await open('Plain.txt');
    await waitFor(`document.querySelector('.cm-attr-add')`, 'the button of a text note');
    await click('.cm-attr-add');
    await shot('05-text-note');
    check((await js(`window.__cave.editor.text()`)).startsWith('---\n\n---\n'), 'a plain-text note has its own Add properties button');
    console.log('[e2e] ALL CHECKS PASSED');
  } catch (e) {
    console.error('[e2e] FAILED', e);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
};
