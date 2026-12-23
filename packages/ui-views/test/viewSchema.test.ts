import { describe, expect, it } from 'vitest';
import { addViewSchemaEntry, parseViewSet, readViewSchema, schemaWithoutColumn, setViewRows, updateViewSource, viewColumns, viewFileConfig, viewFileText, withViewSchema } from '../src/index';

const FILE = `schema:
  group: { type: select, values: ["Early church", "Catholic & Orthodox"] }
  due: date
views:
  - name: All
    query: under:$this
  - name: Other
    query: under:$this
    schema:
      group: { type: text }
`;
const views = (src: string) => { const r = parseViewSet(src); if (!r.ok) throw new Error(r.error); return r.set; };

describe('the schema of a view', () => {
  it('beside views: is for all of them, and one of a view wins', () => {
    const s = views(FILE);
    expect(s.warnings).toEqual([]);
    expect(s.views[0]!.schema).toEqual([
      { key: 'group', type: 'string', values: ['Early church', 'Catholic & Orthodox'], schemaType: 'enum' },
      { key: 'due', type: 'date', schemaType: 'date' },
    ]);
    expect(s.views[1]!.schema!.find((d) => d.key === 'group')).toEqual({ key: 'group', type: 'string', schemaType: 'string' });
  });
  it('works in a block of one view, and says what it cannot use', () => {
    const s = views('query: under:$this\nschema:\n  a: { type: selct, values: [x] }\n  b: { type: select }\n  c: { type: checkbox }\n');
    expect(s.views[0]!.schema).toEqual([{ key: 'c', type: 'bool', schemaType: 'bool' }]);
    expect(s.warnings).toHaveLength(2);
    expect(readViewSchema(['x']).problems).toHaveLength(1);
    expect(views('query: x').views[0]).not.toHaveProperty('schema');
    expect(readViewSchema({ a: { type: 'constructor' } }).problems).toHaveLength(1);
  });
  it('is laid over what the workspace knows, for this view only', () => {
    const known = [{ key: 'Group', type: 'string', pages: 3, declared: true, values: ['x'], implies: { x: {} } }, { key: 'n', type: 'number', pages: 1 }];
    const out = withViewSchema(known, views(FILE).views[0]!.schema);
    expect(out[0]).toEqual({ key: 'Group', type: 'string', pages: 3, declared: true, schemaType: 'enum', values: ['Early church', 'Catholic & Orthodox'] });
    expect(out.map((k) => k.key)).toEqual(['Group', 'n', 'due']);
    expect(known[0]!.values).toEqual(['x']);
  });
  it('names the columns of a data file as filters do, and adds none', () => {
    const { defs } = readViewSchema({ release_date: 'date', nope: 'text' });
    const cols = [{ key: 'Release Date', type: 'string', pages: 0, fixed: 'why' }];
    expect(withViewSchema(cols, defs, true)).toMatchObject([{ key: 'Release Date', type: 'date', fixed: 'why' }]);
    expect(schemaWithoutColumn(['Release Date'], defs)).toEqual(['nope']);
  });
  it('gives the columns when the view names none', () => {
    const cfg = views(FILE).views[0]!;
    expect(viewColumns(cfg, [])).toEqual(['title', 'group', 'due']);
    expect(viewColumns({ ...cfg, columns: ['title'] }, [])).toEqual(['title']);
  });
  it('is added to, and stays when other settings change', () => {
    const next = addViewSchemaEntry(FILE, 'done', { type: 'bool' })!;
    expect(views(next).views[0]!.schema!.map((d) => d.key)).toEqual(['group', 'due', 'done']);
    expect(addViewSchemaEntry(FILE, 'Group', { type: 'bool' })).toBeNull();
    expect(views(addViewSchemaEntry('views:\n  - query: !All x\n', 'a', { type: 'date' })!).views[0]!.schema).toHaveLength(1);
    expect(views(updateViewSource(FILE, 0, { sort: 'due' })).views[0]!.schema).toHaveLength(2);
  });
});

describe('what a view shows', () => {
  it('goes from pages to a data file and back', () => {
    const src = 'views:\n  - name: A\n    query: under:$this status:todo\n    columns: [title, x]\n  - name: B\n    query: under:$this\n';
    const file = setViewRows(src, 0, 'my books.csv');
    expect(views(file).views).toMatchObject([{ title: 'A', source: 'my books.csv', query: '' }, { title: 'B', query: 'under:$this' }]);
    expect(views(file).views[0]).not.toHaveProperty('columns');
    const back = views(setViewRows(file, 0, null)).views[0]!;
    expect(back).toMatchObject({ query: 'under:$this' });
    expect(back).not.toHaveProperty('source');
  });
  it('is written into a new view file', () => {
    expect(viewFileText(null)).toBe('---\nviews:\n  - type: table\n    query: under:$this\n---\n');
    for (const f of ['books.csv', 'a: b #1.csv', "it's.csv", '[x].csv']) expect(views(viewFileConfig(viewFileText(f)).config).views[0]!.source).toBe(f);
  });
});
