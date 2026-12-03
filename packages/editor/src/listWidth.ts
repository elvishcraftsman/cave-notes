import type { SyntaxNode } from '@lezer/common';

/** The width (in em) of a bullet's column in a drawn list. */
export const MARKER_WIDTH = 1.4;

/**
 * The width (in em) of the marker column of a list item as the editor draws it: as wide as a bullet's, or wider for a long
 * marker ("10.", "viii."). The items of a numbered list share the room of the longest marker, so their text lines up.
 */
export function markerWidth(item: SyntaxNode): number {
  const m = item.getChild('ListMark');
  let len = m ? m.to - m.from : 1;
  const isOrdered = item.parent?.name === 'OrderedList';
  if (isOrdered && item.parent) for (const sib of item.parent.getChildren('ListItem')) {
    const sm = sib.getChild('ListMark');
    if (sm) len = Math.max(len, sm.to - sm.from);
  }
  const t = item.getChild('Task')?.getChild('TaskMarker') ?? null;
  // a task item has its checkbox where other items have their bullet, so an unordered one has no marker column of its own
  return (isOrdered ? Math.max(MARKER_WIDTH, 0.5 * len + 0.4) : t ? 0 : MARKER_WIDTH) + (t ? 1.5 : 0);
}

/** How far (in em) the editor draws the text of the list items `node` is inside: 0 outside a list. */
export function listTextIndent(node: SyntaxNode): number {
  let x = 0;
  for (let p = node.parent; p; p = p.parent) if (p.name === 'ListItem') x += markerWidth(p);
  return x;
}
