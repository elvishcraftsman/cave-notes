/**
 * The failsafe: what lets a bad update be gone back from.
 *
 * Three programs take part, and they share a few small files in one place that none of them owns,
 * `$XDG_STATE_HOME/cave-notes/` (default `~/.local/state/cave-notes/`):
 *
 *   previous        one line per kept earlier version, newest first: `<path of the AppImage>\t<version>`
 *   pending         the update that was put in place and has not yet shown that it starts (JSON: from, to, appImage)
 *   skip-version    a version that failed on this computer and was gone back from; the updater does not offer it again
 *
 * The app writes `previous` and `pending` when an update is installed, and removes `pending` once its window is up.
 * `AppRun` (packaging/AppRun, which runs before the app and can therefore tell when the app never got going) reads them
 * when the app dies at start, and offers the previous version. The dialog the app shows when its window breaks uses the
 * same functions. Nothing here needs Electron.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listPrevious, UpdateError } from './updater';

export const stateDirOf = (env: NodeJS.ProcessEnv = process.env): string =>
  path.join(env.XDG_STATE_HOME && path.isAbsolute(env.XDG_STATE_HOME) ? env.XDG_STATE_HOME : path.join(os.homedir(), '.local', 'state'), 'cave-notes');

const file = (dir: string, name: string): string => path.join(dir, name);

function writeAtomic(target: string, text: string): void {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, target);
}

export interface PreviousVersion {
  file: string;
  version: string;
}

/** Write the list of kept earlier versions (what is in `dir` now), for AppRun to read. An empty list removes the file. */
export function writePreviousIndex(stateDir: string, keptIn: string): PreviousVersion[] {
  const list = listPrevious(keptIn);
  const target = file(stateDir, 'previous');
  if (list.length === 0) fs.rmSync(target, { force: true });
  else writeAtomic(target, `${list.map((p) => `${p.file}\t${p.version}`).join('\n')}\n`);
  return list;
}

/** The kept earlier versions that are still there, newest first. */
export function readPreviousIndex(stateDir: string): PreviousVersion[] {
  let text: string;
  try {
    text = fs.readFileSync(file(stateDir, 'previous'), 'utf8');
  } catch {
    return [];
  }
  const out: PreviousVersion[] = [];
  for (const line of text.split('\n')) {
    const [f, v] = line.split('\t');
    if (f && v && path.isAbsolute(f) && fs.existsSync(f)) out.push({ file: f, version: v });
  }
  return out;
}

export interface Pending {
  from: string;
  to: string;
  appImage: string;
}

export function writePending(stateDir: string, p: Pending): void {
  writeAtomic(file(stateDir, 'pending'), `${JSON.stringify(p)}\n`);
}

export function readPending(stateDir: string): Pending | null {
  try {
    const v = JSON.parse(fs.readFileSync(file(stateDir, 'pending'), 'utf8')) as Partial<Pending>;
    return typeof v.from === 'string' && typeof v.to === 'string' && typeof v.appImage === 'string' ? { from: v.from, to: v.to, appImage: v.appImage } : null;
  } catch {
    return null;
  }
}

export function clearPending(stateDir: string): void {
  fs.rmSync(file(stateDir, 'pending'), { force: true });
}

export function readSkipVersion(stateDir: string): string | null {
  try {
    return fs.readFileSync(file(stateDir, 'skip-version'), 'utf8').trim() || null;
  } catch {
    return null;
  }
}

export function writeSkipVersion(stateDir: string, version: string): void {
  writeAtomic(file(stateDir, 'skip-version'), `${version}\n`);
}

/**
 * Put an earlier version in the main AppImage's place: the main file is renamed to `Cave_Notes-failed-<version>.AppImage` (kept,
 * not deleted: it may be wanted for a bug report) and a copy of the earlier one takes its name, so launchers keep working.
 * The earlier version stays where it is as well. Returns the path of the file that was set aside.
 */
export function restorePrevious(target: string, previous: string, failedVersion: string): string {
  const dir = path.dirname(target);
  const aside = path.join(dir, `Cave_Notes-failed-${failedVersion.replace(/[^0-9A-Za-z.+-]/g, '_')}.AppImage`);
  const tmp = path.join(dir, `.${path.basename(target)}.restore-${process.pid}.part`);
  try {
    fs.copyFileSync(previous, tmp);
    fs.chmodSync(tmp, 0o755);
    fs.rmSync(aside, { force: true });
    fs.renameSync(target, aside);
    try {
      fs.renameSync(tmp, target);
    } catch (e) {
      fs.renameSync(aside, target); // put things back as they were
      throw e;
    }
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  return aside;
}

/** What a self-test prints when everything worked (the exit code alone is not enough: a program that does not know the flag may start and quit). */
export const SELF_TEST_OK = 'CAVE_NOTES_SELF_TEST_OK';

/**
 * Start a downloaded AppImage with `--self-test` and see that it runs: it loads its native modules, opens a window and
 * starts a workspace worker in a throw-away folder, prints SELF_TEST_OK and exits. A file that does not do that within
 * `timeoutMs` (or that exits with an error) is not installed. Run from a program that is itself an AppImage, so what the
 * old runtime put in the environment (it describes the old mount) is removed first.
 */
export function runSelfTest(candidate: string, opts: { timeoutMs?: number; env?: NodeJS.ProcessEnv } = {}): Promise<void> {
  const env = { ...(opts.env ?? process.env) };
  for (const k of ['APPDIR', 'APPIMAGE', 'ARGV0', 'OWD', 'APPIMAGE_SILENT_INSTALL', 'CAVE_STARTUP_MARK']) delete env[k];
  const timeoutMs = opts.timeoutMs ?? 90_000;
  return new Promise((resolve, reject) => {
    let out = '';
    let err = '';
    const child = spawn(candidate, ['--self-test'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new UpdateError('The new version did not finish its start-up test in time, so it was not installed. The version you have is unchanged.'));
    }, timeoutMs);
    child.stdout.on('data', (d: Buffer) => (out = (out + d.toString()).slice(-4000)));
    child.stderr.on('data', (d: Buffer) => (err = (err + d.toString()).slice(-4000)));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new UpdateError(`The new version could not be started for its test (${e.message}), so it was not installed.`));
    });
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      if (code === 0 && out.includes(SELF_TEST_OK)) return resolve();
      const why = out.includes('CAVE_NOTES_SELF_TEST_FAILED') ? out.split('CAVE_NOTES_SELF_TEST_FAILED')[1]!.trim().split('\n')[0]! : code === 0 ? 'it does not know the test, so it is probably older than this feature' : `it ended with ${signal ?? `code ${code}`}${err.trim() ? `: ${err.trim().split('\n').slice(-1)[0]}` : ''}`;
      reject(new UpdateError(`The new version failed its start-up test (${why}), so it was not installed. The version you have is unchanged.`));
    });
  });
}
