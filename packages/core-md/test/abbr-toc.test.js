import assert from 'node:assert/strict';
import { test } from 'node:test';
import { abbreviationLine, abbreviationMatcher, abbreviationsOf, splitAbbreviations } from '../src/abbr.js';
import { hasTocLine, isTocLine, tocEntries, tocLevels } from '../src/toc.js';
import { parse } from '../src/index.js';

const marked = (text, defs) => splitAbbreviations(text, abbreviationMatcher(new Map(Object.entries(defs)))).filter((p) => p.meaning !== undefined).map((p) => `${p.text}=${p.meaning}`);

test('a definition: up to three spaces before it, one before the colon, and the meaning may be empty', () => {
  assert.deepEqual(abbreviationLine('*[HTML]: HyperText Markup Language'), { term: 'HTML', meaning: 'HyperText Markup Language' });
  assert.deepEqual(abbreviationLine('   *[W3C] :  World  Wide Web Consortium '), { term: 'W3C', meaning: 'World Wide Web Consortium' });
  assert.deepEqual(abbreviationLine('*[Operation Tigra Genesis]:'), { term: 'Operation Tigra Genesis', meaning: '' });
  for (const no of ['    *[A]: code', '*[A]  : two spaces', '*[]: x', '* [A]: a list item', 'x *[A]: mid-line']) assert.equal(abbreviationLine(no), null, no);
});

test('definitions are found anywhere but in code and front matter; the later of two counts', () => {
  const t = '---\nx: 1\n*[FM]: no\n---\n*[A]: one\ntext\n```\n*[B]: no\n```\n~~~~\n~~~\n*[C]: no\n~~~~\n*[A]: two\n';
  const { terms, lines } = abbreviationsOf(t);
  assert.deepEqual([...terms], [['A', 'two']]);
  assert.deepEqual(lines, [4, 13]);
});

test('whole words only, capitals as written, the longest first, several words across a line end', () => {
  assert.deepEqual(marked('HTML, HTML5, XHTML, html, (HTML) and HTML’s', { HTML: 'h' }), ['HTML=h', 'HTML=h', 'HTML=h']);
  assert.deepEqual(marked('LXX and LXX A', { LXX: 'Septuagint', 'LXX A': 'Alexandrinus' }), ['LXX=Septuagint', 'LXX A=Alexandrinus']);
  assert.deepEqual(marked('the Dead Sea\nScrolls', { 'Dead Sea Scrolls': 'q' }), ['Dead Sea\nScrolls=q']);
  assert.deepEqual(marked('C++ but not C+', { 'C++': 'x' }), ['C++=x']);
  assert.deepEqual(marked('É and ÉÉ', { 'É': 'x' }), ['É=x']);
  assert.equal(splitAbbreviations('no terms', abbreviationMatcher(new Map()))[0].text, 'no terms');
});

test('[[toc]] is an ordinary link, even on a line of its own', () => {
  assert.ok(!isTocLine('[[toc]]'));
  assert.deepEqual(parse('# T\n\n[[toc]]\n\n${toc()}\n').links.map((l) => `${l.target}@${l.line}`), ['toc@3']);
});

test('which headings a table of contents lists', () => {
  const h = (...ls) => ls.map((level, i) => ({ level, i }));
  const show = (hs, own) => tocEntries(hs, own).map((e) => `${e.heading.i}:${e.depth}`).join(' ');
  assert.equal(show(h(1, 2, 3, 2)), '1:0 2:1 3:0'); // the title is left out
  assert.equal(show(h(1, 2, 1)), '0:0 1:1 2:0'); // no single title
  assert.equal(show(h(2, 4, 3, 2)), '0:0 1:1 2:1 3:0'); // a skipped level does not jump
  const hs = h(1, 2, 2);
  assert.equal(show(hs, hs[1]), '2:0'); // “Contents” right above the table
});

test('${toc()} and ${toc(n)} on a line of their own are tables of contents', () => {
  assert.ok(isTocLine('${toc()}') && isTocLine('  ${ toc( 2 ) } ') && !isTocLine('see ${toc()}') && !isTocLine('${toc(this.x)}'));
  assert.equal(tocLevels('${toc(3)}'), 3);
  assert.equal(tocLevels('${toc()}'), null);
  assert.equal(tocLevels('${toc(0)}'), null);
  assert.ok(hasTocLine('# A\n\n${toc(2)}\n') && !hasTocLine('a ${toc()} b'));
  const h = (...ls) => ls.map((level, i) => ({ level, i }));
  assert.equal(tocEntries(h(2, 3, 4, 2), null, 2).map((e) => e.heading.i).join(' '), '0 1 3');
});
