import { describe, expect, it } from 'vitest';
import { lintFrontmatter, lintView, nearestName } from '../src/index';

describe('help and fixes on lint problems', () => {
  it('finds the name that was probably meant', () => {
    expect(nearestName('tabel', ['table', 'list', 'gallery'])).toBe('table');
    expect(nearestName('kanbn', ['table', 'kanban'])).toBe('kanban');
    expect(nearestName('zzzzzz', ['table', 'list'])).toBeNull();
  });
  it('offers the right view type, replacing exactly the value', () => {
    const [p] = lintView('type: tabel\nquery: under:$this');
    expect(p!.severity).toBe('error');
    expect(p!.help).toEqual({ page: 'organizing/queries.md', heading: 'View settings' });
    const line = 'type: tabel';
    expect(line.slice(0, p!.fix!.from) + p!.fix!.insert + line.slice(p!.fix!.to)).toBe('type: table');
    expect(p!.fix!.label).toBe('Use “table”');
  });
  it('offers the nearest view setting for a misspelt one, and none for a stranger', () => {
    const near = lintView('type: table\nquery: under:$this\ncolums: [title]');
    const p = near.find((x) => x.message.includes('colums'))!;
    expect(p.fix!.insert).toBe('columns');
    const far = lintView('type: table\nquery: under:$this\nqqqqqqqq: 1').find((x) => x.message.includes('qqqqqqqq'))!;
    expect(far.fix).toBeUndefined();
    expect(far.help).toBeDefined();
  });
  it('offers the nearest choice for a value the schema does not allow', () => {
    const schema = new Map([['status', { key: 'status', declared: true, schemaType: 'enum', values: ['todo', 'doing', 'done'] } as never]]);
    const [p] = lintFrontmatter('status: dne', schema);
    expect(p!.fix!.insert).toBe('done');
    expect(p!.help!.page).toBe('organizing/attributes.md');
    expect(lintFrontmatter('status: banana', schema)[0]!.fix).toBeUndefined();
  });
});
