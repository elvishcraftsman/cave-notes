import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { configureNotes } from '@cave-notes/core-tree';
import { openIndex } from '../src/index.js';

test('a view file has the properties of its front matter, not its view settings, and gives them to its sub-pages', async (t) => {
  configureNotes({ exts: ['.md', '.view'], defaultExt: '.md' });
  t.after(() => configureNotes({ exts: ['.md'], defaultExt: '.md' }));
  const root = await mkdtemp(path.join(tmpdir(), 'vf-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'Reading'));
  await writeFile(path.join(root, 'Reading.view'), '---\nkind: shelf\nchildren:\n  status: unread\nviews:\n  - type: table\n    query: under:$this\n---\n');
  await writeFile(path.join(root, 'Reading', 'Book.md'), '# Book\n');
  await writeFile(path.join(root, 'Single.view'), '---\nowner: me\ntype: table\nquery: under:$this\n---\n');
  const idx = await openIndex(root, { dbPath: ':memory:' });
  t.after(() => idx.close());
  await idx.reconcile();
  const own = idx.getPage('Reading.view').attributes;
  assert.equal(own.kind[0].text, 'shelf');
  assert.equal(own.views, undefined);
  assert.equal(idx.getPage('Reading/Book.md').attributes.status[0].text, 'unread');
  const single = idx.getPage('Single.view').attributes;
  assert.equal(single.owner[0].text, 'me');
  assert.equal(single.query, undefined);
  assert.equal(single.type, undefined);
});
