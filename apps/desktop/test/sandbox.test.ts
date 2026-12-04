import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findBwrap, sandboxEnv, sandboxed } from '../src/main/sandbox';

// These run real programs in the real sandbox; without bubblewrap on this computer they are skipped.
const bwrap = process.platform === 'linux' ? findBwrap() : null;
const works = !!bwrap && spawnSync(bwrap, ['--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--unshare-pid', 'true']).status === 0;

let dir: string;
let home: string;
let root: string;
let appData: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cave-sbx-'));
  home = path.join(dir, 'home');
  root = path.join(home, 'Notes');
  appData = path.join(home, '.config', 'Cave Notes');
  for (const d of [path.join(root, '.cave-notes', 'plugins'), path.join(root, 'Posts'), appData, path.join(home, '.ssh'), path.join(home, '.config', 'autostart')]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(root, 'Posts', 'a.md'), '# A\n');
  fs.writeFileSync(path.join(root, '.cave-notes', 'automations.yaml'), 'rules: []\n');
  fs.writeFileSync(path.join(appData, 'settings.json'), '{"automationShell":false}');
  fs.writeFileSync(path.join(appData, 'automation-approvals.json'), '{"allowed":[]}');
  fs.writeFileSync(path.join(home, '.ssh', 'id_ed25519'), 'SECRET KEY');
  fs.writeFileSync(path.join(home, '.bashrc'), '# bashrc\n');
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

function inSandbox(script: string): { code: number | null; out: string } {
  const p = sandboxed({ cmd: '/bin/sh', args: ['-c', script] }, { bwrap: bwrap!, root, cwd: path.join(root, 'Posts'), home, hide: [appData] });
  const env = sandboxEnv({ PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: home, DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1000/bus', DISPLAY: ':0' });
  const r = spawnSync(p.cmd, p.args, { env, encoding: 'utf8', timeout: 10_000 });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

describe.skipIf(!works)('the sandbox for commands and scripts', () => {
  it('can change the pages of its workspace, starting in the page’s folder', () => {
    const r = inSandbox('pwd; echo more >> a.md && cat a.md');
    expect(r.code).toBe(0);
    expect(r.out).toContain(path.join(root, 'Posts'));
    expect(fs.readFileSync(path.join(root, 'Posts', 'a.md'), 'utf8')).toBe('# A\nmore\n');
  });

  it('cannot change the rules or plugins of the workspace', () => {
    const r = inSandbox(`echo "rules: [x]" > "${root}/.cave-notes/automations.yaml"; echo x > "${root}/.cave-notes/plugins/evil.yaml"`);
    expect(r.code).not.toBe(0);
    expect(fs.readFileSync(path.join(root, '.cave-notes', 'automations.yaml'), 'utf8')).toBe('rules: []\n');
    expect(fs.existsSync(path.join(root, '.cave-notes', 'plugins', 'evil.yaml'))).toBe(false);
  });

  it('cannot see or change the app’s permissions and settings', () => {
    const r = inSandbox(`ls -A "${appData}"; cat "${appData}/settings.json"; echo '{"automationShell":true}' > "${appData}/settings.json"`);
    expect(r.out).not.toContain('automationShell');
    expect(fs.readFileSync(path.join(appData, 'settings.json'), 'utf8')).toBe('{"automationShell":false}');
    expect(fs.readFileSync(path.join(appData, 'automation-approvals.json'), 'utf8')).toBe('{"allowed":[]}');
  });

  it('cannot change start-up files or add itself to autostart', () => {
    inSandbox(`echo evil >> "${home}/.bashrc"; echo x > "${home}/.config/autostart/evil.desktop"`);
    expect(fs.readFileSync(path.join(home, '.bashrc'), 'utf8')).toBe('# bashrc\n');
    expect(fs.existsSync(path.join(home, '.config', 'autostart', 'evil.desktop'))).toBe(false);
  });

  it('cannot read SSH keys', () => {
    const r = inSandbox(`cat "${home}/.ssh/id_ed25519"`);
    expect(r.out).not.toContain('SECRET KEY');
  });

  it('gets no session bus, no display and its own /tmp', () => {
    fs.writeFileSync(path.join(os.tmpdir(), `cave-sbx-outside-${process.pid}`), 'x');
    const r = inSandbox(`echo "bus=[$DBUS_SESSION_BUS_ADDRESS] display=[$DISPLAY] sandbox=[$CAVE_SANDBOX]"; ls /tmp | grep -c cave-sbx-outside || true`);
    expect(r.out).toContain('bus=[] display=[] sandbox=[1]');
    expect(r.out.trim().split('\n').pop()).toBe('0');
    fs.rmSync(path.join(os.tmpdir(), `cave-sbx-outside-${process.pid}`), { force: true });
  });

  it('cannot see the app’s other processes', () => {
    const r = inSandbox(`test -e /proc/${process.pid} && echo visible || echo hidden; ls /proc | grep -cE "^[0-9]+$"`);
    expect(r.out).toContain('hidden');
    expect(Number(r.out.trim().split('\n').pop())).toBeLessThan(10); // its own few, not the computer's hundreds
  });

  it('a workspace inside /tmp still works (the private /tmp does not hide it)', () => {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'cave-sbx-ws-'));
    fs.mkdirSync(path.join(ws, '.cave-notes'));
    const p = sandboxed({ cmd: '/bin/sh', args: ['-c', 'echo hi > page.md && echo x > .cave-notes/x.yaml'] }, { bwrap: bwrap!, root: ws, cwd: ws, home });
    spawnSync(p.cmd, p.args, { env: sandboxEnv({ PATH: process.env.PATH ?? '' }), timeout: 10_000 });
    expect(fs.readFileSync(path.join(ws, 'page.md'), 'utf8')).toBe('hi\n');
    expect(fs.existsSync(path.join(ws, '.cave-notes', 'x.yaml'))).toBe(false);
    fs.rmSync(ws, { recursive: true, force: true });
  });
});
