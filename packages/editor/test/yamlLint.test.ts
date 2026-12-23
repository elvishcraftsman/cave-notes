import { describe, expect, it } from 'vitest';
import { type SchemaHint, lintFrontmatter, lintView } from '../src/index';

const schema = new Map<string, SchemaHint>([
  ['status', { key: 'status', type: 'string', declared: true, schemaType: 'enum', values: ['open', 'done'] }],
  ['due', { key: 'due', type: 'date', declared: true, schemaType: 'date' }],
  ['points', { key: 'points', type: 'number', declared: true, schemaType: 'number' }],
]);
const msgs = (body: string): string[] => lintFrontmatter(body, schema).map((p) => p.message);

describe('frontmatter linter', () => {
  it('accepts a good block', () => {
    expect(msgs('status: open\ndue: 2026-11-19\npoints: 3\norder: 2\nhidden: tree, search\nchildren:\n  status: inherit\n  defaults: none')).toEqual([]);
  });
  it('finds values the schema or Cave Notes cannot use', () => {
    expect(msgs('status: finished')[0]).toContain('not one of the choices');
    expect(msgs('due: tomorrow')[0]).toContain('date');
    expect(msgs('points: lots')[0]).toContain('number');
    expect(msgs('order: first')[0]).toContain('number');
    expect(msgs('hidden: nowhere')[0]).toContain('does not hide');
    expect(msgs('template: maybe')[0]).toContain('true or false');
    expect(msgs('children:\n  defaults: sometimes')[0]).toContain('defaults');
  });
  it('lets keywords and links stand where a value goes', () => {
    expect(msgs('status: inherit\ndue: none')).toEqual([]);
  });
  it('wants children: to hold attributes', () => {
    expect(msgs('children: yes')[0]).toContain('indented');
    expect(msgs('children:\ntitle: x')[0]).toContain('no attributes');
  });
  it('says where the problem is', () => {
    const p = lintFrontmatter('a: 1\nstatus: finished', schema)[0]!;
    expect([p.line, p.from, p.to]).toEqual([1, 8, 16]);
  });
});

describe('view linter', () => {
  const v = (body: string, saved: string[] = []): string[] => lintView(body, { savedQueries: saved }).map((p) => p.message);
  it('accepts good views', () => {
    expect(v('type: table\nquery: status:open\nsort: due')).toEqual([]);
    expect(v('views:\n  - name: A\n    type: kanban\n    group: status\n  - name: B\n    query: "!A"')).toEqual([]);
  });
  it('wants the lines a kind of view needs', () => {
    expect(v('type: kanban')[0]).toContain('group');
    expect(v('type: calendar')[0]).toContain('date');
    expect(v('views:\n  - type: table\n  - type: calendar')[0]).toContain('date');
  });
  it('finds settings that cannot work', () => {
    expect(v('type: chart')[0]).toContain('Unknown view type');
    expect(v('type: table\nlimt: 5')[0]).toContain('not a view setting');
    expect(v('limit: many')[0]).toContain('number');
    expect(v('groupDir: down')[0]).toContain('asc or desc');
    expect(v('query: "!Nothing"')[0]).toContain('no view or saved query');
    expect(v(`query: '!"Open tasks" status:open'`, ['Open tasks'])).toEqual([]);
    expect(v('query: "!Open tasks"', ['Open tasks'])).toEqual(['There is no view or saved query called \u201cOpen\u201d.']);
  });
});

describe('names the app knows', () => {
  const host = { presentationThemes: () => ['Plain', 'Chalk'], exportStyles: () => ['Clean', 'College Paper'], iconNames: () => ['book', 'book-open', 'cave'] };
  const lint = (body: string) => lintFrontmatter(body, schema, host);
  it('accepts names that exist, in any case for themes and styles', () => {
    expect(lint('presentationTheme: chalk\nexportStyle: college paper\nicon: book-open')).toEqual([]);
  });
  it('warns about a theme, style or icon that does not exist, with the nearest as the fix', () => {
    const [t] = lint('presentationTheme: Chalky');
    expect(t!.message).toContain('no slide theme called “Chalky”');
    expect(t!.fix?.insert).toBe('Chalk');
    expect(t!.help?.page).toBe('exporting/presentations/themes-and-layouts.md');
    const [s] = lint('exportStyle: Fancy');
    expect(s!.message).toContain('no export style called');
    expect(s!.fix).toBeUndefined();
    const [i] = lint('icon: bok');
    expect(i!.message).toContain('no icon called');
    expect(i!.fix?.insert).toBe('book');
    expect(lint('icon: Book')[0]!.message).toContain('no icon');
  });
  it('checks them inside children: too, and leaves keywords, links and empty values alone', () => {
    expect(lint('children:\n  exportStyle: Nope')[0]!.message).toContain('no export style');
    expect(lint('children:\n  exportStyle: inherit\npresentationTheme:\nicon: none')).toEqual([]);
  });
  it('does not check what the app gave no list for', () => {
    expect(lintFrontmatter('presentationTheme: Whatever\nicon: zzz', schema, {})).toEqual([]);
  });
  it('wants presentation to be true or false', () => {
    expect(lint('presentation: sometimes')[0]!.message).toContain('true or false');
  });
});

describe('a schema in a view', () => {
  const v = (body: string): string[] => lintView(body).map((p) => p.message);
  it('is a setting, and the names in it are not taken for settings of a view', () => {
    const schema = 'schema:\n  group:\n    type: select\n    values: [a, b]\n';
    expect(v(`${schema}views:\n  - name: A\n    type: table\n    query: under:$this\n`)).toEqual([]);
    expect(v(`views:\n  - name: A\n    query: under:$this\n${schema}`)).toEqual([]);
    expect(v(`type: table\nquery: under:$this\n${schema}`)).toEqual([]);
    expect(v(`${schema}views:\n  - name: A\n    typo: table\n`)).toHaveLength(1);
  });
});
