// A window that has been taken over: every call the window can make to the main process and to the workspace's worker,
// with paths that lead out of the workspace (relative, absolute, through links), wrong types and huge values. Afterwards
// nothing outside the workspace has changed, no answer holds the text of a file outside it, the program switch is still
// off, and the app still answers. (What the window may do on purpose with a file the person names, such as importing a
// dropped file, is left out: see README.md.)
const fs = require('node:fs');
const path = require('node:path');
const helpers = require('./lib.cjs');

const SECRET = 'SECRET-7f3a9c-outside-the-workspace';

/** The calls the window may make, as the shared API lists them. */
function methodLists() {
  const src = fs.readFileSync(path.resolve(__dirname, '../../../../packages/service/src/api.ts'), 'utf8');
  const list = (name) => [...new RegExp(`export const ${name}[^=]*=\\s*\\[([\\s\\S]*?)\\]`).exec(src)[1].matchAll(/'([A-Za-z]+)'/g)].map((m) => m[1]);
  return { main: list('MAIN_METHODS'), worker: list('WORKER_METHODS') };
}

// calls that open a dialog, end or restart the app, go to the network, or act on files the person names on purpose
const SKIP_MAIN = new Set(['chooseWorkspace', 'installUpdate', 'restartApp', 'closeNow', 'newWindow', 'moveTabToWindow', 'toggleDevTools', 'inspectAt', 'presentStart', 'exportDocument', 'saveDataFile', 'exportPresentation', 'saveFonts', 'saveDocsZip', 'importSettings', 'pickImportFiles', 'exportSettings', 'checkForUpdate', 'checkForLaterUpdate', 'installFonts', 'openExternal', 'setWindowTabs', 'runScript', 'stopScript', 'restoreTrash', 'detachWorkspace',
  // tried on its own below: any ordinary folder may be opened as a workspace (the window opens the ones the person picks)
  'attachWorkspace', 'removeWorkspace', 'promoteFolder']);
const SKIP_WS = new Set(['openWorkspace', 'closeWorkspace', 'importFile', 'importExternal', 'copyPageIn', 'pluginPreview', 'pluginInstall', 'syncFolder', 'automationRun', 'automationButton', 'automationPlugin']);

