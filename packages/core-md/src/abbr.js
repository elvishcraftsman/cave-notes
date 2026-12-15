/**
 * Abbreviations, as PHP Markdown Extra reads them: a line `*[HTML]: HyperText Markup Language` anywhere in a page gives
 * the meaning of a word (or of several words), and every place in the page where exactly that is written gets it as a tooltip.
 *
 *  - the line may be indented by up to three spaces, and there may be one space before the colon;
 *  - the meaning may be left empty: the word is marked as an abbreviation that has none;
 *  - of two lines for the same abbreviation the later one counts;
 *  - only whole words match, in the same capitals; of two that fit at the same place the longer one is taken.
 *
 * Nothing here needs a Markdown parser: the editor, the exports and embedded text share it.
 */

const DEFINITION = /^ {0,3}\*\[(.+?)\] ?:(.*)$/;
const collapse = (s) => s.replace(/\s+/g, ' ').trim();

/** Is this line a definition? Gives `{ term, meaning }`, or null. (It says nothing about whether the line is in a code block.) */
export function abbreviationLine(line) {
  const m = DEFINITION.exec(line);
  const term = m ? collapse(m[1]) : '';
  return term ? { term, meaning: collapse(m[2]) } : null;
}

/**
 * The abbreviations a page defines, and the numbers (from 0) of the lines that define them. Lines in fenced code and in the
 * front matter define nothing.
 * @param {string} text
 * @returns {{ terms: Map<string, string>, lines: number[] }}
 */
export function abbreviationsOf(text) {
  const terms = new Map();
  const at = [];
  if (!text.includes('*[')) return { terms, lines: at };
  const lines = text.split(/\r?\n/);
  let i = 0;
  if (/^---[ \t]*$/.test(lines[0])) {
    const end = lines.findIndex((l, k) => k > 0 && /^(?:---|\.\.\.)[ \t]*$/.test(l));
    if (end > 0) i = end + 1;
  }
  let fence = null;
  for (; i < lines.length; i++) {
    const f = /^[ \t]*(?:>[ \t]*)*(`{3,}|~{3,})(.*)$/.exec(lines[i]);
    if (f) {
      if (fence === null) fence = f[1];
      else if (f[1][0] === fence[0] && f[1].length >= fence.length && f[2].trim() === '') fence = null;
      continue;
    }
    if (fence !== null) continue;
    const d = abbreviationLine(lines[i]);
    if (!d) continue;
    terms.set(d.term, d.meaning);
    at.push(i);
  }
  return { terms, lines: at };
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const WORD = '[\\p{L}\\p{M}\\p{N}_]';

/** What finds the abbreviations in text, or null when there are none. Use it with `splitAbbreviations`. */
export function abbreviationMatcher(terms) {
  if (terms.size === 0) return null;
  const names = [...terms.keys()].sort((a, b) => b.length - a.length).map((t) => t.split(' ').map(escapeRe).join('\\s+'));
  return { terms, re: new RegExp(`(?<!${WORD})(?:${names.join('|')})(?!${WORD})`, 'gu') };
}

/**
 * The text in pieces: plain ones, and the abbreviations with what they mean (`meaning` is '' when the definition is empty).
 * @returns {Array<{ text: string, from: number, meaning?: string }>}
 */
export function splitAbbreviations(text, matcher) {
  if (!matcher) return [{ text, from: 0 }];
  const out = [];
  let at = 0;
  for (const m of text.matchAll(matcher.re)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index), from: at });
    out.push({ text: m[0], from: m.index, meaning: matcher.terms.get(collapse(m[0])) ?? '' });
    at = m.index + m[0].length;
  }
  if (at < text.length || out.length === 0) out.push({ text: text.slice(at), from: at });
  return out;
}
