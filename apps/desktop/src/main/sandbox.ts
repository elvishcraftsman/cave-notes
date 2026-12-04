/**
 * Running a program in a sandbox (bubblewrap, `bwrap`), so that a command a rule runs, or a script block, can change the
 * workspace's pages and nothing else of the person's:
 *
 *  - the whole system and the home folder are there, but read-only: a command cannot change the app, its launcher, the
 *    person's start-up files (.bashrc, autostart) or anything outside the workspace;
 *  - the workspace is writable, except its `.cave-notes` folder (rules, plugins), which is read-only;
 *  - the app's own data (permissions, approvals, settings), keyrings, SSH and GPG keys, browser profiles and cloud
 *    credentials are hidden (an empty folder in their place);
 *  - no session bus (so no keyring, no `flatpak-spawn --host`, no `systemd-run --user`), no display (no typing into other
 *    windows), no SSH agent, its own /tmp, its own process list, and a new terminal session;
 *  - the network is there (many tools need it: git, pandoc fetching a picture).
 *
 * A command that needs more says `access: full`, and that needs the person's password (see policy.ts).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface Program {
  cmd: string;
  args: string[];
}

/** `bwrap` on PATH, or null. */
export function findBwrap(pathVar: string = process.env.PATH ?? ''): string | null {
  for (const d of pathVar.split(path.delimiter)) {
    if (!d) continue;
    const p = path.join(d, 'bwrap');
    try {
      fs.accessSync(p, fs.constants.X_OK);
      return p;
    } catch {
      /* not here */
    }
  }
  return null;
}

let probed: { bwrap: string | null } | null = null;

/** The sandbox program, if it is there and works on this computer (some kernels forbid what it needs). Asked once. */
export function sandboxProgram(probe: (bwrap: string) => boolean = defaultProbe): string | null {
  if (probed) return probed.bwrap;
  const bwrap = process.platform === 'linux' ? findBwrap() : null;
  probed = { bwrap: bwrap && probe(bwrap) ? bwrap : null };
  return probed.bwrap;
}

/** For tests: forget what was found. */
export function resetSandboxProbe(): void {
  probed = null;
}

function defaultProbe(bwrap: string): boolean {
  try {
    const r = spawnSync(bwrap, ['--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--unshare-pid', '--die-with-parent', 'true'], { timeout: 5000, stdio: 'ignore' });
    return r.status === 0;
  } catch {
    return false;
  }
}

/** Folders and files of the home folder that a sandboxed program never sees: keys, keyrings, credentials, browser profiles. */
const SECRET_HOME = [
  '.ssh', '.gnupg', '.local/share/keyrings', '.password-store', '.pki', '.netrc', '.git-credentials',
  '.aws', '.azure', '.config/gcloud', '.kube', '.docker', '.config/gh', '.config/hub', '.npmrc', '.pypirc',
  '.mozilla', '.librewolf', '.config/google-chrome', '.config/chromium', '.config/BraveSoftware', '.config/microsoft-edge', '.var/app',
  '.thunderbird', '.config/evolution', '.local/share/evolution', '.config/rclone', '.config/Signal', '.config/discord',
];

export interface SandboxOptions {
  bwrap: string;
  /** the workspace (writable, except its `.cave-notes`) */
  root: string;
  /** where the program starts (inside the workspace) */
  cwd: string;
  home?: string;
  /** more folders or files to hide: the app's data and config folders */
  hide?: string[];
  /** no network at all */
  offline?: boolean;
  /** folders the program may read although they are outside the workspace (a script's own temporary folder) */
  readOnly?: string[];
}

const real = (p: string): string | null => {
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
};

/** The `bwrap` command that runs `program` in the sandbox. */
export function sandboxed(program: Program, o: SandboxOptions): Program {
  const root = real(o.root) ?? path.resolve(o.root);
  const home = o.home ?? process.env.HOME ?? '';
  const args: string[] = ['--die-with-parent', '--new-session', '--unshare-pid', '--unshare-ipc', '--unshare-uts', '--unshare-cgroup-try'];
  if (o.offline) args.push('--unshare-net');
  args.push('--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc');
  // its own /tmp (no X11 socket, nothing of other programs) and no runtime folder (session bus, Wayland, keyring, agents)
  args.push('--tmpfs', '/tmp');
  const runtime = process.env.XDG_RUNTIME_DIR || (typeof process.getuid === 'function' ? `/run/user/${process.getuid()}` : '');
  if (runtime && real(runtime)) args.push('--tmpfs', real(runtime)!);
  // a writable, empty cache, so tools that keep one still work
  if (home && real(path.join(home, '.cache'))) args.push('--tmpfs', real(path.join(home, '.cache'))!);
  const hide = [...(home ? SECRET_HOME.map((h) => path.join(home, h)) : []), ...(o.hide ?? [])];
  const hidden = new Set<string>();
  for (const h of hide) {
    const r = real(h);
    if (!r || hidden.has(r) || r === '/' || isInside(root, r)) continue; // the workspace itself is never hidden
    hidden.add(r);
    let st: fs.Stats;
    try {
      st = fs.statSync(r);
    } catch {
      continue;
    }
    if (st.isDirectory()) args.push('--tmpfs', r);
    else args.push('--ro-bind', '/dev/null', r);
  }
  for (const r of o.readOnly ?? []) {
    const p = real(r);
    if (p) args.push('--ro-bind', p, p);
  }
  // the workspace, writable; its settings folder read-only
  args.push('--bind', root, root);
  const settingsDir = real(path.join(root, '.cave-notes'));
  if (settingsDir && isInside(root, settingsDir)) args.push('--ro-bind', settingsDir, settingsDir);
  const cwd = real(o.cwd) ?? root;
  args.push('--chdir', isInside(root, cwd) ? cwd : root);
  args.push('--', program.cmd, ...program.args);
  return { cmd: o.bwrap, args };
}

/** The environment inside: without what would reach outside the sandbox (session bus, display, SSH agent). */
export function sandboxEnv(env: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (['DBUS_SESSION_BUS_ADDRESS', 'DISPLAY', 'WAYLAND_DISPLAY', 'SSH_AUTH_SOCK', 'XAUTHORITY', 'GNOME_KEYRING_CONTROL', 'GPG_AGENT_INFO'].includes(k)) continue;
    out[k] = v;
  }
  out.CAVE_SANDBOX = '1';
  return out;
}

const isInside = (dir: string, p: string): boolean => {
  const rel = path.relative(dir, p);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};
