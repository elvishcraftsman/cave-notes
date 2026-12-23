import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WorkspaceService } from '@cave-notes/service/service';
import type { DataSource, DataView, WorkerEvents } from '../src/shared/api';

let root: string;
let events: Array<{ event: keyof WorkerEvents; payload: unknown }>;
let svc: WorkspaceService;
const CSV = 'Title,Release Date,Pages,status,Author\nParadise Lost,1667-08-20,453,done,John Milton\nComus,1634-09-29,60,todo,John Milton\nEmile,1762-05-01,,todo,Rousseau\n';
const write = async (rel: string, text: string | Uint8Array): Promise<void> => {
  const p = path.join(root, ...rel.split('/'));
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, text);
};
const read = (rel: string): Promise<string> => fs.readFile(path.join(root, ...rel.split('/')), 'utf8');
const until = async (fn: () => boolean, what: string): Promise<void> => {
  for (let i = 0; i < 300; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error(`timed out: ${what}`);
};
const src: DataSource = { page: 'Lists/Books.md', source: 'books.csv' };
const query = async (q = '', opts = {}, s = src): Promise<DataView> => {
  const r = await svc.queryData(s, q, opts);
  if (!r.ok) throw new Error(r.error);
  return r;
};
const titles = async (q = '', opts = {}, s = src): Promise<string> => (await query(q, opts, s)).rows.map((r) => r.title).join();

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'cave-data-'));
  events = [];
  await write('.cave-notes/workspace.yaml', 'schema:\n  status: { type: select, values: [todo, doing, done] }\n');
  await write('Lists/Books.md', '# Books\n');
  await write('Lists/books.csv', CSV);
  svc = new WorkspaceService((event, payload) => void events.push({ event, payload }), { workers: 0, watchDebounceMs: 40, moveGraceMs: 100 });
  await svc.openWorkspace(root);
  await until(() => events.some((e) => e.event === 'index:status' && (e.payload as { state: string }).state === 'ready'), 'ready');
});
afterEach(async () => {
  await svc.closeWorkspace();
  await fs.rm(root, { recursive: true, force: true });
});

