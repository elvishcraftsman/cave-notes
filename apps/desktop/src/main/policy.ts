/**
 * The permissions that take the person's password to give: whether automations may run programs at all, and which
 * commands and scripts may run with full access (outside the sandbox).
 *
 * They are kept in a file only the system administrator can write (`/etc/cave-notes/policy.json`, owned by root), and
 * changed through `pkexec`, which asks for the password in the system's own dialog. Nothing running as the person
 * (a command, a plugin, a script) can change that file without the password, and the app trusts the file only when it
 * and every folder above it belong to root and nobody else can write them.
 *
 * Where there is no such gate (no pkexec: Windows, macOS, Flatpak, a Linux without polkit) the app falls back to its own
 * settings and its own questions, and says so in Preferences.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const POLICY_FILE = '/etc/cave-notes/policy.json';

export interface Policy {
  version: 1;
  /** automations may run programs (each command is still approved, and runs in the sandbox unless approved for full access) */
  shell: boolean;
  /** approval keys of commands, and script blocks, that may run with full access */
  full: string[];
}

export const EMPTY_POLICY: Policy = { version: 1, shell: false, full: [] };

export type PolicyRead = { ok: true; policy: Policy } | { ok: false; reason: 'missing' | 'untrusted' | 'invalid'; detail: string };

interface FsLike {
  lstatSync(p: string): { uid: number; mode: number; isFile(): boolean; isDirectory(): boolean; isSymbolicLink(): boolean };
  readFileSync(p: string, enc: 'utf8'): string;
}

/**
 * Read the policy, trusting it only if nobody but root can have written it: the file and each folder up to `/` belong to
 * `rootUid` and are not writable by group or others, and none of them is a symbolic link.
 */
export function readPolicy(file: string = POLICY_FILE, o: { fs?: FsLike; rootUid?: number } = {}): PolicyRead {
  const fsx: FsLike = o.fs ?? fs;
  const rootUid = o.rootUid ?? 0;
  let st;
  try {
    st = fsx.lstatSync(file);
  } catch {
    return { ok: false, reason: 'missing', detail: `${file} is not there` };
  }
  const bad = (p: string, s: { uid: number; mode: number; isSymbolicLink(): boolean }): string | null => {
    if (s.isSymbolicLink()) return `${p} is a link`;
    if (s.uid !== rootUid) return `${p} does not belong to the administrator`;
    if ((s.mode & 0o022) !== 0) return `${p} can be changed by others`;
    return null;
  };
  if (!st.isFile()) return { ok: false, reason: 'untrusted', detail: `${file} is not a file` };
  const why = bad(file, st);
  if (why) return { ok: false, reason: 'untrusted', detail: why };
  for (let d = path.dirname(file); ; d = path.dirname(d)) {
    let ds;
    try {
      ds = fsx.lstatSync(d);
    } catch {
      return { ok: false, reason: 'untrusted', detail: `${d} cannot be read` };
    }
    const w = bad(d, ds);
    if (w) return { ok: false, reason: 'untrusted', detail: w };
    if (path.dirname(d) === d) break;
  }
  try {
    const j = JSON.parse(fsx.readFileSync(file, 'utf8')) as Partial<Policy>;
    return { ok: true, policy: { version: 1, shell: j.shell === true, full: Array.isArray(j.full) ? j.full.filter((k): k is string => typeof k === 'string' && /^[a-f0-9]{64}$/.test(k)) : [] } };
  } catch (e) {
    return { ok: false, reason: 'invalid', detail: `${file} is not valid: ${(e as Error).message}` };
  }
}

/** The policy as it stands: an empty one when the file is missing; null when it is there but cannot be trusted. */
export function currentPolicy(file: string = POLICY_FILE, o: { fs?: FsLike; rootUid?: number } = {}): Policy | null {
  const r = readPolicy(file, o);
  if (r.ok) return r.policy;
  return r.reason === 'missing' ? { ...EMPTY_POLICY } : null;
}

/** `pkexec` on PATH (Linux with polkit), or null: then there is no password gate and the app's own settings decide. */
export function findPkexec(pathVar: string = process.env.PATH ?? '', platform: NodeJS.Platform = process.platform): string | null {
  if (platform !== 'linux' || process.env.FLATPAK_ID) return null;
  for (const d of pathVar.split(path.delimiter)) {
    if (!d) continue;
    const p = path.join(d, 'pkexec');
    try {
      fs.accessSync(p, fs.constants.X_OK);
      return p;
    } catch {
      /* not here */
    }
  }
  return null;
}

export type Runner = (cmd: string, args: string[], stdin: string) => Promise<{ code: number | null; stderr: string }>;

const shq = (t: string): string => `'${t.replace(/'/g, `'\\''`)}'`;

/**
 * Write the policy as the administrator: `pkexec` shows the system's password dialog, then a short shell script puts the
 * file in place (owned by root, readable by all, writable by root only) in one rename. Resolves true when it was written.
 * The new text goes in through standard input, never on the command line.
 */
export async function writePolicy(policy: Policy, o: { pkexec: string; file?: string; run?: Runner }): Promise<{ ok: boolean; reason?: string }> {
  const file = o.file ?? POLICY_FILE;
  const dir = path.dirname(file);
  const script = [
    'set -e',
    'umask 022',
    `mkdir -p ${shq(dir)}`,
    `chown root:root ${shq(dir)}`,
    `chmod 755 ${shq(dir)}`,
    `cat > ${shq(`${file}.new`)}`,
    `chown root:root ${shq(`${file}.new`)}`,
    `chmod 644 ${shq(`${file}.new`)}`,
    `mv -f ${shq(`${file}.new`)} ${shq(file)}`,
  ].join('\n');
  const body = `${JSON.stringify({ version: 1, shell: policy.shell, full: [...new Set(policy.full)].sort() }, null, 1)}\n`;
  const r = await (o.run ?? runWithInput)(o.pkexec, ['/bin/sh', '-c', script], body);
  if (r.code === 0) return { ok: true };
  // 126: the person closed the password dialog; 127: not authorized
  if (r.code === 126 || r.code === 127) return { ok: false, reason: 'not allowed (the password was not given)' };
  return { ok: false, reason: r.stderr.trim().split('\n').pop() || `pkexec ended with code ${r.code}` };
}

function runWithInput(cmd: string, args: string[], stdin: string): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve) => {
    let err = '';
    let child;
    try {
      child = spawn(cmd, args, { stdio: ['pipe', 'ignore', 'pipe'] });
    } catch (e) {
      resolve({ code: 127, stderr: (e as Error).message });
      return;
    }
    child.stderr?.on('data', (d: Buffer) => (err += d.toString('utf8')));
    child.on('error', (e) => resolve({ code: 127, stderr: e.message }));
    child.on('close', (code) => resolve({ code, stderr: err }));
    child.stdin?.end(stdin);
  });
}
