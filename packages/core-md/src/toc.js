/**
 * `${toc()}` on a line of its own is a table of contents: the headings of the page, as links. `${toc(2)}` lists only the first
 * two levels of it (the headings at the top of the list and the ones right under them).
 */
const TOC_LINE = /^ {0,3}\$\{\s*toc\s*\(\s*(\d*)\s*\)\s*\}[ \t]*$/i;
export const isTocLine = (line) => TOC_LINE.test(line);

/**
 * How many levels the table of contents on this line lists: the number in `${toc(n)}` (at least 1), or null for all of them
 * (`${toc()}`, or a line that is not one).
 */
export function tocLevels(line) {
  const m = TOC_LINE.exec(line);
  if (!m || !m[1]) return null;
  const n = Number(m[1]);
  return n >= 1 ? n : null;
}

/** Does the text have a table of contents (a line of its own that is one)? */
export const hasTocLine = (text) => text.split(/\r?\n/).some((l) => TOC_LINE.test(l));

/**
 * Which headings a table of contents lists, and how deep each stands. Left out: the page's title (a level-1 heading that
 * comes first and is the only one of its level) and a heading right above the table itself (“Contents”).
 * @template {{ level: number }} T
 * @param {T[]} headings in the order of the page
 * @param {T | null} [own] the heading right above the table, if there is one
 * @param {number | null} [levels] list only this many levels (see `tocLevels`); null: all
 * @returns {Array<{ heading: T, depth: number }>} depth counts from 0 and never jumps by more than one
 */
export function tocEntries(headings, own = null, levels = null) {
  const title = headings.length > 0 && headings[0].level === 1 && headings.filter((h) => h.level === 1).length === 1 ? headings[0] : null;
  const open = []; // the levels of the headings the next one could stand under
  const out = [];
  for (const heading of headings) {
    if (heading === title || heading === own) continue;
    while (open.length > 0 && open[open.length - 1] >= heading.level) open.pop();
    out.push({ heading, depth: open.length });
    open.push(heading.level);
  }
  return levels === null ? out : out.filter((e) => e.depth < levels);
}