describe('a data file in a view', () => {
  it('its records are found, sorted, coloured and cut into pages like pages are', async () => {
    const all = await query();
    expect(all).toMatchObject({ file: 'Lists/books.csv', total: 3, titleColumn: 'Title', readOnly: null });
    expect(all.columns.map((c) => `${c.name}/${c.key}/${c.type}`)).toEqual(['Title/title/string', 'Release Date/release_date/date', 'Pages/pages/number', 'status/status/string', 'Author/author/string']);
    expect(all.columns[3]!.values).toEqual(['todo', 'doing', 'done']); // the schema's choices for a property of the same name
    expect(all.columns[4]!.seen).toEqual(['John Milton', 'Rousseau']);
    expect(await titles('status:todo')).toBe('Comus,Emile');
    expect(await titles('release_date:<1700-01-01', { sort: '-Pages' })).toBe('Paradise Lost,Comus');
    expect(await titles('', { sort: 'title', limit: 1, offset: 1 })).toBe('Emile');
    expect(await titles('author:"[[People/John Milton]]"')).toBe('Paradise Lost,Comus');
    const c = await query('', { colors: [{ when: 'pages:>100', color: 'red' }, { when: 'status:todo', color: 'blue' }] });
    expect(c.rows.map((r) => r.color)).toEqual(['red', 'blue', 'blue']);
    expect((await query('under:X')).errors[0]).toMatch(/about pages/);
  });

  it('the file is looked for beside the page, in its folder and at the top; never outside', async () => {
    await write('top.csv', 'a\n1\n');
    await write('Lists/Books/in.json', '[{"a":1}]');
    const find = async (source: string): Promise<string> => { const r = await svc.queryData({ ...src, source }, ''); return r.ok ? r.file : r.error; };
    expect(await find('[[books.csv]]')).toBe('Lists/books.csv');
    expect(await find('in.json')).toBe('Lists/Books/in.json');
    expect(await find('top.csv')).toBe('top.csv');
    expect(await find('../top.csv')).toBe('top.csv');
    expect(await find('/Lists/books.csv')).toBe('Lists/books.csv');
    expect(await find('../../etc/passwd')).toMatch(/no file/);
    expect(await find('Books.md')).toMatch(/not a kind of file/);
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'cave-out-'));
    await fs.writeFile(path.join(outside, 'secret.csv'), 'a\n1\n');
    await fs.symlink(path.join(outside, 'secret.csv'), path.join(root, 'link.csv'));
    await expect(svc.queryData({ ...src, source: 'link.csv' }, '')).rejects.toThrow(/outside/);
    await fs.rm(outside, { recursive: true });
  });

  it('a cell, a new record and a deleted one are written to the file, and the view hears of it', async () => {
    const rows = (await query()).rows;
    events.length = 0;
    const r = await svc.setDataCell(rows[1]!.path, 'Pages', 61);
    expect(r).toMatchObject({ ok: true, before: CSV, after: CSV.replace('60', '61') });
    expect(events.some((e) => e.event === 'index:updated')).toBe(true);
    // a second change to the rows shown before the first still lands where it should
    expect((await svc.setDataCell(rows[2]!.path, 'Pages', 500)).ok).toBe(true);
    expect(await svc.addDataRecord(src, { Title: 'New, one', status: 'doing' })).toMatchObject({ ok: true });
    expect((await svc.setDataCell(rows[0]!.path, 'status', null)).ok).toBe(true);
    expect(await read('Lists/books.csv')).toBe(CSV.replace('60', '61').replace('1762-05-01,', '1762-05-01,500').replace('453,done', '453,') + '"New, one",,,doing,\n');
    // after a record is taken out the numbers have moved: rows shown before are refused
    expect((await svc.deleteDataRecord(rows[0]!.path)).ok).toBe(true);
    expect(await svc.setDataCell(rows[1]!.path, 'Title', 'x')).toMatchObject({ ok: false });
    expect(await titles()).toBe('Comus,Emile,New, one');
  });

  it('many changes at once all land', async () => {
    const rows = (await query()).rows;
    const done = await Promise.all(rows.flatMap((r, i) => [svc.setDataCell(r.path, 'Author', `A${i}`), svc.setDataCell(r.path, 'Pages', i)]));
    expect(done.every((d) => d.ok)).toBe(true);
    expect((await query()).rows.map((r) => `${r.attrs.Author![0]!.text}${r.attrs.Pages![0]!.text}`)).toEqual(['A00', 'A11', 'A22']);
  });

  it('a file changed by something else is never written over', async () => {
    const rows = (await query()).rows;
    const other = `${CSV}Added elsewhere,,,,\n`;
    await write('Lists/books.csv', other);
    const r = await svc.setDataCell(rows[0]!.path, 'Pages', 1);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining('changed') });
    expect(await read('Lists/books.csv')).toBe(other);
    expect((await query()).total).toBe(4);
  });

  it('undo puts the text back, unless the file is different now', async () => {
    const r = await svc.setDataCell((await query()).rows[0]!.path, 'Pages', 1);
    if (!r.ok) throw new Error(r.error);
    expect((await svc.restoreData(r.file, r.after, r.before)).ok).toBe(true);
    expect(await read('Lists/books.csv')).toBe(CSV);
    expect((await svc.restoreData(r.file, r.after, r.before)).ok).toBe(false);
  });

  it('formula columns: `this` is the record, queries are about pages', async () => {
    const rows = (await query()).rows.map((r) => r.path);
    const texts = async (e: string): Promise<string[]> => (await svc.evaluateData(rows, e, 'Lists/Books.md')).map((r) => (r.ok ? r.text : r.error));
    expect(await texts('this.pages * 2')).toEqual(['906', '120', expect.anything()]);
    expect(await texts('this["Release Date"].year')).toEqual(['1667', '1634', '1762']);
    expect(await texts('this.release_date.year')).toEqual(['1667', '1634', '1762']);
    expect(await texts('this.title')).toEqual(['Paradise Lost', 'Comus', 'Emile']);
    expect(await texts('count("title:Books is:note")')).toEqual(['1', '1', '1']);
  });

  it('a change on disk reaches the view; text that is not UTF-8 is shown, not changed', async () => {
    events.length = 0;
    await write('Lists/books.csv', new Uint8Array([...new TextEncoder().encode('Title\n'), 0x45, 0xe9, 0x0a]));
    await until(() => events.some((e) => e.event === 'index:updated'), 'the change on disk');
    const v = await query();
    expect(v.rows[0]!.title).toBe('Eé');
    expect(v.readOnly).toMatch(/UTF-8/);
    expect((await svc.setDataCell(v.rows[0]!.path, 'Title', 'x')).ok).toBe(false);
  });

  it('JSON and YAML, with the list named', async () => {
    await write('d.json', '{"a":[{"n":1}],"b":[{"n":2}]}');
    expect(await svc.queryData({ ...src, source: 'd.json' }, '')).toMatchObject({ ok: false, error: expect.stringContaining('records: a') });
    expect((await query('', {}, { ...src, source: 'd.json', records: 'b' })).rows[0]!.attrs.n![0]!.num).toBe(2);
    expect(await svc.readDataText('Lists/Books.md', 'd.json')).toMatchObject({ ok: true, file: 'd.json' });
  });
});

describe('a data file put in for a view', () => {
  const b64 = (t: string): string => Buffer.from(t).toString('base64');
  it('goes into the folder of the page, under a free name, and only if a view can show it', async () => {
    const page = await svc.createPage(null, 'Reading.view', '---\nviews:\n  - source: list.csv\nschema:\n  status: { type: select, values: [a, b] }\n---\n');
    expect(await svc.saveDataFile(page, 'list.csv', b64('title,group\n'))).toEqual({ path: 'Reading/list.csv', rel: 'Reading/list.csv' });
    expect(await svc.saveDataFile(page, '../../list.csv', b64('x\n'))).toMatchObject({ path: 'Reading/list.1.csv' });
    await expect(svc.saveDataFile(page, 'run.sh', b64('x'))).rejects.toMatchObject({ code: 'INVALID' });
    // listed at once, though the index looks for such files only now and then
    expect((await svc.listDataFiles()).sort()).toEqual(['Lists/books.csv', 'Reading/list.1.csv', 'Reading/list.csv']);
    const s: DataSource = { page, source: 'list.csv' };
    expect(await svc.addDataRecord(s, { title: 'One', group: 'Catholic & Orthodox' })).toMatchObject({ ok: true });
    expect(await read('Reading/list.csv')).toBe('title,group\nOne,Catholic & Orthodox\n');
    // the schema of a view file is not a property of the page
    expect((await svc.attributeKeys()).map((k) => k.key).filter((k) => k.startsWith('schema'))).toEqual([]);
  });
});
