// Pasting a picture (a screenshot) into a page, in the real app. Run: node e2e/run.mjs e2e/paste-image.cjs
const fs = require('node:fs');
const path = require('node:path');
module.exports = async ({ win, app }) => {
  const { clipboard, nativeImage, ClipboardItem } = require('electron');
  const put = (items) => clipboard.write([new ClipboardItem(items)]);
  const shots = process.env.CAVE_SHOTS;
  const ws = process.env.CAVE_SAMPLE ?? '/tmp/cave-sample';
  const wc = win.webContents;
  const js = (c) => wc.executeJavaScript(c, true);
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
  const ctl = 'window.__cave';
  const shot = async (name) => fs.writeFileSync(path.join(shots, `${name}.png`), (await wc.capturePage()).toPNG());
  // a small "screenshot": an orange box with a dark bar
  const w = 240, h = 120;
  const px = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, bar = y < 24;
    px[i] = bar ? 60 : 40; px[i + 1] = bar ? 60 : 140; px[i + 2] = bar ? 60 : 240; px[i + 3] = 255; // BGRA
  }
  const picture = nativeImage.createFromBitmap(px, { width: w, height: h });
  const folder = path.join(ws, 'Pasting');
  try {
    win.setSize(1200, 800);
    fs.rmSync(folder, { recursive: true, force: true });
    fs.writeFileSync(path.join(ws, 'Pasting.md'), '# Pasting\n\nAbove.\n\n\n\nBelow.\n');
    await waitFor(`${ctl} && ${ctl}.workspace.value && ${ctl}.tree.rows.length > 0`, 'workspace');
    await js(`${ctl}.openPage('Pasting.md', { reveal: true, focus: true })`);
    await waitFor(`${ctl}.editor.text().includes('Below.')`, 'the page');
    await sleep(400);
    const blank = await js(`${ctl}.editor.text().indexOf('Above.\\n\\n') + 'Above.\\n\\n'.length`);
    await js(`(() => { const v = ${ctl}.editor.view; v.focus(); v.dispatch({ selection: { anchor: ${blank} } }); })()`);

    // 1. a screenshot: only a picture on the clipboard
    await put({ 'image/png': new Blob([picture.toPNG()], { type: 'image/png' }) });
    wc.paste();
    await sleep(1500);
    await waitFor(`${ctl}.editor.text().includes('![](')`, 'the link to the picture');
    const text = await js(`${ctl}.editor.text()`);
    const m = /!\[\]\(<?(Pasting\/Pasted image [\d-]+ [\d.]+\.png)>?\)/.exec(text);
    check(m && text.indexOf(m[0]) === blank, `the picture is linked where the cursor was (${JSON.stringify(text)})`);
    const file = path.join(ws, m[1]);
    check(fs.existsSync(file) && fs.readFileSync(file).subarray(1, 4).toString() === 'PNG', 'and saved as a PNG in the page’s folder');
    await js(`${ctl}.editor.view.dispatch({ selection: { anchor: ${ctl}.editor.text().length } })`);
    await sleep(1500);
    await waitFor(`[...document.querySelectorAll('.cm-content img')].some((i) => i.naturalWidth === ${w})`, 'the picture drawn in the page');
    check(true, 'the picture is drawn in the page');
    await sleep(500);
    await shot('paste-image');

    // 2. text and a picture of it (as a spreadsheet copies cells): the text is pasted
    await put({ 'text/plain': 'a\tb', 'image/png': new Blob([picture.toPNG()], { type: 'image/png' }) });
    await js(`${ctl}.editor.view.dispatch({ selection: { anchor: ${ctl}.editor.text().length } })`);
    wc.paste();
    await waitFor(`${ctl}.editor.text().includes('a')`, 'the text');
    await sleep(300);
    check(fs.readdirSync(folder).length === 1, 'text with a picture of it pastes as text, and saves nothing');

    // 3. a second screenshot gets a name of its own
    await js(`${ctl}.editor.view.dispatch({ selection: { anchor: 0 } })`);
    await put({ 'image/png': new Blob([picture.toPNG()], { type: 'image/png' }) });
    wc.paste();
    await waitFor(`(${ctl}.editor.text().match(/!\\[\\]\\(/g) ?? []).length === 2`, 'the second link');
    check(fs.readdirSync(folder).length === 2, 'a second picture pasted at once is kept beside the first');
    await js(`${ctl}.editor.undo ? ${ctl}.editor.undo() : null`);
    console.log('[e2e] ALL CHECKS PASSED');
  } catch (e) {
    console.error('[e2e] FAILED', e);
    await shot('failure').catch(() => {});
    process.exitCode = 1;
  } finally {
    app.quit();
  }
};
