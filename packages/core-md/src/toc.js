/**
 * `[[toc]]` on a line of its own is a table of contents: the headings of the page, as links. (Anywhere else in a line, and
 * written `[[toc.md]]` or `[[toc|…]]`, it is an ordinary link to a page called “toc”.)
 */
const TOC_LINE = /^ {0,3}\[\[\s*toc\s*\]\][ \t]*$/i;
export const isTocLine = (line) => TOC_LINE.test(line);

/**
 * Which headings a table of contents lists, and how deep each stands. Left out: the page's title (a level-1 heading that
 * comes first and is the only one of its level) and a heading right above the table itself (“Contents”).
 * @template {{ level: number }} T
 * @param {T[]} headings in the order of the page
 * @param {T | null} [own] the heading right above the table, if there is one
 * @returns {Array<{ heading: T, depth: number }>} depth counts from 0 and never jumps by more than one
 */
export function tocEntries(headings, own = null) {
  const title = headings.length > 0 && headings[0].level === 1 && headings.filter((h) => h.level === 1).length === 1 ? headings[0] : null;
  const open = []; // the levels of the headings the next one could stand under
  const out = [];
  for (const heading of headings) {
    if (heading === title || heading === own) continue;
    while (open.length > 0 && open[open.length - 1] >= heading.level) open.pop();
    out.push({ heading, depth: open.length });
    open.push(heading.level);
  }
  return out;
}
