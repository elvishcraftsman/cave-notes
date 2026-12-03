// Words in table cells are not broken when they are shorter than the word limit setting. Run: node e2e/run.mjs e2e/table-words.cjs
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
  // every word of the cells matched by `sel`, with whether it is drawn on more than one line
  const broken = (sel) => js(`(() => {
    const out = [];
    for (const cell of document.querySelectorAll(${JSON.stringify(sel)})) {
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        for (const m of n.data.matchAll(/\\S+/g)) {
          const r = document.createRange();
          r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
          const tops = new Set([...r.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top)));
          if (tops.size > 1) out.push(m[0]);
        }
      }
    }
    return out;
  })()`);
  const words = ['Responsibilities', 'Implementation', 'Acknowledgement', 'Characteristics', 'Troubleshooting', 'Administration', 'Recommendations', 'Infrastructure'];
  try {
    win.setSize(900, 800);
    const head = words.map((w, i) => `H${i}`).join(' | ');
    const row = words.join(' | ');
    const longWord = 'Pneumonoultramicroscopicsilicovolcanoconiosis';
    fs.writeFileSync(path.join(ws, 'Words.md'), `# Words\n\n| ${head} |\n|${words.map(() => '---').join('|')}|\n| ${row} |\n| ${[...words].reverse().join(' | ')} |\n| ${longWord} | a | b | c | d | e | f | g |\n`);
    fs.mkdirSync(path.join(ws, 'Things'), { recursive: true });
    for (let i = 0; i < 3; i++) fs.writeFileSync(path.join(ws, 'Things', `T${i}.md`), `---\n${words.map((w, k) => `p${k}: ${w}`).join('\n')}\n---\n# T${i}\n`);
    const view = (wrap) => `\`\`\`view\ntype: table\nquery: under:Things\n${wrap ? 'wrap: true\n' : ''}columns: [title, ${words.map((_, k) => `p${k}`).join(', ')}]\n\`\`\`\n`;
    fs.writeFileSync(path.join(ws, 'View.md'), `# View\n\n${view(true)}`);
    fs.writeFileSync(path.join(ws, 'View2.md'), `# View2\n\n${view(false)}`);
    await waitFor('window.__cave && window.__cave.workspace.value && window.__cave.tree.rows.length > 0', 'workspace');
    await waitFor("window.__cave.indexStatus.value.state === 'ready'", 'indexing');
    await sleep(800);

    await js(`window.__cave.openPage('Words.md', { reveal: true })`);
    await waitFor(`document.querySelectorAll('td.cm-table-cell').length >= 16`, 'the table');
    await sleep(500);
    const md = await broken('.cm-table td.cm-table-cell, .cm-table th.cm-table-cell');
    console.log('[e2e] Markdown table, broken words:', JSON.stringify(md));
    check(md.filter((w) => w !== longWord).length === 0, 'no word under the limit is broken in a Markdown table');
    const longCell = await js(`(() => { const td = [...document.querySelectorAll('td.cm-table-cell')].find((t) => t.textContent.startsWith('Pneumono')); const ch = (() => { const s = document.createElement('span'); s.style.whiteSpace = 'nowrap'; s.textContent = '0'.repeat(100); td.append(s); const w = s.getBoundingClientRect().width / 100; s.remove(); return w; })(); return { width: td.clientWidth, ch }; })()`);
    console.log('[e2e] the long word’s column:', JSON.stringify(longCell));
    check(longCell.width < 30 * longCell.ch && longCell.width > 20 * longCell.ch, 'a word longer than the limit is broken at about the limit (22 letters)');

    // a smaller limit takes effect at once: the long words are now broken
    await js(`document.documentElement.style.setProperty('--vb-word-max', '6')`);
    await sleep(300);
    const small = await broken('.cm-table td.cm-table-cell');
    console.log('[e2e] with a limit of 6, broken words:', small.length);
    check(small.length >= 16, 'lowering the word limit applies straight away');
    await js(`document.documentElement.style.setProperty('--vb-word-max', '22')`);
    await js(`window.__cave.openPage('View.md', { reveal: true })`);
    await waitFor(`document.querySelectorAll('.vb-table tbody tr').length === 3`, 'the view');
    await sleep(500);
    const vb = await broken('.vb-table td');
    console.log('[e2e] view table, broken words:', JSON.stringify(vb));
    check(vb.length === 0, 'no word under the limit is broken in a view table that wraps');
    await js(`window.__cave.openPage('View2.md', { reveal: true })`);
    await waitFor(`document.querySelectorAll('.vb-table tbody tr').length === 3`, 'the other view');
    await sleep(500);
    const vb2 = await broken('.vb-table td');
    console.log('[e2e] view table (not wrapping), broken words:', JSON.stringify(vb2));
    check(vb2.length === 0, 'no word under the limit is broken in a view table that does not wrap');
    console.log('[e2e] ALL CHECKS PASSED');
  } catch (e) {
    console.error('[e2e] FAILED', e);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
};
