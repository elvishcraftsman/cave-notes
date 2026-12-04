import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { workspaceRefusal } from '../src/main/workspace-guard';

describe('folders that are never a workspace', () => {
  const home = '/home/lynn';
  const no = (p: string, o = {}): string | null => workspaceRefusal(p, { home, ...o });

  it('refuses the whole computer, the home folder, system folders and the hidden folders of programs', () => {
    for (const p of ['/', '/home/lynn', '/home', '/etc', '/usr/share', '/var/lib', '/home/lynn/.config', '/home/lynn/.config/autostart', '/home/lynn/.ssh', '/home/lynn/.local/share/applications', '/root']) expect(no(p), p).not.toBeNull();
  });

  it('allows ordinary folders, in the home folder or elsewhere', () => {
    for (const p of ['/home/lynn/Notes', '/home/lynn/Documents/Cave', '/tmp/ws', '/media/usb/Notes', '/mnt/data/notes', '/home/lynn/.configured-notes']) expect(no(p), p).toBeNull();
  });

  it('a home folder under /var (Fedora Silverblue: /home is a link to /var/home) is still a home folder', () => {
    expect(workspaceRefusal('/var/home/lynn/Notes', { home: '/var/home/lynn' })).toBeNull();
    expect(workspaceRefusal('/var/home/lynn', { home: '/var/home/lynn' })).not.toBeNull();
    expect(workspaceRefusal('/var/lib/x', { home: '/var/home/lynn' })).not.toBeNull();
  });

  it('a link that leads to a refused folder is refused', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'wsg-'));
    fs.symlinkSync('/etc', path.join(d, 'innocent'));
    expect(workspaceRefusal(path.join(d, 'innocent'), { home })).not.toBeNull();
    fs.rmSync(d, { recursive: true, force: true });
  });

  it("the app's own folders may be opened (its configuration, its documentation)", () => {
    expect(no('/home/lynn/.config/Cave Notes/config', { allowed: ['/home/lynn/.config/Cave Notes/config'] })).toBeNull();
    expect(no('/home/lynn/.config/other', { allowed: ['/home/lynn/.config/Cave Notes/config'] })).not.toBeNull();
  });

  it('a path that is not absolute is refused', () => {
    expect(no('Notes')).not.toBeNull();
    expect(workspaceRefusal(42 as unknown as string)).not.toBeNull();
  });
});
