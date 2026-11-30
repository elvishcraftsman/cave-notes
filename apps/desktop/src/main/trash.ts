/**
 * Put things back that were moved to the trash (the Undo of deleting a page), on systems that keep the trash as the freedesktop.org
 * specification says: `Trash/files/<name>` with a note `Trash/info/<name>.trashinfo` that holds the original `Path=`. Elsewhere
 * (macOS, Windows) the system's trash offers no way to restore from a program, so `canRestoreTrash` is false and the app asks first
 * instead, as it always did.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const canRestoreTrash = (platform: string = process.platform): boolean => platform === 'linux';

/** The trash of the home folder's file system. */
export const homeTrash = (env: NodeJS.ProcessEnv = process.env): string => path.join(env.XDG_DATA_HOME && path.isAbsolute(env.XDG_DATA_HOME) ? env.XDG_DATA_HOME : path.join(os.homedir(), '.local', 'share'), 'Trash');

interface Note {
  name: string;
  original: string;
  deleted: number;
}

function readNotes(trash: string): Note[] {
  let names: string[];
  try {
    names = fs.readdirSync(path.join(trash, 'info'));
  } catch {
    return [];
  }
  const notes: Note[] = [];
  for (const n of names) {
    if (!n.endsWith('.trashinfo')) continue;
    let text: string;
    try {
      text = fs.readFileSync(path.join(trash, 'info', n), 'utf8');
    } catch {
      continue;
    }
    const p = /^Path=(.*)$/m.exec(text)?.[1];
    if (!p) continue;
    let original: string;
    try {
      original = decodeURIComponent(p.trim());
    } catch {
      continue;
    }
    if (!path.isAbsolute(original)) continue; // a note of a trash on another disk gives its path from that disk's top: not handled
    const d = /^DeletionDate=(.*)$/m.exec(text)?.[1];
    notes.push({ name: n.slice(0, -'.trashinfo'.length), original: path.resolve(original), deleted: d ? Date.parse(d) || 0 : 0 });
  }
  return notes;
}

function moveBack(from: string, to: string): void {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try {
    fs.renameSync(from, to);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e;
    fs.cpSync(from, to, { recursive: true, errorOnExist: true, force: false });
    fs.rmSync(from, { recursive: true, force: true });
  }
}

/**
 * Restore each path from the trash (the newest entry that was moved from exactly that path). Gives the paths that were put back; one
 * that is not in the trash, or whose place is taken again, is left out and nothing of it is overwritten. A page and its sub-pages
 * are one entry (a page's folder is one item), so restoring both the page and the folder works whichever order they come in.
 */
export function restoreFromTrash(paths: string[], trash: string = homeTrash()): string[] {
  const notes = readNotes(trash);
  const back: string[] = [];
  for (const abs of paths.map((p) => path.resolve(p))) {
    const mine = notes.filter((n) => n.original === abs).sort((a, b) => b.deleted - a.deleted);
    for (const n of mine) {
      const held = path.join(trash, 'files', n.name);
      if (!fs.existsSync(held) || fs.existsSync(abs)) continue;
      try {
        moveBack(held, abs);
        fs.rmSync(path.join(trash, 'info', `${n.name}.trashinfo`), { force: true });
        back.push(abs);
        break;
      } catch {
        /* try the next older entry, or give up on this one */
      }
    }
  }
  return back;
}
