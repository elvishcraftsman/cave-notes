// Mermaid diagrams: a ```mermaid block is drawn, an error is shown, and a flowchart becomes a canvas. Run: node e2e/run.mjs e2e/mermaid.cjs
const fs = require('node:fs');
const path = require('node:path');
module.exports = async ({ win, app }) => {
  const shots = process.env.CAVE_SHOTS;
  const ws = process.env.CAVE_SAMPLE ?? '/tmp/cave-sample';
  const js = (c) => win.webContents.executeJavaScript(c, true);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (expr, what, ms = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await js(`Boolean(${expr})`)) return;
      await sleep(100);
    }
    throw new Error(`timeout waiting for ${what}`);
  };
  const check = (c, w) => { if (!c) throw new Error(`CHECK FAILED: ${w}`); console.log('[e2e] ok:', w); };
  // a screenshot, if the display gives one within a few seconds (some compositors never answer)
  const shot = async (n) => {
    await sleep(400);
    const img = await Promise.race([win.webContents.capturePage(), sleep(5000).then(() => null)]);
    if (img) fs.writeFileSync(path.join(shots, `${n}.png`), img.toPNG());
    else console.log(`[e2e] (no screenshot for ${n})`);
  };
  try {
    win.setSize(1360, 900);
    fs.writeFileSync(path.join(ws, 'Flow.md'), [
      '# Flow', '', 'A diagram:', '', '```mermaid', 'flowchart TD',
      '  A([Start]) --> B{Ready?}', '  B -->|yes| C[Ship it]', '  B -- no --> D(Wait)', '  D -.-> B',
      '  subgraph R [Release]', '    C --> E((Done))', '  end', '  style C fill:#f9f,stroke:#333',
      '  C ==> F[Tell]:::loud', '  F --> C', '  classDef loud fill:#ffcc00', '  linkStyle 6 stroke:#ff0000', '```', '',
      '```mermaid', 'sequenceDiagram', '  Alice->>Bob: Hi', '```', '',
      '```mermaid', 'flowchart TD', '  A --> ', '```', '', 'End.', '',
    ].join('\n'));
    await waitFor('window.__cave && window.__cave.workspace.value && window.__cave.tree.rows.length > 0', 'workspace');
    await waitFor("window.__cave.indexStatus.value.state === 'ready'", 'indexing');
    await sleep(800);
    await js(`window.__cave.openPage('Flow.md', { reveal: true })`);
    await waitFor(`document.querySelectorAll('.mm-block').length === 3`, 'three diagram blocks');
    await waitFor(`document.querySelectorAll('.mm-block .mm-diagram svg').length === 2`, 'two diagrams drawn');
    await waitFor(`document.querySelector('.mm-block .mm-error')`, 'the broken one says why');
    console.log('[e2e] error text:', await js(`document.querySelector('.mm-error').textContent`));
    check(await js(`!!window.mermaid`), 'mermaid loaded on demand');
    check((await js(`document.querySelectorAll('[data-mermaid-convert]').length`)) === 1, 'only the flowchart offers Convert to Canvas');
    check((await js(`[...document.querySelectorAll('body > div[id^="dcave-mermaid"], body > svg[id^="cave-mermaid"]')].length`)) === 0, 'no scratch elements left behind');
    await js(`document.querySelector('.mm-block').scrollIntoView()`);
    await shot('mermaid-dark');
    await js(`window.__cave.setTheme ? window.__cave.setTheme('light') : (document.documentElement.dataset.theme = 'light')`);
    await sleep(1500);
    await shot('mermaid-light');
    await js(`document.documentElement.dataset.theme = 'dark'`);
    await sleep(800);

    await js(`document.querySelector('[data-mermaid-convert]').click()`);
    await waitFor(`window.__cave.dialog.value && window.__cave.dialog.value.kind === 'prompt'`, 'name prompt');
    check((await js(`window.__cave.dialog.value.value`)) === 'Flow diagram', 'the name offered is the page name and “diagram”');
    await js(`window.__cave.dialog.value.submit('Flow diagram')`);
    // placed like a new page: beside the page, or (the default) under it
    const spots = [path.join(ws, 'Flow', 'Flow diagram.canvas'), path.join(ws, 'Flow diagram.canvas')];
    for (let i = 0; i < 100 && !spots.some((f) => fs.existsSync(f)); i++) await sleep(100);
    const file = spots.find((f) => fs.existsSync(f)) ?? spots[0];
    check(fs.existsSync(file), 'the canvas file was made');
    const canvas = JSON.parse(fs.readFileSync(file, 'utf8'));
    console.log('[e2e] canvas:\n' + fs.readFileSync(file, 'utf8'));
    const texts = canvas.nodes.filter((n) => n.type === 'text').map((n) => n.text).sort();
    check(JSON.stringify(texts) === JSON.stringify(['Done', 'Ready?', 'Ship it', 'Start', 'Tell', 'Wait']), 'a card per node, with its label');
    check(canvas.nodes.filter((n) => n.type === 'group').length === 1 && canvas.nodes[0].label === 'Release', 'the subgraph is a group, drawn first');
    const by = (t) => canvas.nodes.find((n) => n.text === t);
    check(by('Ready?').shape === 'diamond' && by('Start').shape === 'pill' && by('Done').shape === 'ellipse' && by('Ship it').shape === 'rectangle', 'shapes carried over');
    check(by('Ship it').fill === '#ff99ff', 'inline fill carried over');
    check(canvas.edges.length === 7 && canvas.edges.some((e) => e.label === 'yes') && canvas.edges.some((e) => e.label === 'no'), 'seven arrows with their labels');
    check(by('Tell').fill === '#ffcc00', 'a classDef fill carried over');
    const edgeOf = (a, b) => canvas.edges.find((e) => e.fromNode === by(a).id && e.toNode === by(b).id);
    check(edgeOf('Wait', 'Ready?').lineStyle === 'dashed', 'a dotted link is dashed');
    check(edgeOf('Ship it', 'Tell').lineWidth === 4, 'a thick link is thicker');
    check(edgeOf('Tell', 'Ship it').color === '#ff0000', 'linkStyle colour carried over');
    const back = edgeOf('Wait', 'Ready?');
    const there = edgeOf('Ready?', 'Wait');
    check(back.fromSide !== there.fromSide || back.toSide !== there.toSide, 'two arrows between the same cards take different sides');
    check(by('Start').y < by('Ready?').y && by('Ready?').y < by('Done').y, 'laid out top to bottom like the diagram');
    const g = canvas.nodes[0];
    const inside = (n) => n.x >= g.x && n.y >= g.y && n.x + n.width <= g.x + g.width && n.y + n.height <= g.y + g.height;
    check(inside(by('Ship it')) && inside(by('Done')) && !inside(by('Start')), 'the group holds its members only');
    await waitFor(`window.__cave.current.value && /Flow diagram\.canvas$/.test(window.__cave.current.value.path)`, 'the canvas opens');
    await waitFor(`document.querySelectorAll('.cv-node').length >= 6`, 'canvas cards drawn');
    await waitFor(`document.querySelector('.cv-edge-line[stroke-dasharray]')`, 'a dashed arrow drawn on the canvas');
    check(await js(`[...document.querySelectorAll('.cv-edge-line')].some((p) => p.style.getPropertyValue('--cv-lw') === '4px')`), 'a thick arrow drawn thicker');
    await shot('mermaid-canvas');

    // ---- exports: the save dialog answers by itself
    const { dialog } = require('electron');
    const out = fs.mkdtempSync('/tmp/cave-export-');
    let next = '';
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: next });
    await js(`window.__cave.openPage('Flow.md', { reveal: true })`);
    await waitFor(`document.querySelectorAll('.mm-block').length === 3`, 'back on the page');
    const JSZip = require('jszip');
    for (const format of ['docx', 'odt', 'pdf']) {
      next = path.join(out, `Flow.${format}`);
      const ok = await js(`window.__cave.exportPage({ format: '${format}', markdown: window.__cave.editor.text(), title: 'Flow', style: window.__cave.exportStyleSets()[0].set })`);
      check(ok && fs.existsSync(next), `exported as ${format}`);
      await js(`window.__cave.closeDialog && window.__cave.closeDialog()`);
    }
    const docx = await JSZip.loadAsync(fs.readFileSync(path.join(out, 'Flow.docx')));
    const media = Object.keys(docx.files).filter((f) => /^word\/media\/.+\.png$/.test(f));
    check(media.length === 2, `Word has a picture for each diagram that can be drawn (${media.length})`);
    const pngBytes = await docx.file(media[0]).async('uint8array');
    check(pngBytes.length > 2000 && pngBytes[1] === 0x50, `the picture is a real PNG (${pngBytes.length} bytes)`);
    const wordXml = await docx.file('word/document.xml').async('string');
    check(/<w:t[^>]*>flowchart TD<\/w:t>/.test(wordXml), 'the broken diagram is printed as its text');
    const odt = await JSZip.loadAsync(fs.readFileSync(path.join(out, 'Flow.odt')));
    check(!!odt.file('Pictures/diagram-1.png') && !!odt.file('Pictures/diagram-2.png'), 'OpenDocument has the pictures');
    const pdf = fs.readFileSync(path.join(out, 'Flow.pdf'));
    // Chromium prints the SVG as drawing and text: its labels can be read back out of the PDF
    let pdfText = null;
    try { pdfText = require('node:child_process').execFileSync('pdftotext', [path.join(out, 'Flow.pdf'), '-'], { encoding: 'utf8' }); } catch { /* no pdftotext here */ }
    if (pdfText === null) console.log('[e2e] (pdftotext is not installed: the PDF is not read back)');
    else check(/Ready\?/.test(pdfText) && /Alice/.test(pdfText) && !/flowchart TD\s+A --> B/.test(pdfText), 'the PDF has the diagrams drawn, not their text');
    check(pdf.length > 5000, `the PDF was written (${pdf.length} bytes)`);
    fs.copyFileSync(path.join(out, 'Flow.pdf'), path.join(shots, 'Flow.pdf'));
    console.log('[e2e] ALL CHECKS PASSED');
  } catch (e) {
    console.error('[e2e] FAILED', e);
    await shot('mermaid-failure').catch(() => {});
    process.exitCode = 1;
  } finally {
    app.quit();
  }
};
