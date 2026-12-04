// Helpers for the window hardening scripts (run by run.mjs inside the real app, through its CAVE_E2E hook).
const fs = require('node:fs');
const path = require('node:path');

module.exports = function helpers({ win, app }) {
  const ws = process.env.CAVE_SAMPLE;
  const js = (c) => win.webContents.executeJavaScript(c, true);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const results = [];
  const waitFor = async (expr, what, ms = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await js(`Boolean(${expr})`).catch(() => false)) return;
      await sleep(100);
    }
    throw new Error(`timeout waiting for ${what}`);
  };
  const check = (ok, what) => {
    results.push([!!ok, what]);
    console.log(`[harden] ${ok ? 'ok' : 'CHECK FAILED'}: ${what}`);
  };
  const write = (rel, text) => {
    const p = path.join(ws, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, text);
  };
  // every address the window or its frames ask for, from now on
  const requests = [];
  win.webContents.session.webRequest.onBeforeRequest((d, cb) => {
    requests.push(d.url);
    cb({});
  });
  const outside = () => requests.filter((u) => !/^(file|devtools|chrome|cave-asset|cave-frame|data|blob|about):/.test(u));
  const ready = async () => {
    await waitFor('window.__cave && window.__cave.workspace.value && window.__cave.tree.rows.length > 0', 'workspace');
    await waitFor("window.__cave.indexStatus.value.state === 'ready'", 'indexing');
    await sleep(500);
  };
  const open = async (rel) => {
    await js(`window.__cave.openPage(${JSON.stringify(rel)}, { reveal: true })`);
    await sleep(800);
  };
  /** the frames of ```html blocks, as the main process sees them */
  const frames = () => win.webContents.mainFrame.framesInSubtree.filter((f) => f.url.startsWith('cave-frame:'));
  const inFrame = async (f, code) => {
    try {
      return await Promise.race([f.executeJavaScript(code, true), sleep(3000).then(() => '(no answer)')]);
    } catch (e) {
      return `(threw ${e.message})`;
    }
  };
  /** the frame whose text has this in it */
  const frameWith = async (text) => {
    for (const f of frames()) if (String(await inFrame(f, 'document.body ? document.body.textContent : ""')).includes(text)) return f;
    return null;
  };
  const finish = () => {
    const bad = results.filter(([ok]) => !ok);
    console.log(bad.length ? `[harden] FAILED: ${bad.length} of ${results.length}` : `[harden] PASSED (${results.length} checks)`);
    app.exit(bad.length ? 1 : 0);
  };
  return { frameWith, ws, js, sleep, waitFor, check, write, requests, outside, ready, open, frames, inFrame, finish };
};
