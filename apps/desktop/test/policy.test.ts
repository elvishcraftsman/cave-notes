import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { currentPolicy, readPolicy, writePolicy, type Runner } from '../src/main/policy';

// The checks are about ownership; here the "administrator" is the user running the test (rootUid), and the folders above
// the test folder are checked as they really are, so the policy lives in a folder made like /etc/cave-notes would be.
let dir: string;
let file: string;
const me = process.getuid!();
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cave-policy-'));
  fs.chmodSync(dir, 0o755);
  file = path.join(dir, 'cave-notes', 'policy.json');
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

/** lstat that reports the folders above the test folder (such as /tmp, which is world-writable) as root's and safe. */
const fakeFs = {
  lstatSync(p: string) {
    const st = fs.lstatSync(p);
    if (!p.startsWith(dir)) return { uid: me, mode: 0o755, isFile: () => st.isFile(), isDirectory: () => st.isDirectory(), isSymbolicLink: () => false };
    return st;
  },
  readFileSync: (p: string, enc: 'utf8') => fs.readFileSync(p, enc),
};
const read = () => readPolicy(file, { fs: fakeFs, rootUid: me });
const put = (text: string, mode = 0o644) => {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o755 });
  fs.chmodSync(path.dirname(file), 0o755);
  fs.writeFileSync(file, text);
  fs.chmodSync(file, mode);
};

describe('the policy file (the permissions that take the password)', () => {
  it('missing: nothing is allowed', () => {
    expect(read()).toMatchObject({ ok: false, reason: 'missing' });
    expect(currentPolicy(file, { fs: fakeFs, rootUid: me })).toEqual({ version: 1, shell: false, full: [] });
  });

  it('read when only the administrator can have written it', () => {
    put(JSON.stringify({ shell: true, full: ['a'.repeat(64), 'not a key'] }));
    expect(read()).toEqual({ ok: true, policy: { version: 1, shell: true, full: ['a'.repeat(64)] } });
  });

  it('not trusted when others could have changed it, or its folder', () => {
    put('{"shell":true}', 0o666);
    expect(read()).toMatchObject({ ok: false, reason: 'untrusted' });
    put('{"shell":true}');
    fs.chmodSync(path.dirname(file), 0o777);
    expect(read()).toMatchObject({ ok: false, reason: 'untrusted' });
    expect(currentPolicy(file, { fs: fakeFs, rootUid: me })).toBeNull();
  });

  it('not trusted when it belongs to the person rather than the administrator', () => {
    put('{"shell":true}');
    expect(readPolicy(file, { fs: fakeFs, rootUid: me === 0 ? 4242 : 0 })).toMatchObject({ ok: false, reason: 'untrusted', detail: expect.stringContaining('administrator') });
  });

  it('not trusted when it is a link (to a file the person can change)', () => {
    const mine = path.join(dir, 'mine.json');
    fs.writeFileSync(mine, '{"shell":true}');
    fs.mkdirSync(path.dirname(file), { mode: 0o755 });
    fs.symlinkSync(mine, file);
    expect(read()).toMatchObject({ ok: false, reason: 'untrusted' });
  });

  it('is written through pkexec, with the new text on standard input, never on the command line', async () => {
    const calls: Array<{ cmd: string; args: string[]; stdin: string }> = [];
    // stands in for pkexec: runs the script as the test user (who is the "administrator" here), without chown
    const run: Runner = async (cmd, args, stdin) => {
      calls.push({ cmd, args, stdin });
      const script = args[2]!.replace(/^chown .*$/gm, ':');
      execFileSync('/bin/sh', ['-c', script], { input: stdin });
      return { code: 0, stderr: '' };
    };
    const r = await writePolicy({ version: 1, shell: true, full: ['b'.repeat(64)] }, { pkexec: '/usr/bin/pkexec', file, run });
    expect(r).toEqual({ ok: true });
    expect(calls[0]!.cmd).toBe('/usr/bin/pkexec');
    expect(calls[0]!.args.slice(0, 2)).toEqual(['/bin/sh', '-c']);
    expect(calls[0]!.args.join(' ')).not.toContain('b'.repeat(64));
    expect(read()).toEqual({ ok: true, policy: { version: 1, shell: true, full: ['b'.repeat(64)] } });
    expect(fs.statSync(file).mode & 0o777).toBe(0o644);
  });

  it('a closed password dialog is a refusal, and nothing changes', async () => {
    const r = await writePolicy({ version: 1, shell: true, full: [] }, { pkexec: 'pkexec', file, run: async () => ({ code: 126, stderr: '' }) });
    expect(r.ok).toBe(false);
    expect(read()).toMatchObject({ ok: false, reason: 'missing' });
  });
});
