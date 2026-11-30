import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { canRestoreTrash, restoreFromTrash } from '../src/main/trash';

const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'cn-trash-'));

/** Do what a file manager does when it trashes `file`. */
function trashIt(trash: string, file: string, when = '2026-11-29T10:00:00'): string {
  fs.mkdirSync(path.join(trash, 'files'), { recursive: true });
  fs.mkdirSync(path.join(trash, 'info'), { recursive: true });
  let name = path.basename(file);
  for (let i = 2; fs.existsSync(path.join(trash, 'files', name)); i++) name = `${path.basename(file)}.${i}`;
  fs.renameSync(file, path.join(trash, 'files', name));
  fs.writeFileSync(path.join(trash, 'info', `${name}.trashinfo`), `[Trash Info]\nPath=${encodeURI(file)}\nDeletionDate=${when}\n`);
  return name;
}

describe('restoring from the trash', () => {
  it('is offered where the trash can be restored from by a program', () => {
    expect(canRestoreTrash('linux')).toBe(true);
    expect(canRestoreTrash('darwin')).toBe(false);
    expect(canRestoreTrash('win32')).toBe(false);
  });
  it('puts a page and its folder back where they were, and tidies the note', () => {
    const ws = tmp();
    const trash = tmp();
    fs.mkdirSync(path.join(ws, 'Plan'));
    fs.writeFileSync(path.join(ws, 'Plan.md'), '# Plan');
    fs.writeFileSync(path.join(ws, 'Plan', 'Step.md'), '# Step');
    const a = trashIt(trash, path.join(ws, 'Plan.md'));
    const b = trashIt(trash, path.join(ws, 'Plan'));
    const back = restoreFromTrash([path.join(ws, 'Plan.md'), path.join(ws, 'Plan')], trash);
    expect(back).toHaveLength(2);
    expect(fs.readFileSync(path.join(ws, 'Plan.md'), 'utf8')).toBe('# Plan');
    expect(fs.readFileSync(path.join(ws, 'Plan', 'Step.md'), 'utf8')).toBe('# Step');
    expect(fs.existsSync(path.join(trash, 'info', `${a}.trashinfo`))).toBe(false);
    expect(fs.existsSync(path.join(trash, 'files', b))).toBe(false);
  });
  it('takes the newest of several entries from the same path, and handles spaces and non-ASCII names', () => {
    const ws = tmp();
    const trash = tmp();
    const file = path.join(ws, 'Café notes.md');
    fs.writeFileSync(file, 'old');
    trashIt(trash, file, '2026-11-01T09:00:00');
    fs.writeFileSync(file, 'new');
    trashIt(trash, file, '2026-11-29T09:00:00');
    expect(restoreFromTrash([file], trash)).toEqual([file]);
    expect(fs.readFileSync(file, 'utf8')).toBe('new');
  });
  it('never overwrites something that is there again, and ignores what it does not hold', () => {
    const ws = tmp();
    const trash = tmp();
    const file = path.join(ws, 'A.md');
    fs.writeFileSync(file, 'first');
    trashIt(trash, file);
    fs.writeFileSync(file, 'made again');
    expect(restoreFromTrash([file, path.join(ws, 'Never.md')], trash)).toEqual([]);
    expect(fs.readFileSync(file, 'utf8')).toBe('made again');
    expect(restoreFromTrash([file], path.join(ws, 'no-such-trash'))).toEqual([]);
  });
});
