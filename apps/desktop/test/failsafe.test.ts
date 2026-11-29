import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { clearPending, readPending, readPreviousIndex, readSkipVersion, restorePrevious, runSelfTest, SELF_TEST_OK, stateDirOf, writePending, writePreviousIndex, writeSkipVersion } from '../src/main/failsafe';
import { UpdateError } from '../src/main/updater';

const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'cn-fs-'));
const appImage = (tag: string): Buffer => {
  const b = Buffer.alloc(2_000_000, 0);
  b.set([0x7f, 0x45, 0x4c, 0x46], 0);
  b[8] = 0x41;
  b[9] = 0x49;
  b[10] = 0x02;
  b.write(tag, 100);
  return b;
};

describe('the notes shared with AppRun', () => {
  it('lives under XDG_STATE_HOME when it is set', () => {
    expect(stateDirOf({ XDG_STATE_HOME: '/x/state' })).toBe('/x/state/cave-notes');
    expect(stateDirOf({})).toBe(path.join(os.homedir(), '.local', 'state', 'cave-notes'));
  });
  it('writes the list of kept versions, newest first, and leaves out files that are gone', () => {
    const state = tmp();
    const kept = tmp();
    fs.writeFileSync(path.join(kept, 'Cave_Notes-previous-0.9.0.AppImage'), appImage('a'));
    fs.writeFileSync(path.join(kept, 'Cave_Notes-previous-0.10.0.AppImage'), appImage('b'));
    expect(writePreviousIndex(state, kept).map((p) => p.version)).toEqual(['0.10.0', '0.9.0']);
    expect(readPreviousIndex(state).map((p) => p.version)).toEqual(['0.10.0', '0.9.0']);
    fs.rmSync(path.join(kept, 'Cave_Notes-previous-0.10.0.AppImage'));
    expect(readPreviousIndex(state).map((p) => p.version)).toEqual(['0.9.0']);
    fs.rmSync(path.join(kept, 'Cave_Notes-previous-0.9.0.AppImage'));
    writePreviousIndex(state, kept);
    expect(readPreviousIndex(state)).toEqual([]);
    expect(fs.existsSync(path.join(state, 'previous'))).toBe(false);
  });
  it('keeps the update that has not yet shown it starts, and the version given up on', () => {
    const state = tmp();
    expect(readPending(state)).toBeNull();
    writePending(state, { from: '1.0.0', to: '1.1.0', appImage: '/a/b.AppImage' });
    expect(readPending(state)).toEqual({ from: '1.0.0', to: '1.1.0', appImage: '/a/b.AppImage' });
    clearPending(state);
    expect(readPending(state)).toBeNull();
    expect(readSkipVersion(state)).toBeNull();
    writeSkipVersion(state, '1.1.0');
    expect(readSkipVersion(state)).toBe('1.1.0');
  });
});

describe('going back', () => {
  it('puts the earlier version under the main name and sets the failing one aside', () => {
    const dir = tmp();
    const target = path.join(dir, 'Cave_Notes-1.0.0-x86_64.AppImage');
    const prev = path.join(dir, 'Cave_Notes-previous-1.0.0.AppImage');
    fs.writeFileSync(target, appImage('NEW'), { mode: 0o755 });
    fs.writeFileSync(prev, appImage('OLD'), { mode: 0o755 });
    const aside = restorePrevious(target, prev, '1.1.0');
    expect(path.basename(aside)).toBe('Cave_Notes-failed-1.1.0.AppImage');
    expect(fs.readFileSync(target).subarray(100, 103).toString()).toBe('OLD');
    expect(fs.readFileSync(aside).subarray(100, 103).toString()).toBe('NEW');
    expect(fs.existsSync(prev)).toBe(true);
    expect(fs.statSync(target).mode & 0o111).not.toBe(0);
    expect(fs.readdirSync(dir).filter((n) => n.endsWith('.part'))).toEqual([]);
  });
});

describe('the start-up test of a downloaded file', () => {
  const script = (body: string): string => {
    const f = path.join(tmp(), 'fake.AppImage');
    fs.writeFileSync(f, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    return f;
  };
  it('passes a program that prints the marker and exits cleanly', async () => {
    await expect(runSelfTest(script(`[ "$1" = "--self-test" ] && echo ${SELF_TEST_OK}`))).resolves.toBeUndefined();
  });
  it('fails a program that does not know the test (it just exits)', async () => {
    await expect(runSelfTest(script('exit 0'))).rejects.toThrow(/older than this feature/);
  });
  it('fails a program that reports a problem, and says what', async () => {
    await expect(runSelfTest(script('echo "CAVE_NOTES_SELF_TEST_FAILED its window stayed empty"; exit 1'))).rejects.toThrow(/its window stayed empty/);
  });
  it('fails a program that crashes, and one that never ends', async () => {
    await expect(runSelfTest(script('echo boom >&2; exit 3'))).rejects.toThrow(/code 3: boom/);
    await expect(runSelfTest(script('sleep 30'), { timeoutMs: 300 })).rejects.toBeInstanceOf(UpdateError);
  });
  it('does not hand the old AppImage environment to the new file', async () => {
    await expect(runSelfTest(script(`[ -z "$APPIMAGE" ] && [ -z "$APPDIR" ] && echo ${SELF_TEST_OK}`), { env: { ...process.env, APPIMAGE: '/old', APPDIR: '/old/mnt' } })).resolves.toBeUndefined();
  });
});
