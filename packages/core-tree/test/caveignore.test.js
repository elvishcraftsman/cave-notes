import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openTree, parseIgnore, decideIgnore, configureNotes } from '../src/index.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'caveignore-'));
const put = (root, rel, text = '# x\n') => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};

test('patterns: names, folders, anchoring, wildcards and negation', () => {
  const rules = parseIgnore('# comment\n\nbuild/\n*.psd\n!keep.psd\n/top\n*/docs/.cave-notes\n');
  const rf = (d) => (d === '' ? rules : null);
  const ig = (p, dir = false) => decideIgnore(rf, p, dir).ignored;
  assert.equal(ig('x/build', true), true);
  assert.equal(ig('x/build', false), false, 'a trailing slash means folders only');
  assert.equal(ig('x/y/a.psd'), true);
  assert.equal(ig('x/keep.psd'), false);
  assert.equal(ig('top', true), true);
  assert.equal(ig('x/top', true), false, 'a leading slash counts from the ignore file\'s folder');
  assert.equal(ig('a/docs/.cave-notes', true), true);
  assert.equal(ig('a/b/docs/.cave-notes', true), false, '* is one level');
  assert.equal(ig('build/deep/page.md'), true, 'everything inside an ignored folder is ignored');
});

test('a .caveignore keeps pages, folders and nested workspaces out of the tree', async () => {
  const root = tmp();
  put(root, '.caveignore', 'secret.md\nattachments/\n*/docs/.cave-notes\n');
  put(root, 'Home.md');
  put(root, 'secret.md');
  put(root, 'attachments/Note.md');
  put(root, 'Proj/docs/Readme.md');
  fs.mkdirSync(path.join(root, 'Proj/docs/.cave-notes'), { recursive: true });
  put(root, 'Other/Page.md');
  fs.mkdirSync(path.join(root, 'Other/.cave-notes'), { recursive: true });
  const tree = openTree(root);
  const names = (await tree.listChildren(null, { workspaces: true })).map((c) => `${c.name}${c.workspace ? '*' : ''}`);
  assert.deepEqual(names, ['Home', 'Other*', 'Proj'], 'secret and attachments are gone; Other is still a workspace');
  const docs = await tree.listChildren('Proj.md', { workspaces: true });
  assert.deepEqual(docs.map((c) => `${c.name}${c.workspace ? '*' : ''}`), ['docs'], 'docs is an ordinary folder, not a workspace');
  const inner = await tree.listChildren('Proj/docs.md');
  assert.deepEqual(inner.map((c) => c.name), ['Readme'], 'its pages belong to the outer workspace');
});

test('a .caveignore in a sub-folder counts from that folder', async () => {
  const root = tmp();
  put(root, 'A/.caveignore', 'hidden.md\n');
  put(root, 'A/hidden.md');
  put(root, 'A/shown.md');
  put(root, 'B/hidden.md');
  const tree = openTree(root);
  assert.deepEqual((await tree.listChildren('A.md')).map((c) => c.name), ['shown']);
  assert.deepEqual((await tree.listChildren('B.md')).map((c) => c.name), ['hidden']);
});

test('! brings back what an earlier line ignored; file: and folder: pick out kinds; {a,b} gives alternatives', () => {
  const rules = parseIgnore('attachments/**\n!attachments/**/\n!attachments/**/*.{md,txt}\nfile:*.tmp\nfolder:cache\n!keep.tmp\n');
  const rf = (d) => (d === '' ? rules : null);
  const ig = (p, dir = false) => decideIgnore(rf, p, dir).ignored;
  // everything in attachments is ignored but its folders and its .md and .txt files
  assert.equal(ig('attachments/a.png'), true);
  assert.equal(ig('attachments/n.md'), false);
  assert.equal(ig('attachments/sub', true), false);
  assert.equal(ig('attachments/sub/n.txt'), false);
  assert.equal(ig('attachments/sub/x.pdf'), true);
  // kinds
  assert.equal(ig('x.tmp'), true, 'file: matches files');
  assert.equal(ig('x.tmp', true), false, 'and not folders');
  assert.equal(ig('a/cache', true), true, 'folder: matches folders');
  assert.equal(ig('a/cache'), false, 'and not files');
  assert.equal(ig('keep.tmp'), false, 'a later ! line wins');
});

