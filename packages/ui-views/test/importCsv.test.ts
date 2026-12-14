import { describe, expect, it } from 'vitest';
import { convertValue, csvRecords, guessKind, importedPageText, matchProperty, parseDate, parseNumber, planImport, recordValues } from '../src/index';

const NOTION = `Name,Status,Tags,Due,Pages,Done,Author,Related,Created time,Notes
Cur Deus Homo,Read,"theology, atonement",December 14 2026,230,Yes,Anselm,"Anselm (https://www.notion.so/Anselm-1a2b3c)",December 1 2026 9:15 AM,good
On the Incarnation,Reading,"theology, christology","January 3, 2027 → January 9, 2027",96,No,Athanasius,,December 1 2026 9:16 AM,short
Christus Victor,To read,atonement,"February 1, 2027","1,204",No,Aulén,"Anselm (https://www.notion.so/Anselm-1a2b3c), Irenaeus (https://www.notion.so/Irenaeus-9f)",December 2 2026 10:00 AM,long one
City of God,Read,"theology, history",2027-03-01,"1,100",Yes,Augustine,,December 3 2026 8:00 AM,classic
Confessions,Read,theology,03/04/2027,300,Yes,Augustine,,December 3 2026 8:01 AM,`;

describe('reading values', () => {
  it('reads dates in the ways exports write them', () => {
    expect(parseDate('December 14, 2026')).toBe('2026-12-14');
    expect(parseDate('Dec 14 2026')).toBe('2026-12-14');
    expect(parseDate('14 December 2026')).toBe('2026-12-14');
    expect(parseDate('12/14/2026')).toBe('2026-12-14');
    expect(parseDate('2026-12-14T00:00:00.000Z')).toBe('2026-12-14');
    expect(parseDate('December 1, 2026 9:15 PM')).toBe('2026-12-01 21:15');
    expect(parseDate('February 30, 2026')).toBeNull();
    expect(parseDate('soon')).toBeNull();
  });
  it('reads numbers as people write them', () => {
    expect(parseNumber('$1,200.50')).toBe(1200.5);
    expect(parseNumber('12%')).toBe(12);
    expect(parseNumber('(3)')).toBe(-3);
    expect(parseNumber('1,2')).toBeNull();
  });
});

describe('guessing what columns hold', () => {
  const { columns, records } = csvRecords(NOTION);
  const plans = planImport(columns, records, []);
  const by = (c: string) => plans.find((p) => p.column === c)!;
  it('guesses each kind', () => {
    expect(by('Name').target).toEqual({ to: 'title' });
    expect(by('Status').kind).toBe('select');
    expect(by('Status').choices).toEqual(['Read', 'Reading', 'To read']);
    expect(by('Tags').kind).toBe('multiselect');
    expect(by('Tags').choices).toEqual(['atonement', 'christology', 'history', 'theology']);
    expect(by('Due').kind).toBe('date');
    expect(by('Due').ranges).toBe(1);
    expect(by('Pages').kind).toBe('number');
    expect(by('Done').kind).toBe('checkbox');
    expect(by('Author').kind).toBe('text'); // nearly every value different: not choices
    expect(by('Related').kind).toBe('links');
    expect(by('Notes').kind).toBe('text');
  });
  it('leaves out Notion’s bookkeeping columns and names new properties plainly', () => {
    expect(by('Created time').target).toEqual({ to: 'skip' });
    expect(by('Due').target).toEqual({ to: 'new', name: 'due' });
  });
  it('turns a row into page properties', () => {
    const r = recordValues(plans, records[2]!);
    expect(r.title).toBe('Christus Victor');
    expect(r.values).toEqual({ status: 'To read', tags: ['atonement'], due: '2027-02-01', pages: 1204, done: false, author: 'Aulén', related: ['[[Anselm]]', '[[Irenaeus]]'], notes: 'long one' });
    expect(importedPageText(r.title, r.values)).toBe('---\nstatus: To read\ntags: [atonement]\ndue: 2027-02-01\npages: 1204\ndone: false\nauthor: Aulén\nrelated: ["[[Anselm]]", "[[Irenaeus]]"]\nnotes: long one\n---\n# Christus Victor\n\n');
  });
  it('keeps a value that does not fit as text, and counts it', () => {
    expect(convertValue({ kind: 'number', choices: [] }, 'about 5')).toEqual({ value: 'about 5', end: null, fits: false });
    expect(guessKind(['1', '2', 'x', 'y', 'z']).kind).toBe('text');
  });
});

describe('matching columns to the workspace’s properties', () => {
  const known = [
    { key: 'due_date', type: 'date', schemaType: 'date' },
    { key: 'status', type: 'string', schemaType: 'enum', values: ['todo', 'doing', 'done'] },
    { key: 'tags', type: 'string', schemaType: 'multiselect', list: true, values: ['a', 'b'] },
  ];
  it('matches names but for case, spaces and plurals, surely', () => {
    expect(matchProperty('Due Date', [], known)).toEqual({ to: 'existing', name: 'due_date', sure: true });
    expect(matchProperty('Tag', [], known)).toEqual({ to: 'existing', name: 'tags', sure: true });
  });
  it('guesses from a close spelling or from the values', () => {
    expect(matchProperty('Staus', [], known)).toMatchObject({ to: 'existing', name: 'status', sure: false });
    expect(matchProperty('State', ['todo', 'done', 'doing', 'todo'], known)).toMatchObject({ to: 'existing', name: 'status', sure: false });
    expect(matchProperty('Colour', ['red', 'blue', 'red'], known)).toBeNull();
  });
  it('reads the kind of an undeclared property from the values, and keeps a declared one’s', () => {
    const { columns, records } = csvRecords('Name,Tags,Status\na,"x, y",todo\nb,"y, z",done\nc,x,todo\nd,"x, z",doing');
    const plans = planImport(columns, records, [{ key: 'tags', type: 'string' }, { key: 'status', type: 'string', declared: true, schemaType: 'enum', values: ['todo', 'doing', 'done'] }]);
    expect(plans[1]).toMatchObject({ target: { to: 'existing', name: 'tags' }, kind: 'multiselect' });
    expect(plans[2]).toMatchObject({ target: { to: 'existing', name: 'status', sure: true }, kind: 'select', choices: ['todo', 'doing', 'done'] });
  });
});
