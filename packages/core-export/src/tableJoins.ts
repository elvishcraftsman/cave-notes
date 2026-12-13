/**
 * Joined (merged) table cells, in a table written inside a `::: table` block:
 *
 *   ::: table
 *   | Region | 2025 | <   |
 *   | :--    | --:  | --: |
 *   | North  | 120  | 26  |
 *   | ^      | 80   | 18  |
 *   :::
 *
 * A cell holding only `<` is part of the cell to its left; one holding only `^` is part of the cell above. A place that
 * points at a place which itself points on belongs to the cell at the end of the chain. The places of one cell must make
 * a rectangle with the cell itself in its top left corner, and a cell is never partly in the header row and partly below it.
 * Outside a `::: table` block (and as `\<` or `\^` inside one) the two marks are ordinary text.
 *
 * The notation is that of Portable Markdown (PMD). The editor reads the same (the editor package's tableJoins.ts: keep the two alike).
 */

export type JoinMark = '<' | '^';

/** The join a cell's text asks for (`<` or `^` and nothing else), or null. */
export function joinMark(cell: string): JoinMark | null {
  const t = cell.trim();
  return t === '<' || t === '^' ? t : null;
}

/** A cell that shows `<` or `^` as text is written `\<` or `\^` in a `::: table` block. */
export const escapeJoinText = (text: string): string => (joinMark(text) && text.trim() === text ? `\\${text}` : text);
/** What a cell written `\<` or `\^` shows. */
export const unescapeJoinText = (text: string): string => (/^\s*\\[<^]\s*$/.test(text) ? text.trim().slice(1) : text);

export interface Joins {
  /** for every place, the place of the cell it belongs to ([row, column]; a cell's own place for a cell) */
  owner: Array<Array<[number, number]>>;
  /** for every place: [rows, columns] when a cell starts there, null when the place is part of another cell */
  span: Array<Array<[number, number] | null>>;
  /** the places whose `<` or `^` cannot join anything where they are, and so stand as cells of their own (showing the mark) */
  bad: boolean[][];
  /** whether any cell takes more than one place */
  any: boolean;
}

/**
 * Work out which places of a grid make up which cells. `grid` is every row, the header row(s) first; `headerRows` is how
 * many rows the header has. A join that breaks the rules makes no cell: its places stand alone, marked in `bad`.
 */
export function resolveJoins(grid: string[][], headerRows = 1): Joins {
  const rows = grid.length;
  const cols = Math.max(0, ...grid.map((r) => r.length));
  const at = (r: number, c: number): string => grid[r]?.[c] ?? '';
  const owner: Array<Array<[number, number]>> = [];
  const bad: boolean[][] = Array.from({ length: rows }, () => Array.from({ length: cols }, () => false));
  for (let r = 0; r < rows; r++) {
    owner.push([]);
    for (let c = 0; c < cols; c++) {
      const m = joinMark(at(r, c));
      let o: [number, number] = [r, c];
      if (m === '<') {
        if (c === 0) bad[r]![c] = true;
        else o = owner[r]![c - 1]!;
      } else if (m === '^') {
        // never in the first row, nor across the line between the header and the body
        if (r === 0 || r === headerRows) bad[r]![c] = true;
        else o = owner[r - 1]![c]!;
      }
      owner[r]!.push(o);
    }
  }
  // the places of each cell make a rectangle with the cell in its top left corner, or the cell's joins are undone
  const groups = new Map<string, Array<[number, number]>>();
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const [orow, ocol] = owner[r]![c]!;
    const k = `${orow},${ocol}`;
    let g = groups.get(k);
    if (!g) groups.set(k, (g = []));
    g.push([r, c]);
  }
  const span: Array<Array<[number, number] | null>> = Array.from({ length: rows }, () => Array.from({ length: cols }, () => null));
  let any = false;
  for (const [k, places] of groups) {
    const [orow, ocol] = k.split(',').map(Number) as [number, number];
    let maxR = orow;
    let maxC = ocol;
    let ok = true;
    for (const [r, c] of places) {
      if (r < orow || c < ocol) ok = false;
      maxR = Math.max(maxR, r);
      maxC = Math.max(maxC, c);
    }
    const h = maxR - orow + 1;
    const w = maxC - ocol + 1;
    if (ok && places.length === h * w && !(orow < headerRows && maxR >= headerRows)) {
      span[orow]![ocol] = [h, w];
      if (places.length > 1) any = true;
    } else {
      for (const [r, c] of places) {
        owner[r]![c] = [r, c];
        span[r]![c] = [1, 1];
        if (r !== orow || c !== ocol) bad[r]![c] = true;
      }
    }
  }
  return { owner, span, bad, any };
}

/** The marks that make the places of a rectangle (but its top left one) part of one cell: `<` along its first row and in every row after the first place, `^` down its first column. */
export function joinFill(r: number, c: number, r0: number, c0: number): JoinMark | null {
  if (r === r0 && c === c0) return null;
  return c === c0 ? '^' : '<';
}
