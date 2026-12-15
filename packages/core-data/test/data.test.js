import assert from 'node:assert/strict';
import { test } from 'node:test';
import YAML from 'yaml';
import { columnKey, isDataFile, numberOf, readData, separatorOf } from '../src/index.js';

const csv = (t, o = {}) => readData(t, { file: 'a.csv', ...o });
const json = (t, o = {}) => readData(t, { file: 'a.json', ...o });
const yaml = (t, o = {}) => readData(t, { file: 'a.yaml', ...o });
const show = (t) => t.rows.map((r) => Object.fromEntries(Object.entries(r.cells).map(([k, v]) => [k, v.map((x) => x.text).join('|')])));
const types = (t) => t.columns.map((c) => `${c.name}:${c.type}${c.list ? '[]' : ''}`).join(' ');

const BOOKS = 'Title,Release Date,Pages,Read,ISBN\r\n"Paradise Lost, I",1667-08-20,453,TRUE,0140424393\r\nComus,1634-09-29,,FALSE,0198\r\n\r\n"Say ""Ay""",1671-01-01,88,TRUE,1\r\n';

test('CSV: columns get the type that all their values have', () => {
  const t = csv(BOOKS);
  assert.equal(types(t), 'Title:string Release Date:date Pages:number Read:bool ISBN:string');
  assert.equal(t.titleColumn, 'Title');
  assert.equal(t.rows.length, 3);
  assert.deepEqual(t.rows[0].cells.Pages, [{ type: 'number', text: '453', num: 453 }]);
  assert.deepEqual(t.rows[1].cells.Pages, []);
  assert.equal(t.rows[0].cells.ISBN[0].text, '0140424393'); // the zero stays
  assert.equal(t.rows[2].cells.Title[0].text, 'Say "Ay"');
});

test('CSV: a change touches its own cell only', () => {
  const t = csv(BOOKS);
  assert.equal(t.setCell(1, 'Pages', 60), BOOKS.replace('1634-09-29,,', '1634-09-29,60,'));
  assert.equal(t.setCell(0, 'Title', 'New'), BOOKS.replace('"Paradise Lost, I"', '"New"'));
  assert.equal(t.setCell(1, 'Title', 'a,"b"\nc'), BOOKS.replace('Comus', '"a,""b""\nc"'));
  assert.equal(t.setCell(1, 'Read', true), BOOKS.replace('FALSE', 'TRUE'));
  assert.equal(t.setCell(0, 'Pages', null), BOOKS.replace('453', ''));
  assert.equal(t.deleteRow(1), BOOKS.replace('Comus,1634-09-29,,FALSE,0198\r\n', ''));
  assert.equal(t.addRow({ Title: 'X', Read: true }), `${BOOKS}X,,,TRUE,\r\n`);
});

test('CSV: short and long lines, no line end at the end, one column, empty names, a byte order mark', () => {
  const t = csv('﻿a,b,\n1\n1,2,3,4');
  assert.deepEqual(t.columns.map((c) => c.name), ['a', 'b', 'Column 3', 'Column 4']);
  assert.equal(t.setCell(0, 'Column 3', 'x'), '﻿a,b,\n1,,x\n1,2,3,4');
  assert.equal(t.addRow({ a: 5 }), '﻿a,b,\n1\n1,2,3,4\n5,,,');
  const one = csv('word\nx\n');
  assert.equal(csv(one.setCell(0, 'word', null)).rows.length, 1);
  assert.deepEqual(csv('a,A,a').columns.map((c) => c.name), ['a', 'A 2', 'a 3']);
  assert.equal(csv('').rows.length, 0);
  assert.throws(() => csv('').addRow({}), /no columns/);
  assert.throws(() => csv('a\n"b'), /line 2 is never closed/);
});

test('the separator is found, and numbers that are not numbers stay text', () => {
  assert.equal(separatorOf('a;b,c;d\n'), ';');
  assert.equal(separatorOf('"a;b";c|d|e'), '|');
  assert.equal(separatorOf('a b', 'x.tsv'), '\t');
  assert.deepEqual(['1', '-1.50', '1e3', '007', '1,204', '12345678901234567', '', 'x', '.5'].map(numberOf), [1, -1.5, 1000, null, null, null, null, null, null]);
  assert.equal(columnKey('Release Date (UK)'), 'release_date_uk');
  assert.ok(isDataFile('x/Y.CSV') && !isDataFile('a.md') && !isDataFile('constructor'));
});

