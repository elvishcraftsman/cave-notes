import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const APPRUN = path.join(__dirname, '..', 'packaging', 'AppRun');
const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'cn-apprun-'));

/** An AppRun next to a fake app, and the folders it works with. `body` is what the fake app does. */
function setup(body: string) {
  const here = tmp();
  fs.mkdirSync(path.join(here, 'app'));
  fs.copyFileSync(APPRUN, path.join(here, 'AppRun'));
  fs.chmodSync(path.join(here, 'AppRun'), 0o755);
  fs.writeFileSync(path.join(here, 'app', 'cave-notes'), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  const state = tmp();
  const apps = tmp();
  const target = path.join(apps, 'Cave_Notes-1.0.0-x86_64.AppImage');
  const prev = path.join(apps, 'Cave_Notes-previous-1.0.0.AppImage');
  fs.writeFileSync(target, '#!/bin/sh\necho NEW-MAIN\n', { mode: 0o755 });
  fs.writeFileSync(prev, '#!/bin/sh\necho "OLD-RAN $*"\n', { mode: 0o755 });
  fs.mkdirSync(path.join(state, 'cave-notes'));
  return { here, state, apps, target, prev };
}

const run = (c: ReturnType<typeof setup>, env: Record<string, string> = {}, args: string[] = []) =>
  spawnSync('/bin/sh', [path.join(c.here, 'AppRun'), ...args], {
    encoding: 'utf8',
    env: { PATH: '/usr/bin:/bin', HOME: c.state, XDG_STATE_HOME: c.state, XDG_RUNTIME_DIR: c.state, APPIMAGE: c.target, CAVE_SANDBOX: '1', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

describe('AppRun failsafe', () => {
  it('passes a clean run through untouched', () => {
    const c = setup('echo up; exit 0');
    const r = run(c);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('up');
    expect(r.stderr).not.toContain('did not start');
  });
  it('leaves an end after a successful start alone, even with an error status', () => {
    const c = setup('echo ok > "$CAVE_STARTUP_MARK"; exit 3');
    const r = run(c);
    expect(r.status).toBe(3);
    expect(r.stderr).not.toContain('did not start');
  });
  it('says so when the start failed and there is nothing to go back to', () => {
    const c = setup('exit 7');
    const r = run(c);
    expect(r.status).toBe(7);
    expect(r.stderr).toContain('did not start (exit status 7)');
    expect(r.stderr).toContain('no earlier version');
  });
  it('runs the earlier version once when asked, and changes nothing', () => {
    const c = setup('exit 7');
    fs.writeFileSync(path.join(c.state, 'cave-notes', 'previous'), `${c.prev}\t1.0.0\n`);
    const r = run(c, { CAVE_FAILSAFE_ANSWER: 'once' }, ['some-folder']);
    expect(r.stdout).toContain('OLD-RAN some-folder');
    expect(fs.readFileSync(c.target, 'utf8')).toContain('NEW-MAIN');
  });
  it('goes back for good when asked: the earlier version takes the main name, the failing one is kept, the version is not offered again', () => {
    const c = setup('exit 7');
    fs.writeFileSync(path.join(c.state, 'cave-notes', 'previous'), `${c.prev}\t1.0.0\n`);
    fs.writeFileSync(path.join(c.state, 'cave-notes', 'pending'), JSON.stringify({ from: '1.0.0', to: '1.1.0', appImage: c.target }));
    const r = run(c, { CAVE_FAILSAFE_ANSWER: 'restore' });
    expect(r.stdout).toContain('OLD-RAN');
    expect(fs.readFileSync(c.target, 'utf8')).toContain('OLD-RAN');
    expect(fs.readFileSync(path.join(c.apps, 'Cave_Notes-failed-1.1.0.AppImage'), 'utf8')).toContain('NEW-MAIN');
    expect(fs.readFileSync(path.join(c.state, 'cave-notes', 'skip-version'), 'utf8').trim()).toBe('1.1.0');
    expect(fs.existsSync(path.join(c.state, 'cave-notes', 'pending'))).toBe(false);
    expect(fs.existsSync(c.prev)).toBe(true);
  });
  it('goes back by itself right after an update when there is no way to ask', () => {
    const c = setup('exit 7');
    fs.writeFileSync(path.join(c.state, 'cave-notes', 'previous'), `${c.prev}\t1.0.0\n`);
    fs.writeFileSync(path.join(c.state, 'cave-notes', 'pending'), JSON.stringify({ from: '1.0.0', to: '1.1.0', appImage: c.target }));
    const r = run(c);
    expect(r.stdout).toContain('OLD-RAN');
  });
  it('only tells, when there is no way to ask and the app was not just updated', () => {
    const c = setup('exit 7');
    fs.writeFileSync(path.join(c.state, 'cave-notes', 'previous'), `${c.prev}\t1.0.0\n`);
    const r = run(c);
    expect(r.status).toBe(7);
    expect(r.stdout).not.toContain('OLD-RAN');
    expect(fs.readFileSync(c.target, 'utf8')).toContain('NEW-MAIN');
  });
  it('does not supervise a self-test, and can be turned off', () => {
    const c = setup('echo "args: $*"; exit 7');
    expect(run(c, {}, ['--self-test']).status).toBe(7);
    const off = run(c, { CAVE_NO_FAILSAFE: '1' });
    expect(off.status).toBe(7);
    expect(off.stderr).not.toContain('did not start');
  });
  it('does not take a signal the person sent for a failure', () => {
    const c = setup('kill -TERM $$');
    fs.writeFileSync(path.join(c.state, 'cave-notes', 'previous'), `${c.prev}\t1.0.0\n`);
    const r = run(c, { CAVE_FAILSAFE_ANSWER: 'restore' });
    expect(r.stdout).not.toContain('OLD-RAN');
  });
});
