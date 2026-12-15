import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileRecords, sortRecords } from '../src/records.js';
import { parseDate } from '../src/attrs.js';

const num = (n) => [{ type: 'number', text: String(n), num: Number(n) }];
const str = (...s) => s.map((text) => ({ type: 'string', text, num: null }));
const day = (d) => [{ type: 'date', text: d, num: parseDate(d) }];
const R = [
  { title: 'Paradise Lost', attrs: { 'Release Date': day('1667-08-20'), Pages: num('453'), Tags: str('epic', 'poem'), Author: str('Milton') } },
  { title: 'Émile', attrs: { 'Release Date': day('1762-05-01'), Pages: num('60.0'), Tags: str('essay'), Author: str('[[People/Rousseau]]') } },
  { title: 'Comus', attrs: { 'Release Date': day('1634-09-29'), Pages: [], Tags: str('masque'), Author: str('milton') } },
];
const names = { release_date: 'Release Date', pages: 'Pages', tags: 'Tags', author: 'Author' };
const nameOf = (k) => names[k.toLowerCase().replace(/ /g, '_')] ?? null;
const now = new Date(2026, 8, 15);
const find = (q) => { const c = compileRecords(q, { nameOf, now }); return c.errors.length ? c.errors : R.filter(c.test).map((r) => r.title).join(); };

test('words, phrases, accents', () => {
  assert.equal(find('par'), 'Paradise Lost');
  assert.equal(find('"par"'), '');
  assert.equal(find('emile'), 'Émile');
  assert.equal(find('milton'), 'Paradise Lost,Comus');
  assert.equal(find('-milton'), 'Émile');
  assert.equal(find('title:milton'), '');
  assert.equal(find(''), 'Paradise Lost,Émile,Comus');
});
test('columns: values, starts, comparisons, ranges, missing', () => {
  assert.equal(find('author:milton'), 'Paradise Lost,Comus');
  assert.equal(find('pages:60'), 'Émile');
  assert.equal(find('pages:>60'), 'Paradise Lost');
  assert.equal(find('pages:50..500'), 'Paradise Lost,Émile');
  assert.equal(find('has:pages'), 'Paradise Lost,Émile');
  assert.equal(find('-has:pages'), 'Comus');
  assert.equal(find('tags:epic,essay'), 'Paradise Lost,Émile');
  assert.equal(find('tags:epic tags:poem'), 'Paradise Lost');
  assert.equal(find('author:mil*'), 'Paradise Lost,Comus');
  assert.equal(find('release_date:<1700-01-01'), 'Paradise Lost,Comus');
  assert.equal(find('release_date.month:$now.month'), 'Comus');
  assert.equal(find('release_date.month:8..5'), 'Paradise Lost,Émile,Comus');
  assert.equal(find('release_date.year:1667'), 'Paradise Lost');
  assert.equal(find('(tags:masque OR pages:60) NOT author:milton'), 'Émile');
});
test('$this: the page by link, path or name', () => {
  assert.equal(find('author:"[[People/Rousseau]]"'), 'Émile');
  assert.equal(find('author:"[[Writers/Milton]]"'), 'Paradise Lost,Comus');
  assert.equal(find('author:"[[Other/Rousseau]]"'), '');
});
test('what makes no sense is said, and finds nothing', () => {
  assert.match(find('under:X')[0], /about pages/);
  assert.match(find('-under:X')[0], /about pages/);
  assert.match(find('nope:1')[0], /no column “nope”/);
  assert.match(find('has:nope')[0], /no column/);
  assert.match(find('pages:1..2026-01-01')[0], /compare/);
});
test('order: several keys, missing last, the file’s own order otherwise', () => {
  const order = (...s) => sortRecords(R, s, nameOf).map((r) => r.title).join();
  assert.equal(order('pages'), 'Émile,Paradise Lost,Comus');
  assert.equal(order('-pages'), 'Paradise Lost,Émile,Comus');
  assert.equal(order('Release Date'), 'Comus,Paradise Lost,Émile');
  assert.equal(order('author', '-title'), 'Émile,Paradise Lost,Comus');
  assert.equal(order(), 'Paradise Lost,Émile,Comus');
  const errs = [];
  sortRecords(R, ['nope'], nameOf, errs);
  assert.equal(errs.length, 1);
  assert.deepEqual(compileRecords('sort:-pages x', { nameOf, now }).sort, ['-pages']);
});
