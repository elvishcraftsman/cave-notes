import { describe, expect, it } from 'vitest';
import { PROPERTY_TYPES, addSchemaEntry, parseViewConfig, schemaDefFor, setColumnOption, setComputedColumn } from '../src/config';

const base = 'type: table\nquery: under:$this\ncolumns: [title, cost]\n';

describe('the options of a column', () => {
  it('sets a format and a summary, and takes them away again', () => {
    let src = setColumnOption(base, 0, 'formats', 'Cost', 'currency');
    src = setColumnOption(src, 0, 'footer', 'cost', 'sum');
    const r = parseViewConfig(src);
    expect(r.ok && r.config.formats).toEqual({ cost: 'currency' });
    expect(r.ok && r.config.footer).toEqual({ cost: 'sum' });
    src = setColumnOption(src, 0, 'formats', 'cost', 'percent');
    expect((parseViewConfig(src) as { config: { formats: unknown } }).config.formats).toEqual({ cost: 'percent' });
    src = setColumnOption(setColumnOption(src, 0, 'formats', 'COST', null), 0, 'footer', 'cost', null);
    expect(src).toBe(base.trimEnd());
  });
  it('keeps what else is written and works on one view of several', () => {
    const many = 'views:\n  - type: table\n    query: a\n  - type: table\n    query: b\n    # my note\n    columns: [title]\n';
    const out = setColumnOption(many, 1, 'footer', 'title', 'count');
    const r = parseViewConfig('type: table\nquery: b\nfooter: { title: count }');
    expect(r.ok).toBe(true);
    expect(out).toContain('# my note');
    expect(out).toMatch(/footer:\n\s+title: count/);
    expect(out.indexOf('footer')).toBeGreaterThan(out.indexOf('query: b'));
    expect(out.split('footer').length).toBe(2);
  });
});

describe('formula columns', () => {
  it('adds, changes and removes one, in the Name: ${…} form', () => {
    let src = setComputedColumn(base, 0, 'Total', 'sum("project:$this", "cost")');
    expect(src).toContain('Total: ${sum("project:$this", "cost")}');
    expect((parseViewConfig(src) as { config: { computed: unknown } }).config.computed).toEqual([{ name: 'Total', expr: 'sum("project:$this", "cost")' }]);
    src = setComputedColumn(src, 0, 'Half', 'this.cost / 2');
    expect((parseViewConfig(src) as { config: { computed: unknown[] } }).config.computed).toHaveLength(2);
    src = setComputedColumn(src, 0, 'total', 'count("x")');
    expect((parseViewConfig(src) as { config: { computed: Array<{ expr: string }> } }).config.computed[0]!.expr).toBe('count("x")');
    src = setComputedColumn(setComputedColumn(src, 0, 'Total', null), 0, 'Half', null);
    expect(src).toBe(base.trimEnd());
  });
});

describe('typed properties', () => {
  it('offers the kinds a person thinks in, and a schema entry for each that is a property', () => {
    expect(PROPERTY_TYPES.map((t) => t.id)).toEqual(['text', 'number', 'date', 'select', 'checkbox', 'links', 'formula']);
    expect(schemaDefFor('date')).toEqual({ type: 'date' });
    expect(schemaDefFor('checkbox')).toEqual({ type: 'bool' });
    expect(schemaDefFor('select', ['todo', 'done'])).toEqual({ type: 'enum', values: ['todo', 'done'] });
    expect(schemaDefFor('formula')).toBeNull();
  });
  it('declares a property in the schema text, once', () => {
    const one = addSchemaEntry('', 'due', { type: 'date' })!;
    expect(one).toBe('due: { type: date }');
    const two = addSchemaEntry(`# my schema\n${one}\n`, 'status', { type: 'enum', values: ['todo', 'done'] })!;
    expect(two).toContain('# my schema');
    expect(two).toContain('due: { type: date }');
    expect(two).toContain('status: { type: enum, values: [ todo, done ] }');
    expect(addSchemaEntry(two, 'Due', { type: 'string' })).toBeNull();
    expect(addSchemaEntry('{ broken', 'x', { type: 'string' })).toBeNull();
  });
});
