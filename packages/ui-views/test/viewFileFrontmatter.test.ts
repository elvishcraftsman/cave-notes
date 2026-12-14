import { describe, expect, it } from 'vitest';
import { NEW_VIEW_FILE, parseViewSet, viewFileConfig, viewFileWithFrontmatter } from '../src/index';

describe('view files in front matter form', () => {
  it('moves one view written as plain YAML under views:, keeping it the same view', () => {
    const out = viewFileWithFrontmatter('type: table\nquery: under:$this\ncolumns: [title, status]\n')!;
    expect(out).toBe('---\nviews:\n  - type: table\n    query: under:$this\n    columns: [title, status]\n---\n');
    const set = parseViewSet(viewFileConfig(out).config);
    expect(set.ok && set.set.views[0]!.query).toBe('under:$this');
  });

  it('puts a views: list in front matter as it is, and leaves files already in that form', () => {
    expect(viewFileWithFrontmatter('views:\n  - type: list\n    query: tag:x\n')).toBe('---\nviews:\n  - type: list\n    query: tag:x\n---\n');
    expect(viewFileWithFrontmatter(NEW_VIEW_FILE)).toBeNull();
    expect(viewFileWithFrontmatter('')).toBe(NEW_VIEW_FILE);
    expect(viewFileWithFrontmatter('type: [oops')).toBeNull();
  });
});
