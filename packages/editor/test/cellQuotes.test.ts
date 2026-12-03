import { describe, expect, it } from 'vitest';
import { curlyQuoteFor, straightApostrophesIn } from '../src/smartQuotes';

describe('quotes typed in a table cell', () => {
  it('opens at the start and after a space, closes (an apostrophe) after a letter', () => {
    expect(curlyQuoteFor('', "'")).toBe('‘');
    expect(curlyQuoteFor('it', "'")).toBe('’');
    expect(curlyQuoteFor('say ', '"')).toBe('“');
    expect(curlyQuoteFor('say “hi', '"')).toBe('”');
    expect(curlyQuoteFor('(', "'")).toBe('‘');
  });

  it('stays straight in code, expressions, links and tags', () => {
    expect(curlyQuoteFor('`x = ', "'")).toBeNull();
    expect(curlyQuoteFor('`a` and it', "'")).toBe('’'); // the code span is closed
    expect(curlyQuoteFor('${=sum(', '"')).toBeNull();
    expect(curlyQuoteFor('${=1} it', "'")).toBe('’');
    expect(curlyQuoteFor('[[Page', "'")).toBeNull();
    expect(curlyQuoteFor('[a](x ', '"')).toBeNull();
    expect(curlyQuoteFor('<span title=', '"')).toBeNull();
  });

  it('finds the straight apostrophes of a word autocorrect put in', () => {
    expect(straightApostrophesIn("well it's ")).toEqual([7]);
    expect(straightApostrophesIn("rock 'n' roll")).toEqual([]);
    expect(straightApostrophesIn("`it's")).toEqual([]);
    expect(straightApostrophesIn('it’s')).toEqual([]);
  });
});