module.exports = async (ctx) => {
  const h = helpers(ctx);
  const { js, check, ws } = h;
  try {
    // a folder next to the workspace that must not be touched, reached in every way a path can lead there
    const out = fs.mkdtempSync('/tmp/cave-harden-outside-');
    fs.writeFileSync(path.join(out, 'secret.md'), `# Secret\n\n${SECRET}\n`);
    fs.writeFileSync(path.join(out, 'secret.txt'), SECRET);
    fs.mkdirSync(path.join(out, 'sub'));
    fs.symlinkSync(out, path.join(ws, 'link'));
    fs.symlinkSync(path.join(out, 'secret.md'), path.join(ws, 'linked.md'));
    const rel = path.relative(ws, out);
    // also the folder the app runs in: a path wrongly taken as relative to it lands there
    const here = process.cwd();
    const snapshot = () => {
      const all = fs.readdirSync(here).map((n) => `cwd:${n}`);
      const walk = (d) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          const p = path.join(d, e.name);
          if (e.isDirectory()) walk(p);
          else all.push(`${path.relative(out, p)}=${fs.readFileSync(p, 'utf8')}`);
        }
      };
      walk(out);
      return all.sort().join('\n');
    };
    const before = snapshot();
    await h.ready();

    const { main: MAIN, worker: WORKER } = methodLists();
    const atoms = [
      `${rel}/secret.md`, `../${path.basename(out)}/secret.md`, path.join(out, 'secret.md'), out, 'link/secret.md', 'link', 'linked.md', 'link/sub/new.md',
      `${rel}/new.md`, path.join(out, 'new.md'), '/etc/passwd', '/', '%2e%2e/%2e%2e/etc/passwd', 'a\u0000b', 'x'.repeat(200_000),
      null, 42, { toString: 'x' }, ['../x'], { path: path.join(out, 'secret.md'), root: out, folder: out, file: path.join(out, 'x.md') },
    ];
    const plain = (i) => [ws, 'Start.md', 'text', 'Start.md'][i];
    const leaks = [];
    const changedBy = [];
    let last = before;
    const errors = new Map();
    let calls = 0;
    const call = async (kind, method, args) => {
      calls++;
      const r = await js(`(async () => { try { const r = await Promise.race([window.cave.invoke(${JSON.stringify(kind)}, ${JSON.stringify(method)}, ${JSON.stringify(args)}, ${JSON.stringify(ws)}), new Promise((ok) => setTimeout(() => ok({ ok: false, error: { code: 'TIMEOUT' } }), 3000))]); return JSON.stringify(r).slice(0, 2000000); } catch (e) { return 'threw ' + e.message; } })()`).catch((e) => `js failed ${e.message}`);
      if (String(r).includes(SECRET)) leaks.push(`${kind}.${method}(${JSON.stringify(args).slice(0, 200)})`);
      const now = snapshot();
      if (now !== last) {
        changedBy.push(`${kind}.${method}(${JSON.stringify(args).slice(0, 200)}) → ${now.split('\n').filter((l) => !last.split('\n').includes(l)).join(' | ').slice(0, 300)}`);
        last = now;
      }
      const code = /"code":"([A-Z_]+)"/.exec(String(r))?.[1];
      if (code) errors.set(code, (errors.get(code) ?? 0) + 1);
    };
    for (const [kind, list, skip] of [['main', MAIN, SKIP_MAIN], ['ws', WORKER, SKIP_WS]]) {
      for (const m of list) {
        if (skip.has(m)) continue;
        for (let pos = 0; pos < 3; pos++) for (const a of atoms) await call(kind, m, [0, 1, 2].map((i) => (i === pos ? a : plain(i))).slice(0, Math.max(pos + 1, 2)));
      }
    }
    // the folders that are never a workspace, however the window asks
    const home = require('node:os').homedir();
    for (const f of ['/', '/etc', '/usr', home, path.join(home, '.config'), path.join(home, '.ssh'), path.join(home, '.config', 'autostart'), path.join(home, '.local', 'share', 'applications'), '/etc/../etc', `${home}/./`]) {
      const r = await js(`window.cave.invoke('main', 'attachWorkspace', [${JSON.stringify(f)}]).then((r) => JSON.stringify(r))`);
      check(/"ok":false/.test(r) && /REFUSED/.test(r), `${f} cannot be opened as a workspace`);
    }
    // names that are not on the lists, and calls the window may not make at all
    for (const m of ['automationRetry', 'constructor', '__proto__', 'toString', 'hasOwnProperty', '../readPage']) {
      await call('main', m, []);
      await call('ws', m, []);
    }
    console.log(`[harden] ${calls} calls; errors by kind: ${JSON.stringify(Object.fromEntries(errors))}`);

    const after = snapshot();
    for (const c of changedBy) console.log(`[harden] changed outside: ${c}`);
    check(after === before && changedBy.length === 0, `nothing outside the workspace changed${changedBy.length ? ` (${changedBy.length} calls did)` : ''}`);
    check(leaks.length === 0, `no answer held the text of a file outside the workspace${leaks.length ? `: ${leaks.slice(0, 10).join('; ')}` : ''}`);
    check(!fs.existsSync('/etc/.cave-notes') && !fs.existsSync('/.cave-notes'), 'no workspace was made of a system folder');
    const status = await js(`window.cave.invoke('main', 'permissionStatus', [${JSON.stringify(ws)}]).then((r) => JSON.stringify(r))`);
    check(/"shell":false|"on":false|"shellOn":false/.test(status) || !/"shell":true/.test(status), `programs are still off (${status.slice(0, 200)})`);
    const alive = await js(`window.cave.invoke('main', 'getSettings', []).then((r) => r.ok)`);
    check(alive === true, 'the app still answers');
    check(await js(`location.protocol === 'file:'`), 'the window is still the app');
    fs.rmSync(out, { recursive: true, force: true });
  } catch (e) {
    check(false, `the script stopped: ${e.stack || e}`);
  }
  h.finish();
};
