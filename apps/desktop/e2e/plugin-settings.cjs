// The settings pages of plugins, in the real app. Run: node e2e/run.mjs e2e/plugin-settings.cjs
const fs = require('node:fs');
const path = require('node:path');
module.exports = async ({ win, app }) => {
  const shots = process.env.CAVE_SHOTS;
  const ws = process.env.CAVE_SAMPLE ?? '/tmp/cave-sample';
  const js = (c) => win.webContents.executeJavaScript(c, true);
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
  const shot = async (n) => {
    await sleep(400);
    const img = await Promise.race([win.webContents.capturePage(), sleep(5000).then(() => null)]);
    if (img) fs.writeFileSync(path.join(shots, `${n}.png`), img.toPNG());
  };
  const type = async (sel, text) => {
    await js(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); i.focus(); i.select && i.select(); })()`);
    await win.webContents.insertText(text);
  };
  const bad = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') bad.push(e.message); });
  try {
    win.setSize(1200, 800);
    await waitFor('window.__cave && window.__cave.workspace.value && window.__cave.tree.rows.length > 0', 'workspace');
    await waitFor("window.__cave.indexStatus.value.state === 'ready'", 'indexing');
    // a plugin of the workspace, with every kind of field
    // (put there as an installed one: the e2e worker takes text only, so files cannot be handed to it)
    const dir = path.join(ws, '.cave-notes/plugins/Margin marks');
    fs.mkdirSync(path.join(dir, 'automations'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'plugin.yaml'), 'plugin:\n  id: marks\n  name: Margin marks\n  version: 1.0.0\n  description: Puts a mark before the text.\nautomations:\n  - automations/a.yaml\nsettings:\n  about: { type: info, label: "Used by Mark in the Plugins menu." }\n  mark: { type: text, label: Mark, default: "> " }\n  times: { type: number, label: "How many", hint: "One is usual.", default: 1, min: 1, max: 5 }\n  where: { type: select, label: Where, options: [before, after] }\n  loud: { type: boolean, label: "Say so when it is done", hint: "A short message." }\n');
    fs.writeFileSync(path.join(dir, 'automations/a.yaml'), 'rules:\n  - id: marks\n    on: { plugin: "Mark" }\n    ask:\n      m: { type: info, label: "${settings.mark}|${settings.times}|${settings.where}|${settings.loud}" }\n    do:\n      - log: x\n');
    fs.writeFileSync(path.join(dir, '.installed.json'), JSON.stringify({ plugin: 'marks', name: 'Margin marks', version: '1.0.0', scope: 'workspace', installed: '2026-12-15T00:00:00Z', updated: '2026-12-15T00:00:00Z', renamed: {}, answers: {}, items: [], pages: [] }));
    await js(`window.__cave.ws.automationReload()`);
    const label = () => js(`window.__cave.ws.automationPluginAsk('marks', 'Home.md', '', false).then((a) => a[0].label)`);
    check((await label()) === '> |1|before|false', 'its rule reads the defaults');

    await js(`window.__cave.openPreferences()`);
    await waitFor(`document.querySelector('.prefs-nav .prefs-group')`, 'the Plugins heading');
    const pages = await js(`[...document.querySelectorAll('.prefs-nav button')].map((b) => b.innerText)`);
    check(pages.at(-1) === 'Estimate page count' && !pages.includes('Margin marks'), 'a plugin of the app is under App Preferences');
    await js(`document.querySelector('[data-page="plugin:Estimate page count"]').click()`);
    await waitFor(`document.querySelector('.plugin-settings input')`, 'its page');
    await type('.plugin-settings input', '500');
    await shot('plugin-settings-app');
    await js(`document.querySelector('.plugin-settings input').blur()`);
    await sleep(300);
    check(/at 500 words per page/.test(await js(`window.__cave.ws.automationPluginAsk('estimate-page-count', 'Home.md', 'a b', false).then((a) => a[0].label)`)), 'the page count uses the number at once');
    await js(`window.__cave.closeDialog()`);

    // the button in All plugins… leads to the page of a workspace's plugin
    await js(`window.__cave.dialog.value = { kind: 'plugins' }`);
    await waitFor(`[...document.querySelectorAll('.plugin-row')].some((r) => r.innerText.includes('Margin marks') && r.innerText.includes('Settings'))`, 'the Settings button');
    await js(`[...[...document.querySelectorAll('.plugin-row')].find((r) => r.innerText.includes('Margin marks') && r.innerText.includes('Settings')).querySelectorAll('button')].find((b) => b.innerText === 'Settings…').click()`);
    await waitFor(`document.querySelector('.plugin-settings h3')?.textContent === 'Margin marks'`, 'the page of the workspace plugin');
    check((await js(`document.querySelector('.pref-tabs .on').innerText`)) === 'Workspace Preferences', 'it is under Workspace Preferences');
    await type('.plugin-settings input[type=number]', '9');
    await js(`document.activeElement.blur()`);
    await waitFor(`document.querySelector('.plugin-settings .field-error')`, 'the message');
    check(/at most 5/.test(await js(`document.querySelector('.plugin-settings .field-error').innerText`)) && /\|1\|/.test(await label()), 'a number out of range is refused and said');
    await shot('plugin-settings-workspace');
    await type('.plugin-settings input[type=number]', '3');
    await js(`document.activeElement.blur()`);
    await js(`(() => { const s = document.querySelector('.plugin-settings select'); s.value = 'after'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(200);
    await js(`document.querySelector('.plugin-settings input[role=switch]').click()`);
    await sleep(200);
    // typed, and the window closed without leaving the field
    await type('.plugin-settings input[type=text]', '* ');
    await js(`window.__cave.closeDialog()`);
    await sleep(400);
    check((await label()) === '* |3|after|true', `every field is kept (${await label()})`);
    const f = path.join(ws, '.cave-notes/plugins/Margin marks/settings.yaml');
    check(/times: 3/.test(fs.readFileSync(f, 'utf8')), 'in the plugin’s folder');
    await js(`window.__cave.openPreferences('plugin:Margin marks', 'workspace')`);
    await waitFor(`document.querySelector('.plugin-settings .dialog-actions button:not(:disabled)')`, 'Reset to Defaults');
    await js(`document.querySelector('.plugin-settings .dialog-actions button').click()`);
    await waitFor(`document.querySelector('.plugin-settings .dialog-actions button').disabled`, 'the defaults');
    check((await label()) === '> |1|before|false' && !fs.existsSync(f), 'Reset to Defaults');
    const real = bad.filter((m) => !/Failed to load resource/.test(m));
    check(real.length === 0, `no errors in the console${real.length ? `: ${real[0]}` : ''}`);
    console.log('[e2e] ALL CHECKS PASSED');
  } catch (e) {
    console.error('[e2e] FAILED', e);
    console.error(bad.slice(0, 5));
    await shot('failure').catch(() => {});
    process.exitCode = 1;
  } finally {
    app.quit();
  }
};
