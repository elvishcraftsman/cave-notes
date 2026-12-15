// Styled blocks have a frame and can be in list items; `::: slide` blocks are the slides of a page that is not a presentation;
// `presentation: true` makes a presentation and a theme alone does not; a page with slides exports as one PDF with its slides
// after it. Run: node e2e/run.mjs e2e/slide-blocks.cjs
const fs = require('node:fs');
const path = require('node:path');
module.exports = async ({ win, app }) => {
  const ws = process.env.CAVE_SAMPLE ?? '/tmp/cave-sample';
  const shots = process.env.CAVE_SHOTS ?? '/tmp/cave-shots';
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
  const shot = async (name) => fs.writeFileSync(path.join(shots, `${name}.png`), (await wc.capturePage()).toPNG());
  const open = async (file, needle) => {
    await js(`${ctl}.openPage(${JSON.stringify(file)}, { reveal: true, focus: true })`);
    await waitFor(`${ctl}.editor.text().includes(${JSON.stringify(needle)})`, file);
    await sleep(400);
  };
  try {
    fs.writeFileSync(path.join(ws, 'Lesson.md'), [
      '---', 'presentationTheme: Midnight', '---', '# Lesson', '', 'Notes for the class.', '',
      '::: slide', '# Grace', 'It is a gift', '', '---', '', '# Three points', '', '- Not earned', ':::', '',
      '5. Where we stand', '   ::: note', '   Inside the item.', '   :::', '6. Next', '',
    ].join('\n'));
    fs.writeFileSync(path.join(ws, 'Theme only.md'), '---\npresentationTheme: Clean\n---\n# Theme only\n\nNo slides here.\n');
    fs.writeFileSync(path.join(ws, 'Deck.md'), '---\npresentation: true\n---\n# One\n\n---\n\n# Two\n');
    await waitFor(`${ctl} && ${ctl}.workspace.value && ${ctl}.tree.rows.length > 0`, 'workspace');
    await waitFor(`${ctl}.indexStatus.value.state === 'ready'`, 'indexing');

    // 1. a page with slide blocks: the Present button, and only the blocks are slides
    await open('Lesson.md', 'Three points');
    await js(`${ctl}.editor.view.dispatch({ selection: { anchor: ${ctl}.editor.text().length } })`);
    await sleep(300);
    check(await js(`${ctl}.slideMode.value === 'blocks'`), 'a page with ::: slide blocks has slides in its blocks');
    check(await js(`!!document.querySelector('[aria-label="Present"]')`), 'and the Present button');
    const built = await js(`${ctl}.buildPresentation().then((b) => ({ n: b.placed.length, theme: b.theme.name, warnings: b.warnings }))`);
    console.log('[e2e] slides:', JSON.stringify(built));
    check(built.n === 2 && built.theme === 'Midnight', 'the two slides of the block, in the page’s theme');

    // 2. frames: around the slide block, and around the block in the list item, which starts at the item's text
    const frames = await js(`(() => {
      const lines = [...document.querySelectorAll('.cm-line')];
      const line = (t) => lines.find((l) => l.textContent.includes(t));
      const c = document.querySelector('.cm-content').getBoundingClientRect().left;
      const before = (l) => { const s = getComputedStyle(l, '::before'); return { content: s.content, top: s.borderTopWidth, left: s.borderLeftWidth }; };
      const item = line('Where we stand');
      const inside = line('Inside the item.');
      const range = document.createRange();
      const text = inside.lastChild;
      range.selectNodeContents(inside);
      return {
        slideTop: before(line('::: slide')), slideBody: before(line('It is a gift')),
        frameLeft: Math.round(inside.getBoundingClientRect().left + parseFloat(getComputedStyle(inside).borderLeftWidth) - c),
        itemText: Math.round(item.getBoundingClientRect().left + parseFloat(getComputedStyle(item).paddingLeft) - c),
        insideText: Math.round(range.getClientRects()[0].left - c),
      };
    })()`);
    console.log('[e2e] frames:', JSON.stringify(frames));
    check(frames.slideTop.content === '""' && frames.slideTop.top === '1px' && frames.slideBody.left === '1px', 'the slide block has a frame: its top on the fence, its sides on its lines');
    check(Math.abs(frames.frameLeft - frames.itemText) <= 2, 'the block in the list item starts where the item’s text does');
    check(frames.insideText > frames.frameLeft + 4, 'and its text is inside the frame');
    await shot('slide-blocks');

    // 3. the sidebar still lists the page's headings
    check(await js(`!document.querySelector('.slide-outline')`), 'the outline of a page with slide blocks lists headings, not slides');

    // 4. a theme alone is not a presentation; presentation: true is
    await open('Theme only.md', 'No slides here');
    check(await js(`${ctl}.slideMode.value === null && !document.querySelector('[aria-label="Present"]')`), 'presentationTheme alone does not make a presentation');
    await open('Deck.md', '# Two');
    check(await js(`${ctl}.slideMode.value === 'page' && !!document.querySelector('[aria-label="Present"]')`), 'presentation: true does');

    // 5. the page with its slides after it, as one PDF: the page's pages, then two slide-sized pages
    await open('Lesson.md', 'Three points');
    const out = path.join(shots, 'lesson.pdf');
    const { dialog } = require('electron');
    const real = dialog.showSaveDialog;
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: out });
    try {
      const ok = await js(`${ctl}.exportPageWithSlides({ markdown: ${ctl}.editor.text(), title: 'Lesson', style: ${ctl}.exportStyleSets()[0].set })`);
      check(ok === true, 'the export reports a file');
    } finally {
      dialog.showSaveDialog = real;
    }
    await js(`${ctl}.closeDialog()`);
    const { PDFDocument } = require('pdf-lib');
    const pdf = await PDFDocument.load(fs.readFileSync(out));
    const sizes = pdf.getPages().map((p) => { const { width, height } = p.getSize(); return `${Math.round(width)}x${Math.round(height)}`; });
    console.log('[e2e] pdf pages:', sizes.join(' '));
    check(sizes.length >= 3 && sizes.slice(-2).every((s) => s === '960x540') && sizes[0] !== '960x540', 'the PDF is the page, then its two slides at the slide size');

    // 6. Export Page… leaves the slides out unless they are asked for
    await js(`${ctl}.openExport()`);
    await waitFor(`document.querySelector('[aria-label="What to export"]')`, 'the choice of what to export');
    const exportWith = async (what, name) => {
      const file = path.join(shots, name);
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
      await js(`(() => { const set = (l, v) => { const s = document.querySelector('[aria-label="' + l + '"]'); if (s.value !== v) { s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); } }; ${what ? `set('What to export', '${what}');` : ''} set('Format', 'pdf'); })()`);
      await sleep(1200);
      await shot(name.replace('.pdf', '-dialog'));
      await js(`[...document.querySelectorAll('.dialog-actions button')].find((b) => b.innerText === 'Export…').click()`);
      for (let i = 0; i < 100 && !fs.existsSync(file); i++) await sleep(100);
      await sleep(400);
      dialog.showSaveDialog = real;
      return require('node:child_process').execFileSync('pdftotext', ['-layout', file, '-']).toString();
    };
    const plain = await exportWith(null, 'lesson-page.pdf');
    check(/Lesson/.test(plain) && !/Three points|It is a gift/.test(plain), 'the PDF of the page has nothing of its slides');
    await js(`${ctl}.closeDialog()`);
    await js(`${ctl}.openExport()`);
    await waitFor(`document.querySelector('[aria-label="What to export"]')`, 'the export window again');
    check(/Three points/.test(await exportWith('text', 'lesson-text.pdf')), 'and has their text when that is chosen');
    console.log('[e2e] ALL CHECKS PASSED');
  } catch (e) {
    console.error('[e2e] FAILED', e);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
};
