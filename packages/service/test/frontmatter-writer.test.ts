import { describe, expect, it, test } from 'vitest';
import { headerEntries, headerText, typedValue } from '../src/frontmatter';
import { readFileEntry, setFileEntryText, setFrontmatterValue } from '../src/service';

// Cases harden/frontmatter.harden.ts found; kept here so they stay fixed.

test('a name in other capitals changes the line that is there, not a second one', () => {
  expect(setFrontmatterValue('---\nStatus: todo\n---\n# T\n', 'status', 'done')).toBe('---\nStatus: done\n---\n# T\n');
  expect(setFrontmatterValue('---\nStatus: todo\nx: 1\n---\n', 'STATUS', null)).toBe('---\nx: 1\n---\n');
});

test('a page with \\r\\n keeps \\r\\n in its header', () => {
  const out = setFrontmatterValue('# T\r\n', 'list', ['a', 'b']);
  expect(out).not.toMatch(/(^|[^\r])\n/);
  expect(setFrontmatterValue('---\r\na: 1\r\n---\r\n', 'n.c', 'x')).toBe('---\r\na: 1\r\nn:\r\n  c: x\r\n---\r\n');
});

test('an empty header followed by a --- line later in the page', () => {
  expect(setFrontmatterValue('---\n---\n# T\n\nText\n---\nmore\n', 'status', 'done')).toBe('---\nstatus: done\n---\n# T\n\nText\n---\nmore\n');
});

test('removing a.b where there is no a leaves the page alone', () => {
  expect(setFrontmatterValue('---\nx: 1\n---\n', 'a.b', null)).toBe('---\nx: 1\n---\n');
  expect(() => setFrontmatterValue('---\na: 1\n---\n', 'a.b', 'x')).toThrow(/holds a value/);
});

test('a value ending in spaces keeps them', () => {
  const out = setFrontmatterValue('---\nn:\n  c: |-\n    two\n    lines\n---\n', 'n.c', ' padded ');
  expect(out).toContain('padded ');
  expect(setFrontmatterValue(out, 'n.c', ' padded ')).toBe(out);
});

// found by harden/files.harden.ts
const NAMES = ['map.png', '/Trip/map.png', 'Trip/map.png'];

test('files: removing an attribute of a file that is not listed leaves the page alone', () => {
  expect(setFileEntryText('# T\n', NAMES, { status: null })).toBe('# T\n');
  expect(setFileEntryText('---\nfiles:\n  other.pdf:\n    x: 1\n---\n', NAMES, { status: null })).toBe('---\nfiles:\n  other.pdf:\n    x: 1\n---\n');
});

test('files: an entry with nothing under it takes attributes, and names keep their capitals', () => {
  expect(readFileEntry(setFileEntryText('---\nfiles:\n  map.png:\n---\n', NAMES, { status: 'done' }), NAMES)).toEqual({ status: 'done' });
  expect(setFileEntryText('---\nfiles:\n  map.png: {Status: todo}\n---\n', NAMES, { status: 'done' })).toBe('---\nfiles:\n  map.png: {Status: done}\n---\n');
});

test('files: a file listed under two names loses an attribute from both', () => {
  const out = setFileEntryText('---\nfiles:\n  Trip/map.png:\n    rating: 3\n  map.png:\n    rating: 4\n---\n', NAMES, { rating: null });
  expect(readFileEntry(out, NAMES)).toBeNull();
  expect(out).toBe('---\n---\n');
});

describe('a header as a list of properties', () => {
  it('shows each value as one line, or says it takes more', () => {
    const l = headerEntries('---\norder: 2\ndone: true\nabout: [[Plan]]\ntags: [a, b]\ndue: 2026-12-23\nblank:\nchildren:\n  status: todo\n---\n{}')!;
    expect(l.map((x) => (x.simple ? headerText(x.value) : null))).toEqual(['2', 'true', '[[Plan]]', '[a, b]', '2026-12-23', '', null]);
    expect(headerEntries('{}')).toEqual([]);
    expect(headerEntries('---\n---\n')).toEqual([]);
    expect(headerEntries('---\na: [1\n---\n')).toBeNull();
  });
  it('reads what is typed as YAML would', () => {
    expect(['2', '-1.5', '007', 'true', 'todo', '[a, b]', '[[Plan]]', ''].map((t) => typedValue(t))).toEqual([2, -1.5, '007', true, 'todo', ['a', 'b'], '[[Plan]]', '']);
    expect(typedValue('a, b', { type: 'string', list: true })).toEqual(['a', 'b']);
    expect(typedValue('3', { type: 'string' })).toBe('3');
    for (const t of ['2', 'todo', '[a, b]', '[[Plan]]', '2026-12-23']) expect(headerText(headerEntries(setFrontmatterValue('{}', 'x', typedValue(t)))![0]!.value)).toBe(t);
  });
});
