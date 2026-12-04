// Runs the built app (npm run build first) in a virtual display against a fresh workspace, once per script here, and fails if
// any script fails. Part of `npm run harden`, never of `npm test`. Skipped where there is no xvfb-run or no Electron binary.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, '../..');
const electron = path.resolve(app, '../../node_modules/.bin/electron');
const scripts = process.argv.slice(2).length ? process.argv.slice(2).map((s) => path.resolve(s)) : fs.readdirSync(here).filter((f) => f.endsWith('.harden.cjs')).sort().map((f) => path.join(here, f));

if (spawnSync('which', ['xvfb-run']).status !== 0 || !fs.existsSync(electron)) {
  console.log('[window] skipped: needs xvfb-run and the Electron binary');
  process.exit(0);
}
if (!fs.existsSync(path.join(app, 'dist', 'main.cjs'))) {
  console.error('[window] build the app first: npm run build');
  process.exit(1);
}

let failed = 0;
for (const script of scripts) {
  const ws = fs.mkdtempSync('/tmp/cave-harden-ws-');
  const userData = fs.mkdtempSync('/tmp/cave-harden-ud-');
  // the app runs in an empty folder of its own: a path the app wrongly takes as relative to where it runs lands there, and
  // the scripts check that nothing does
  const cwd = fs.mkdtempSync('/tmp/cave-harden-cwd-');
  fs.writeFileSync(path.join(ws, 'Start.md'), '# Start\n');
  console.log(`\n[window] ${path.basename(script)}`);
  const child = spawn('xvfb-run', ['-a', '-s', '-screen 0 1440x900x24', electron, '--no-sandbox', '--disable-gpu', `--user-data-dir=${userData}`, app], {
    stdio: ['ignore', 'pipe', 'pipe'],
    cwd,
    env: { ...process.env, CAVE_WORKER_NODE: '1', CAVE_OPEN: ws, CAVE_SAMPLE: ws, CAVE_E2E: script, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
  });
  let out = '';
  const show = (b) => {
    const s = b.toString();
    out += s;
    for (const l of s.split('\n')) if (/\[harden\]|CHECK FAILED|Error|not ok/.test(l) && !/dbus|Fontconfig|gpu|GPU|viz|NODE_OPTION/.test(l)) console.log(l);
  };
  child.stdout.on('data', show);
  child.stderr.on('data', show);
  const timer = setTimeout(() => child.kill("SIGKILL"), 20 * 60_000);
  const code = await new Promise((r) => child.on('exit', r));
  clearTimeout(timer);
  const passed = /\[harden\] PASSED/.test(out) && !/CHECK FAILED/.test(out);
  console.log(`[window] ${path.basename(script)}: ${passed ? 'passed' : `FAILED (exit ${code})`}`);
  if (!passed) failed++;
  fs.rmSync(ws, { recursive: true, force: true, maxRetries: 3 });
  fs.rmSync(userData, { recursive: true, force: true, maxRetries: 3 });
  fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 3 });
}
process.exit(failed ? 1 : 0);
