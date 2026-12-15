import { describe, expect, it } from 'vitest';
import { missingField, nested, parseChart, withData, withLocalDays, type ChartData, type Spec } from '../src/renderer/diagrams/chartSpec';

const asked: unknown[] = [];
const from: ChartData = {
  records: async (s, q, at) => (asked.push(['records', s, q, at]), [{ Title: 'Emma', Pages: 474 }]),
  text: async (s) => (asked.push(['text', s]), { file: s, text: 'a;b\n1;2' }),
  pages: async (q) => (asked.push(['pages', q]), [{ title: 'P' }]),
};

describe('the text of a chart', () => {
  it('is YAML or JSON, also JSON indented with tabs', () => {
    expect(parseChart('mark: bar\ndata: { url: a.csv }')).toEqual({ mark: 'bar', data: { url: 'a.csv' } });
    expect(parseChart('{\n\t"mark": "bar"\n}')).toEqual({ mark: 'bar' });
  });
  it('says what is wrong, and where', () => {
    expect(() => parseChart('')).toThrow('empty');
    expect(() => parseChart('just words')).toThrow('a set of settings');
    expect(() => parseChart('mark: bar\nx: [1, 2')).toThrow(/line \d/);
    expect(() => parseChart('$schema: https://vega.github.io/schema/vega/v5.json')).toThrow('Only Vega-Lite');
  });
});

describe('the data of a chart', () => {
  it('comes from a file, from a filtered file or from pages', async () => {
    asked.length = 0;
    const a = await withData({ data: { url: 'b.csv' }, mark: 'bar' }, from);
    expect(a).toEqual({ live: true, spec: { mark: 'bar', data: { values: [{ Title: 'Emma', Pages: 474 }] } } });
    await withData({ data: { source: 'b.json', query: 'pages:>3', records: 'x.y' } }, from);
    await withData({ data: { query: 'is:note' } }, from);
    await withData({ data: { url: 'b.csv', format: { type: 'dsv', delimiter: ';' } } }, from);
    expect(asked).toEqual([['records', 'b.csv', '', undefined], ['records', 'b.json', 'pages:>3', 'x.y'], ['pages', 'is:note'], ['text', 'b.csv']]);
  });
  it('is also found inside layers, and left alone when it is written in the chart', async () => {
    const own: Spec = { data: { values: [{ data: { url: 'not-a-file.csv' } }] }, layer: [{ data: { url: 'b.csv' }, mark: 'rule' }] };
    const r = await withData(own, from);
    expect(r.spec.data).toEqual(own.data);
    expect(r.spec.layer).toEqual([{ data: { values: [{ Title: 'Emma', Pages: 474 }] }, mark: 'rule' }]);
    expect((await withData({ data: { values: [1] } }, from)).live).toBe(false);
  });
  it('is never loaded from the web', async () => {
    for (const url of ['https://example.com/a.csv', '//example.com/a.csv', 'file:///etc/passwd', 'data:text/csv,a']) await expect(withData({ data: { url } }, from)).rejects.toThrow('not from the web');
  });
});

it('a day is that day where the person is, in the fields used as dates', () => {
  const rows = [{ day: '2026-12-15', code: '2026-12-15', at: '2026-12-15T09:00Z' }];
  const spec: Spec = { data: { values: rows }, encoding: { x: { field: 'day', type: 'temporal' }, y: { field: 'code', type: 'nominal' } } };
  expect((withLocalDays(spec).data as Spec).values).toEqual([{ ...rows[0], day: '2026-12-15T00:00' }]);
  const utc: Spec = { ...spec, encoding: { x: { field: 'day', type: 'temporal', scale: { type: 'utc' } } } };
  expect(withLocalDays(utc)).toEqual(utc);
});

it('a field the data does not have is named, with those there are', () => {
  const spec = (field: string): Spec => ({ data: { values: [{ a: 1 }, { b: 2 }] }, encoding: { x: { field } } });
  expect(missingField(spec('c'))).toBe('The data has no field “c”. It has a, b.');
  expect(missingField(spec('b'))).toBeNull();
  expect(missingField({ ...spec('c'), transform: [{ calculate: '1', as: 'c' }] })).toBeNull();
});

it('names with dots become objects in objects', () => {
  expect(nested({ 'who.name': 'Ann', day: 1, '__proto__.x': 2 } as Spec)).toEqual({ who: { name: 'Ann' }, day: 1, ['__proto__.x']: 2 });
});