const LIB = `{
  // the library
  "name": "Lib",
  "books": [
    { "title": "A", "author": { "name": "Ann" }, "tags": ["x", "y"], "n": 1, "deep": [{ "q": 1 }] },
    { "title": "B", "n": 2.5 }
  ]
}
`;

test('JSON: the only list is found, nested fields get dotted names, lists are several values', () => {
  const t = json(LIB);
  assert.equal(types(t), 'title:string author.name:string tags:string[] n:number deep:string');
  assert.deepEqual(show(t)[0], { title: 'A', 'author.name': 'Ann', tags: 'x|y', n: '1', deep: '[{"q":1}]' });
  assert.equal(t.setCell(1, 'n', '3'), LIB.replace('2.5', '3')); // comments and layout stay
  assert.deepEqual(json(t.setCell(1, 'author.name', 'Bo')).rows[1].cells['author.name'][0].text, 'Bo');
  assert.deepEqual(show(json(t.setCell(1, 'tags', 'p, q')))[1].tags, 'p|q');
  assert.equal(show(json(t.setCell(0, 'tags', null)))[0].tags, '');
  assert.equal(t.setCell(1, 'author.name', null), LIB);
  assert.equal(json('[{"a":1,"b":2},{"a":3}]').setCell(1, 'a', null), '[{"a":1,"b":2},{}]');
  assert.throws(() => t.setCell(0, 'deep', 'x'), /parts of its own/);
  assert.deepEqual(show(json(t.deleteRow(0))).map((r) => r.title), ['B']);
  const more = t.addRow({ title: 'C', 'author.name': 'Cy', n: 4 });
  assert.ok(more.includes('// the library'));
  assert.deepEqual(show(json(more))[2], { title: 'C', 'author.name': 'Cy', tags: '', n: '4', deep: '' });
});

test('JSON: a change keeps the way the file is laid out', () => {
  const lines = '[\n  {"a": 1, "b": 2},\n  {"a": 3}\n]\n';
  assert.equal(json(lines).addRow({ a: 9, b: 1 }), '[\n  {"a": 1, "b": 2},\n  {"a": 3},\n  {"a": 9, "b": 1}\n]\n');
  assert.equal(json(lines).deleteRow(0), '[\n  {"a": 3}\n]\n');
  const pretty = `${JSON.stringify([{ a: 1, b: 2 }], null, 2)}\n`;
  assert.equal(json(pretty).addRow({ a: 3, b: 4 }), `${JSON.stringify([{ a: 1, b: 2 }, { a: 3, b: 4 }], null, 2)}\n`);
  assert.equal(json('[{"a":1},{"a":2}]').addRow({ a: 3 }), '[{"a":1},{"a":2},{"a":3}]');
  assert.deepEqual(JSON.parse(json('{"x":[{"a":1}],"y":[]}').deleteRow(0)), { x: [], y: [] });
});

test('JSON: which list to show, an object of records, and files that hold none', () => {
  const two = '{"a":{"b":[{"x":1}]},"c":[{"y":2}]}';
  assert.throws(() => json(two), /records: a\.b/);
  assert.equal(types(json(two, { records: 'a.b' })), 'x:number');
  assert.throws(() => json(two, { records: 'a.z' }), /no “a\.z”/);
  const keyed = json('{"ann":{"age":3},"bo":{"age":4}}');
  assert.deepEqual(show(keyed), [{ key: 'ann', age: '3' }, { key: 'bo', age: '4' }]);
  assert.throws(() => keyed.setCell(0, 'key', 'x'), /Change it there/);
  assert.equal(JSON.parse(keyed.addRow({ key: 'cy', age: '5' })).cy.age, 5);
  assert.throws(() => keyed.addRow({ key: 'ann' }), /already/);
  assert.throws(() => json('[1,2]'), /plain values/);
  assert.throws(() => json('{"a":1}'), /No list/);
  assert.throws(() => json('{\n"a":,}'), /not valid JSON.*line 2/);
  assert.equal(json('').rows.length, 0);
  assert.equal(json('[]').rows.length, 0);
});