test('only the notes of a folder are kept: the folders stay open, other files are gone', async () => {
  const root = tmp();
  put(root, '.caveignore', 'Papers/**\n!Papers/**/\n!Papers/**/*.{md,txt}\n');
  put(root, 'Home.md');
  put(root, 'Papers/Intro.md');
  put(root, 'Papers/figure.png', 'x');
  put(root, 'Papers/Ch1/Notes.md');
  put(root, 'Papers/Ch1/data.csv', 'x');
  put(root, 'Papers/Empty/data.csv', 'x');
  const tree = openTree(root);
  const kids = async (p) => (await tree.listChildren(p, { workspaces: true })).map((c) => c.name);
  assert.deepEqual(await kids(null), ['Home', 'Papers']);
  assert.deepEqual(await kids('Papers.md'), ['Ch1', 'Empty', 'Intro'], 'Empty is a folder the lines bring back, like any folder');
  assert.deepEqual(await kids('Papers/Ch1.md'), ['Notes']);
  assert.equal(await tree.isIgnored('Papers/figure.png', false), true);
  assert.equal(await tree.isIgnored('Papers/Ch1/Notes.md', false), false);
});

test('@notes stands for the endings of the files the app opens, and follows the note types', () => {
  configureNotes({ exts: ['.md'] });
  try {
    const rules = parseIgnore('file:Media/**\n!file:Media/**/*@notes\nliteral\\@notes\n');
    const rf = (d) => (d === '' ? rules : null);
    const ig = (p, dir = false) => decideIgnore(rf, p, dir).ignored;
    assert.equal(ig('Media/photo.jpg'), true);
    assert.equal(ig('Media/deep/clip.mp4'), true);
    assert.equal(ig('Media/Notes.md'), false);
    assert.equal(ig('Media/deep/Board.canvas'), false);
    assert.equal(ig('Media/deep/Tasks.view'), false);
    assert.equal(ig('Media/LOUD.MD'), false, 'capital letters too');
    assert.equal(ig('Media/deep', true), false, 'the folders stay');
    assert.equal(ig('Media/plain.txt'), true);
    assert.equal(ig('literal@notes'), true, 'a backslash keeps @notes as text');
    configureNotes({ exts: ['.md', '.txt'] });
    assert.equal(ig('Media/plain.txt'), false, 'a note type added later is counted');
  } finally {
    configureNotes({ exts: ['.md'] });
  }
});

test('the whole-computer file: lines match wherever they fit, a leading slash names one place, a folder\'s own file can bring things back', async () => {
  const root = tmp();
  put(root, 'a/node_modules/x.md');
  put(root, 'a/docs/.cave-notes/ws.md');
  put(root, 'keep/node_modules/y.md');
  put(root, 'keep/.caveignore', '!node_modules\n');
  put(root, 'secret/s.md');
  put(root, 'plain.md');
  const text = `node_modules\n*/docs/.cave-notes\n${path.join(root, 'secret')}\n`;
  const tree = openTree(root, { globalIgnore: () => text });
  assert.equal(await tree.isIgnored('a/node_modules', true), true);
  assert.equal(await tree.isIgnored('a/docs/.cave-notes', true), true, 'a line with a slash in the middle is not tied to the top');
  assert.equal(await tree.isIgnored('secret', true), true, 'an absolute path names one place');
  assert.equal(await tree.isIgnored('plain.md', false), false);
  assert.equal(await tree.isIgnored('keep/node_modules', true), false, 'a ! line in a .caveignore in the folder brings it back');
  // the folder opened is never judged by the lines for the computer, only what is inside it
  const around = openTree(root, { globalIgnore: () => path.basename(root) });
  assert.equal(await around.isIgnored('plain.md', false), false);
});

// found by harden/caveignore.harden.js: lines like these took minutes on a long path, as regular expressions
test('no line makes matching slow', () => {
  const long = Array.from({ length: 60 }, (_, i) => `a${i % 3 ? 'a' : 'b'}`).join('/') + '/file.txt';
  for (const l of ['**/**/**/**/**/**/**/**/**/**/x', '**a**a**a**a**a**a**a**a**c', '*a*a*a*a*a*a*a*a*a*a*a*b']) {
    const rules = parseIgnore(l);
    const t0 = performance.now();
    assert.equal(decideIgnore((d) => (d === '' ? rules : null), long, false).ignored, false);
    assert.ok(performance.now() - t0 < 200, `${l} took ${Math.round(performance.now() - t0)} ms`);
  }
  // and they still match what they should
  const r = parseIgnore('**/**/x\n**a**c\n{p,q}{1,2}.md');
  const ig = (p) => decideIgnore((d) => (d === '' ? r : null), p, false).ignored;
  assert.equal(ig('m/n/x'), true);
  assert.equal(ig('zaz/yc'), true);
  assert.equal(ig('d/q2.md'), true);
  assert.equal(ig('d/q3.md'), false);
});
