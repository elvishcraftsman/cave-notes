import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WorkspaceService } from '@cave-notes/service/service';

// A symbolic link in a workspace (brought by sync, made by another program) must not let a page lead to another file.
let dir: string;
let root: string;
let svc: WorkspaceService;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cave-links-'));
  root = path.join(dir, 'ws');
  await fs.mkdir(path.join(root, '.cave-notes'), { recursive: true });
  await fs.mkdir(path.join(dir, 'outside'));
  await fs.writeFile(path.join(dir, 'outside', 'secret.md'), 'SECRET\n');
  await fs.writeFile(path.join(root, '.cave-notes', 'automations.yaml'), 'rules: []\n');
  await fs.writeFile(path.join(root, 'Real.md'), '# Real\n');
  await fs.symlink(path.join(dir, 'outside', 'secret.md'), path.join(root, 'Secret.md'));
  await fs.symlink(path.join(dir, 'outside'), path.join(root, 'Out'));
  await fs.symlink(path.join(root, '.cave-notes'), path.join(root, 'Settings'));
  svc = new WorkspaceService(() => undefined, { workers: 0, watchDebounceMs: 60, moveGraceMs: 200 });
  await svc.openWorkspace(root, { dataDir: path.join(dir, 'data') });
});
afterEach(async () => {
  await svc.closeWorkspace();
  await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

describe('pages that lead elsewhere through a link', () => {
  it('a page file that is a link to a file outside is neither read nor written', async () => {
    await expect(svc.readPage('Secret.md')).rejects.toMatchObject({ code: 'OUTSIDE' });
    await expect(svc.writePage('Secret.md', 'pwned', null)).rejects.toMatchObject({ code: 'OUTSIDE' });
    expect(await fs.readFile(path.join(dir, 'outside', 'secret.md'), 'utf8')).toBe('SECRET\n');
  });

  it('a page in a linked folder outside is neither read, written nor made', async () => {
    await expect(svc.readPage('Out/secret.md')).rejects.toMatchObject({ code: 'OUTSIDE' });
    await expect(svc.writePage('Out/new.md', 'x', null)).rejects.toMatchObject({ code: 'OUTSIDE' });
    await expect(svc.createPage('Out.md', 'Made')).rejects.toMatchObject({ code: 'OUTSIDE' });
    expect(await fs.readdir(path.join(dir, 'outside'))).toEqual(['secret.md']);
  });

  it('a linked folder into .cave-notes does not reach the rules', async () => {
    await expect(svc.writePage('Settings/evil.md', 'x', null)).rejects.toMatchObject({ code: 'OUTSIDE' });
    expect(await fs.readdir(path.join(root, '.cave-notes'))).not.toContain('evil.md');
  });

  it('ordinary pages still work', async () => {
    expect((await svc.readPage('Real.md')).text).toBe('# Real\n');
    expect((await svc.writePage('New.md', '# New\n', null)).ok).toBe(true);
  });

  it('duplicating, moving or importing through a link makes nothing outside (found by the window hardening run)', async () => {
    const before = (await fs.readdir(path.join(dir, 'outside'))).sort();
    await expect(svc.duplicatePage('Out/secret.md')).rejects.toMatchObject({ code: 'OUTSIDE' });
    await expect(svc.duplicatePage('Secret.md')).rejects.toMatchObject({ code: 'OUTSIDE' });
    await fs.writeFile(path.join(root, 'pic.png'), 'x');
    await expect(svc.moveFile('pic.png', 'Out.md')).rejects.toMatchObject({ code: 'OUTSIDE' });
    await expect(svc.importFile('Out.md', path.join(root, 'pic.png'))).rejects.toMatchObject({ code: 'OUTSIDE' });
    expect((await fs.readdir(path.join(dir, 'outside'))).sort()).toEqual(before);
  });
});
