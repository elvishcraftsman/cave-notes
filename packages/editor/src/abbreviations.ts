import { abbreviationMatcher, abbreviationsOf, splitAbbreviations, type AbbreviationMatcher } from '@cave-notes/core-md/abbr';
import type { Text } from '@codemirror/state';

/** The abbreviations a page defines (`*[HTML]: …`), what finds them in its text, and the lines (from 1) that define them. */
export interface PageAbbreviations {
  matcher: AbbreviationMatcher | null;
  lines: ReadonlySet<number>;
}

const NONE: PageAbbreviations = { matcher: null, lines: new Set() };
const scans = new WeakMap<Text, PageAbbreviations>();

/** Read once per version of the document, however often its decorations are worked out. */
export function abbreviationsIn(doc: Text): PageAbbreviations {
  let hit = scans.get(doc);
  if (!hit) {
    const { terms, lines } = abbreviationsOf(doc.toString());
    hit = lines.length > 0 ? { matcher: abbreviationMatcher(terms), lines: new Set(lines.map((n) => n + 1)) } : NONE;
    scans.set(doc, hit);
  }
  return hit;
}

/**
 * Mark the abbreviations in text that is drawn outside the editor's own lines (a table's cells, embedded text): each gets an
 * `<abbr>` with its meaning. Marks from before are taken away first, so it can be done again when the meanings change.
 */
export function markAbbreviations(root: ParentNode & Node, matcher: AbbreviationMatcher | null): void {
  for (const old of Array.from(root.querySelectorAll('abbr.cm-abbr'))) {
    const parent = old.parentNode!;
    old.replaceWith(...Array.from(old.childNodes));
    parent.normalize();
  }
  if (!matcher) return;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: globalThis.Text[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement?.closest('code, pre, abbr, .cm-view-block')) texts.push(walk.currentNode as globalThis.Text);
  for (const t of texts) {
    const pieces = splitAbbreviations(t.data, matcher);
    if (pieces.every((p) => p.meaning === undefined)) continue;
    t.replaceWith(...pieces.map((p) => {
      if (p.meaning === undefined) return p.text;
      const el = document.createElement('abbr');
      el.className = 'cm-abbr';
      if (p.meaning) el.title = p.meaning;
      el.textContent = p.text;
      return el;
    }));
  }
}