test('JSON Lines', () => {
  const t = readData('{"a":1}\n\n{"a":2,"b":"x"}\n', { file: 'x.jsonl' });
  assert.equal(t.setCell(1, 'a', 3), '{"a":1}\n\n{"a":3,"b":"x"}\n');
  assert.equal(t.deleteRow(0), '\n{"a":2,"b":"x"}\n');
  assert.equal(t.addRow({ b: 'y' }), '{"a":1}\n\n{"a":2,"b":"x"}\n{"b":"y"}\n');
  assert.throws(() => readData('{"a":1}\nnope', { file: 'x.jsonl' }), /Line 2/);
});

const PEOPLE = `# who
people:
- name: Ann # first
  born: 1980-02-03
  tags: [a, b]
- name: "Bo"
  age: 7
`;

test('YAML: read and changed with its comments kept', () => {
  const t = yaml(PEOPLE);
  assert.equal(types(t), 'name:string born:date tags:string[] age:number');
  const next = t.setCell(0, 'name', 'Anna');
  assert.equal(next, PEOPLE.replace('Ann #', 'Anna #'));
  assert.equal(t.setCell(1, 'age', 8), PEOPLE.replace('7', '8'));
  assert.deepEqual(YAML.parse(t.addRow({ name: 'Cy', age: '3' })).people[2], { name: 'Cy', age: 3 });
  assert.ok(t.deleteRow(1).includes('# first'));
  assert.deepEqual(YAML.parse(t.setCell(0, 'tags', ['c'])).people[0].tags, ['c']);
  assert.deepEqual(YAML.parse(t.setCell(0, 'born', null)).people[0], { name: 'Ann', born: null, tags: ['a', 'b'] });
  assert.equal(YAML.parse(t.setCell(1, 'name', 'true')).people[1].name, 'true');
  assert.deepEqual(show(yaml('a: {n: 1}\nb: {n: 2}\n')), [{ key: 'a', n: '1' }, { key: 'b', n: '2' }]);
  assert.deepEqual(YAML.parse(yaml('- a: 1\n').addRow({ a: 2 })), [{ a: 1 }, { a: 2 }]);
  assert.throws(() => yaml('a: [1\nb: 2'), /not valid YAML/);
  assert.throws(() => yaml('a: 1\n---\nb: 2'), /several/);
  const alias = yaml('- &x {a: 1}\n- *x\n');
  assert.throws(() => alias.setCell(1, 'a', 2), /alias/);
});

test('a field called __proto__ or constructor does no harm', () => {
  const t = json('[{"__proto__":{"x":1},"constructor":"c","a":1}]');
  assert.equal({}.x, undefined);
  assert.equal(t.rows.length, 1);
  assert.equal(t.rows[0].cells.constructor[0].text, 'c');
});

test('whatever is typed in a cell comes back as it was typed (CSV, JSON and YAML)', () => {
  const values = ['plain', ' lead', 'a,b', '"q"', 'two\nlines', "it's", '# no comment', ': x', '- y', 'null', '=1+1', 'ü🙂', '\\n', '{', '*a', '1e5x'];
  for (const [file, text] of [['a.csv', 'k,v\nx,old text\n'], ['a.json', '[{"k":"x","v":"old text"}]'], ['a.yaml', '- k: x\n  v: old text\n']]) {
    for (const v of values) {
      const back = readData(readData(text, { file }).setCell(0, 'v', v), { file }).rows[0].cells.v[0]?.text;
      assert.equal(back, file === 'a.csv' ? v.trim() : v, `${file}: ${JSON.stringify(v)}`);
    }
  }
});

test('columns asked for by name as the title', () => {
  assert.equal(csv('id,label\n1,x\n').titleColumn, 'label');
  assert.equal(csv('id,label\n1,x\n', { title: 'ID' }).titleColumn, 'id');
});
