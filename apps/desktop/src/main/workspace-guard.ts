import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Folders that are never opened as a workspace, whoever asks: the whole computer, the home folder itself, the system's own
 * folders, and the hidden folders where programs keep their settings, start-up files and keys. A workspace's pages and
 * attachments can be written by the window, by sync and by rules; opening one of these as a workspace would let any of them
 * write start-up files or keys (`~/.config/autostart`, `~/.ssh/authorized_keys`) outside every other rule of the app.
 *
 * The app's own folders (its configuration and its documentation, opened as workspaces on purpose) are allowed by the caller.
 */
const SYSTEM = ['/bin', '/boot', '/dev', '/etc', '/lib', '/lib32', '/lib64', '/libx32', '/proc', '/root', '/run', '/sbin', '/sys', '/usr', '/var', '/snap', '/opt', '/srv', '/tmp/.X11-unix'];
const HIDDEN_IN_HOME = ['.config', '.local', '.ssh', '.gnupg', '.pki', '.mozilla', '.var', '.cache', '.kube', '.aws', '.docker', '.password-store', '.bashrc.d', '.profile.d'];

export function workspaceRefusal(rootArg: string, o: { home?: string; allowed?: string[] } = {}): string | null {
  if (typeof rootArg !== 'string' || !path.isAbsolute(rootArg)) return 'Not a folder on this computer.';
  // on Fedora Silverblue and the like, /home is a link to /var/home: the home folder is known by both names
  const homes = new Set([path.resolve(o.home ?? os.homedir())]);
  try {
    homes.add(fs.realpathSync(o.home ?? os.homedir()));
  } catch {
    /* no home folder */
  }
  const forms = new Set([path.resolve(rootArg)]);
  try {
    forms.add(fs.realpathSync(rootArg));
  } catch {
    /* not there yet */
  }
  const within = (dir: string, p: string): boolean => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);
  for (const p of forms) {
    if ((o.allowed ?? []).some((a) => within(path.resolve(a), p))) continue;
    if (p === path.parse(p).root) return 'The whole computer cannot be a workspace.';
    for (const home of homes) {
      if (within(p, home)) return 'Your home folder cannot be a workspace: choose a folder in it.';
      if (HIDDEN_IN_HOME.some((d) => within(path.join(home, d), p))) return 'A folder where programs keep their settings or keys cannot be a workspace.';
    }
    // inside the home folder is fine, whatever the system folder the home folder itself is in
    if ([...homes].some((h) => within(h, p))) continue;
    if (SYSTEM.some((d) => within(d, p))) return 'A folder of the system cannot be a workspace.';
  }
  return null;
}
