import { abbreviationsIn, markAbbreviations } from './abbreviations';
import { syntaxTree } from '@codemirror/language';
import { Facet, type EditorState, type Extension, type Text as DocText } from '@codemirror/state';
import { EditorView, WidgetType } from '@codemirror/view';
import { installFormatMenuStyles } from './theme';
import { knownHeight, rememberHeight } from './blockHeights';
import { frontmatterValue, inputKey, isInputExpr, writeAttribute } from './attrInputs';
import { embedHost } from './embeds';
import { drawExpression, findExpressions } from './expressions';
import { RIGHT_SINGLE, curlyQuoteFor, smartQuotesOn, straightApostrophesIn } from './smartQuotes';
import { nbspEllipses, typographyOn } from './dashes';
import { escapeJoinText, joinFill, joinMark, resolveJoins, unescapeJoinText, type Joins } from './tableJoins';
import { divLines } from './divs';

/**
 * Tables. A Markdown pipe table is drawn as a grid that can be edited in place: type in the cells, add, insert and delete
 * rows and columns from the grips along the top and left, drag a grip's edge to resize, and drag across cells (or click a
 * grip) to select several for copying into spreadsheet software. Every change is written straight back into the
 * Markdown as a plain pipe table, so nothing but the text is ever stored; sizes ride along in a one-line HTML comment
 * right under the table (`<!-- cave-table: cols=120,,200 rows=,48 -->`), which other Markdown renderers ignore.
 *
 * The table shows its raw text again while the text cursor is inside it (the "Edit as text" button, or arrowing into
 * it from the line above).
 *
 * In a `::: table` block cells can be joined (see tableJoins.ts): select several cells and choose Merge cells, or choose
 * Unmerge on a joined one. Merging the cells of a table that is not in such a block puts it in one.
 *
 * A `::: table` block can also hold a list table: a list of rows, each a list of cells, whose cells are Markdown of their own
 * (paragraphs, headings, lists), the first row being the header:
 *
 *   ::: table
 *   - - Region
 *     - Notes
 *   - - North
 *     - ### Summary
 *       Two paragraphs, a list…
 *   :::
 *
 * A pipe table becomes one when a cell is given more than a line of text (see `needsBlocks`). Rows and columns can have
 * their text run upwards (`vertical=r1,c2` in the size comment).
 */

export type Align = 'left' | 'center' | 'right' | null;

export interface TableModel {
  head: string[];
  align: Align[];
  /** body rows, every one as long as `head` */
  rows: string[][];
  /** width in px of each column, or null for automatic */
  widths: Array<number | null>;
  /** height in px of each row, the header row first (so one more than `rows`), or null for automatic */
  heights: Array<number | null>;
  /** the table is in a `::: table` block, where a cell of only `<` or `^` joins the cell before it or above it */
  joins?: boolean;
  /** written as a list table (always in a `::: table` block): each cell is Markdown of its own, of any number of lines */
  form?: 'list';
  /** the rows whose text runs upwards (the header row first); absent when there are none */
  vrows?: boolean[];
  /** the columns whose text runs upwards; absent when there are none */
  vcols?: boolean[];
}

/** Split one pipe-table row into trimmed cells (handles leading/trailing pipes and `\|`). */
export function splitRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (s[i] === '|') {
      cells.push(cur.trim());
      cur = '';
    } else cur += s[i];
  }
  cells.push(cur.trim());
  return cells;
}

export function parseTable(text: string): { head: string[]; align: Align[]; rows: string[][] } | null {
  const lines = text.split('\n').filter((l) => l.trim() !== '');
  if (lines.length < 2) return null;
  const delim = splitRow(lines[1]!);
  if (!delim.every((c) => /^:?-+:?$/.test(c))) return null;
  const align = delim.map<Align>((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : null));
  const head = splitRow(lines[0]!);
  while (align.length < head.length) align.push(null);
  const rows = lines.slice(2).map((l) => {
    const r = splitRow(l);
    while (r.length < head.length) r.push('');
    return r.slice(0, Math.max(head.length, 1));
  });
  return { head, align: align.slice(0, head.length), rows };
}

// ---------------------------------------------------------------- the size comment under a table

const META_RE = /^\s*<!--\s*cave-table:\s*(.*?)\s*-->\s*$/;

const list = (v: string | undefined): Array<number | null> =>
  (v ?? '').split(',').map((s) => {
    const n = Number(s);
    return s.trim() !== '' && Number.isFinite(n) && n > 0 ? Math.round(n) : null;
  });

export interface TableMeta {
  cols: Array<number | null>;
  rows: Array<number | null>;
  /** a list table's alignments (a pipe table's are in its delimiter row) */
  align: Align[];
  /** rows (the header row 0) and columns whose text runs upwards */
  vrows: boolean[];
  vcols: boolean[];
}

/** The settings in a `<!-- cave-table: ... -->` line, or null when the line is something else. */
export function parseTableMeta(line: string): TableMeta | null {
  const m = META_RE.exec(line);
  if (!m) return null;
  const get = (key: string): string | undefined => new RegExp(`(?:^|\\s)${key}=(\\S*)`).exec(m[1]!)?.[1];
  const vrows: boolean[] = [];
  const vcols: boolean[] = [];
  for (const part of (get('vertical') ?? '').split(',')) {
    const v = /^([rc])(\d{1,4})$/i.exec(part.trim());
    if (v && Number(v[2]) > 0) (v[1]!.toLowerCase() === 'r' ? vrows : vcols)[Number(v[2]) - 1] = true;
  }
  const a = get('align');
  const align = a ? a.split(',').map<Align>((x) => (x === 'left' || x === 'center' || x === 'right' ? x : null)) : [];
  return { cols: list(get('cols')), rows: list(get('rows')), align, vrows: Array.from(vrows, Boolean), vcols: Array.from(vcols, Boolean) };
}

const trimEnd = (xs: Array<number | null>): Array<number | null> => {
  const out = [...xs];
  while (out.length > 0 && out[out.length - 1] === null) out.pop();
  return out;
};

/** The size comment for a table's sizes (and a list table's alignments, and the rows and columns whose text runs upwards), or '' when there is nothing to say. */
export function tableMetaLine(m: Pick<TableModel, 'widths' | 'heights'> & Partial<Pick<TableModel, 'form' | 'align' | 'vrows' | 'vcols'>>): string {
  const cols = trimEnd(m.widths);
  const rows = trimEnd(m.heights);
  const parts: string[] = [];
  if (cols.length > 0) parts.push(`cols=${cols.map((n) => n ?? '').join(',')}`);
  if (rows.length > 0) parts.push(`rows=${rows.map((n) => n ?? '').join(',')}`);
  if (m.form === 'list' && m.align?.some(Boolean)) parts.push(`align=${m.align.map((a) => a ?? '').join(',').replace(/,+$/, '')}`);
  const vertical = [...(m.vrows ?? []).flatMap((v, i) => (v ? [`r${i + 1}`] : [])), ...(m.vcols ?? []).flatMap((v, i) => (v ? [`c${i + 1}`] : []))];
  if (vertical.length > 0) parts.push(`vertical=${vertical.join(',')}`);
  return parts.length > 0 ? `<!-- cave-table: ${parts.join(' ')} -->` : '';
}

// ---------------------------------------------------------------- list tables

const MARKER = /^[-*+](?:([ ]+)(.*))?$/;

/**
 * The cells of a list table: a list of rows (`- `), each a list of cells (`- ` again), every cell Markdown of its own whose
 * further lines are indented to its text. The first row is the header; short rows are filled with empty cells. Null when
 * the text is not one.
 */
export function parseListTable(text: string): { head: string[]; rows: string[][] } | null {
  const grid: string[][][] = [];
  let row: string[][] | null = null;
  let cell: string[] | null = null;
  let col = 4; // the column a cell's text starts at
  const start = (rest: string | undefined, spaces: string | undefined, at: number): void => {
    cell = [rest ?? ''];
    row!.push(cell);
    col = at + 1 + (rest ? Math.min(spaces!.length, 4) : 1);
  };
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\t/g, '    ');
    if (line.trim() === '') {
      (cell as string[] | null)?.push('');
      continue;
    }
    const lead = /^ */.exec(line)![0].length;
    if (lead === 0) {
      // a row: `- - first cell`, or `-` with the cells on the lines below
      const m = MARKER.exec(line);
      if (!m) return null;
      row = [];
      grid.push(row);
      cell = null;
      if (m[2]) {
        const n = MARKER.exec(m[2]);
        if (!n) return null;
        start(n[2], n[1], 1 + m[1]!.length);
      }
      continue;
    }
    if (!row) return null;
    const m = lead <= 3 ? MARKER.exec(line.slice(lead)) : null;
    if (m && lead < col) {
      start(m[2], m[1], lead);
      continue;
    }
    if (!cell) return null;
    (cell as string[]).push(line.slice(Math.min(lead, col)));
  }
  if (grid.length === 0) return null;
  const width = Math.max(1, ...grid.map((r) => r.length));
  const cells = grid.map((r) => Array.from({ length: width }, (_, k) => (r[k] ?? []).join('\n').replace(/^\n+|\n+$/g, '')));
  return { head: cells[0]!, rows: cells.slice(1) };
}

/** The Markdown of a list table (without the `::: table` fences around it). */
export function serializeListTable(m: Pick<TableModel, 'head' | 'rows'>): string {
  const out: string[] = [];
  for (const row of [m.head, ...m.rows]) {
    row.forEach((c, k) => {
      const lines = c.replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '').split('\n');
      const lead = k === 0 ? '- - ' : '  - ';
      out.push(lines[0] === '' ? lead.trimEnd() : lead + lines[0]);
      for (const l of lines.slice(1)) out.push(l.trim() === '' ? '' : `    ${l}`);
    });
  }
  return out.join('\n');
}

/** A line that starts a block of its own in Markdown: a heading, a list item, a quote, a fence, a table row. */
const BLOCK_LINE = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|[-*+][ \t]|\d{1,9}[.)][ \t]|>|```|~~~|\|)/;

/**
 * Whether a cell's text needs a list table: it has more than one line, and a blank line (paragraphs) or a line that starts
 * a block (a heading, a list, a quote, code). More lines of plain text fit in a pipe table, joined with `<br>`.
 */
export function needsBlocks(cell: string): boolean {
  if (!cell.includes('\n')) return false;
  const lines = cell.replace(/^\n+|\n+$/g, '').split('\n');
  return lines.length > 1 && lines.some((l) => l.trim() === '' || BLOCK_LINE.test(l));
}

/** Whether any cell of a table needs a list table. */
export const tableNeedsBlocks = (m: Pick<TableModel, 'head' | 'rows'>): boolean => [m.head, ...m.rows].some((r) => r.some(needsBlocks));

/** A one-line cell of a pipe table escaped so it still reads as text in a list table (`1. Intro`, `# 5`, `- x`, `> y`). */
const escapeBlockStart = (c: string): string =>
  c.replace(/^(\s*)(#{1,6}(?=\s|$)|[-*+](?=\s|$)|>|`{3}|~{3})/, '$1\\$2').replace(/^(\s*\d{1,9})([.)])(?=\s|$)/, '$1\\$2');

/** Write a table as a list table from now on (its cells can then hold any Markdown). */
export function toListForm(m: TableModel): void {
  if (m.form === 'list') return;
  enableJoins(m);
  // a cell of text keeps reading as it did: its line breaks stay `<br>`, and a start like `1.` or `#` stays text
  for (const row of [m.head, ...m.rows]) row.forEach((c, i) => {
    if (!needsBlocks(c)) row[i] = escapeBlockStart(c.replace(/\n/g, '<br>'));
  });
  m.form = 'list';
}

/** Write a list table as a pipe table again (only when no cell needs more than a line of text: see `needsBlocks`). */
export function toPipeForm(m: TableModel): boolean {
  if (m.form !== 'list' || tableNeedsBlocks(m)) return false;
  delete m.form;
  return true;
}

// ---- rows and columns whose text runs upwards

/** Put an entry in (or take one out of) a list of flags that may be absent. */
function spliceFlags(m: TableModel, key: 'vrows' | 'vcols', at: number, remove: number, add = 0): void {
  const a = m[key];
  if (!a) return;
  while (a.length < at) a.push(false);
  a.splice(at, remove, ...Array.from({ length: add }, () => false));
  if (!a.some(Boolean)) delete m[key];
}

/** Whether the text of the cell at a place runs upwards (its row or its column is set so). */
export const isVertical = (m: Pick<TableModel, 'vrows' | 'vcols'>, r: number, c: number): boolean => !!m.vrows?.[r] || !!m.vcols?.[c];

/** Turn upward text on or off for a row (grid row, the header 0) or a column. */
export function toggleVertical(m: TableModel, kind: 'row' | 'col', i: number): void {
  const key = kind === 'row' ? 'vrows' : 'vcols';
  const n = kind === 'row' ? m.rows.length + 1 : m.head.length;
  const a = m[key] ?? Array.from({ length: n }, () => false);
  while (a.length < n) a.push(false);
  a[i] = !a[i];
  if (a.some(Boolean)) m[key] = a;
  else delete m[key];
}

/** Whether a table's text is a list table (it starts with a list item) rather than a pipe table. */
export const isListTableText = (text: string): boolean => /^[ \t]*[-*+](?:[ \t]|$)/.test(text.split('\n').find((l) => l.trim() !== '') ?? '');

/** Read a table from its text, with the size comment on its last line if there is one. A list table is always in a `::: table` block. */
export function readTable(text: string, joins = false): TableModel | null {
  const lines = text.split('\n');
  while (lines.length > 0 && lines[lines.length - 1]!.trim() === '') lines.pop();
  let meta: ReturnType<typeof parseTableMeta> = null;
  if (lines.length > 0 && META_RE.test(lines[lines.length - 1]!)) meta = parseTableMeta(lines.pop()!);
  const list = isListTableText(lines.join('\n'));
  const parsed = list ? parseListTable(lines.join('\n')) : parseTable(lines.join('\n'));
  if (!parsed) return null;
  const t: { head: string[]; rows: string[][]; align: Align[] } = 'align' in parsed ? (parsed as { head: string[]; rows: string[][]; align: Align[] }) : { ...parsed, align: parsed.head.map((_, i) => meta?.align[i] ?? null) };
  const widths = t.head.map((_, i) => meta?.cols[i] ?? null);
  const heights = [null, ...t.rows.map(() => null)].map((_, i) => meta?.rows[i] ?? null);
  const flags = (v: boolean[] | undefined, n: number): boolean[] | undefined => (v?.some(Boolean) ? Array.from({ length: n }, (_, i) => !!v[i]) : undefined);
  const vrows = flags(meta?.vrows, t.rows.length + 1);
  const vcols = flags(meta?.vcols, t.head.length);
  return { ...t, widths, heights, ...(joins || list ? { joins: true } : {}), ...(list ? { form: 'list' as const } : {}), ...(vrows ? { vrows } : {}), ...(vcols ? { vcols } : {}) };
}

/** The joined cells of a table (none when it is not in a `::: table` block). */
export function tableJoins(m: Pick<TableModel, 'head' | 'rows' | 'joins'>): Joins {
  return resolveJoins(m.joins ? [m.head, ...m.rows] : [m.head, ...m.rows].map((r) => r.map(() => '')));
}

/**
 * The cells of a table as they read: a place that is part of another cell is empty, and in a `::: table` block a cell
 * written `\<` or `\^` is just that mark. Rows as in the grid: the header first.
 */
export function readCells(m: Pick<TableModel, 'head' | 'rows' | 'joins'>): string[][] {
  const grid = [m.head, ...m.rows];
  if (!m.joins) return grid.map((r) => [...r]);
  const j = tableJoins(m);
  return grid.map((r, i) => r.map((c, k) => (j.span[i]?.[k] === null ? '' : j.bad[i]?.[k] ? c : unescapeJoinText(c))));
}

/** Merge a block of cells into one (rows and columns of the grid, the header row 0), keeping all their text. */
export function mergeCells(m: TableModel, r0: number, c0: number, r1: number, c1: number): void {
  enableJoins(m);
  const shown = readCells(m);
  const texts: string[] = [];
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if ((shown[r]?.[c] ?? '').trim() !== '') texts.push(shown[r]![c]!.trim());
  const set = (r: number, c: number, v: string): void => {
    const row = r === 0 ? m.head : m.rows[r - 1];
    if (row) row[c] = v;
  };
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) set(r, c, joinFill(r, c, r0, c0) ?? escapeJoinText(texts.join(' ')));
}

/** Undo the joins of the cell that starts at a place: every place it took becomes an empty cell of its own. */
export function unmergeCell(m: TableModel, r: number, c: number): void {
  const s = tableJoins(m).span[r]?.[c];
  if (!s) return;
  for (let i = r; i < r + s[0]; i++) for (let k = c; k < c + s[1]; k++) {
    if (i === r && k === c) continue;
    const row = i === 0 ? m.head : m.rows[i - 1];
    if (row) row[k] = '';
  }
}

// ---- changing the shape of a table whose cells may be joined

const rowOf = (m: TableModel, r: number): string[] | undefined => (r === 0 ? m.head : m.rows[r - 1]);

/** Insert an empty body row so that it is grid row `at` (1 or more); a cell that goes across the gap grows by the row. */
export function insertRowIn(m: TableModel, at: number): void {
  const n = m.rows.length + 1;
  const i = Math.max(1, Math.min(at, n));
  const j = m.joins && i < n ? tableJoins(m) : null;
  const row = m.head.map((_, c) => (j && j.span[i]![c] === null && j.owner[i]![c]![0] < i ? (joinMark(rowOf(m, i)![c]!) ?? '') : ''));
  m.rows.splice(i - 1, 0, row);
  m.heights.splice(i, 0, null);
  spliceFlags(m, 'vrows', i, 0, 1);
}

/** Delete body row `r` (grid row, 1 or more); the text of a cell that starts in it and goes on below moves down a row. */
export function deleteRowIn(m: TableModel, r: number): void {
  if (r < 1 || r > m.rows.length) return;
  if (m.joins) {
    const j = tableJoins(m);
    const next = rowOf(m, r + 1);
    m.head.forEach((_, c) => {
      const s = j.span[r]![c];
      if (!s || s[0] < 2 || !next) return;
      next[c] = rowOf(m, r)![c]!;
      for (let k = 1; k < s[1]; k++) next[c + k] = '<';
    });
  }
  m.rows.splice(r - 1, 1);
  m.heights.splice(r, 1);
  spliceFlags(m, 'vrows', r, 1);
}

/** Insert a column so that it is column `at`; a cell that goes across the gap grows by the column. */
export function insertColIn(m: TableModel, at: number): void {
  const n = m.head.length;
  const i = Math.max(0, Math.min(at, n));
  const j = m.joins && i < n ? tableJoins(m) : null;
  const grows = (r: number): string | null => (j && j.span[r]![i] === null && j.owner[r]![i]![1] < i ? joinMark(rowOf(m, r)![i]!) : null);
  m.head.splice(i, 0, grows(0) ?? `Column ${n + 1}`);
  m.align.splice(i, 0, null);
  m.widths.splice(i, 0, null);
  m.rows.forEach((row, k) => row.splice(i, 0, grows(k + 1) ?? ''));
  spliceFlags(m, 'vcols', i, 0, 1);
}

/** Delete column `c` (never the last one); the text of a cell that starts in it and goes on to the right moves right a column. */
export function deleteColIn(m: TableModel, c: number): void {
  if (m.head.length < 2 || c < 0 || c >= m.head.length) return;
  if (m.joins) {
    const j = tableJoins(m);
    for (let r = 0; r <= m.rows.length; r++) {
      const s = j.span[r]![c];
      if (!s || s[1] < 2) continue;
      rowOf(m, r)![c + 1] = rowOf(m, r)![c]!;
      for (let k = 1; k < s[0]; k++) rowOf(m, r + k)![c + 1] = '^';
    }
  }
  m.head.splice(c, 1);
  m.align.splice(c, 1);
  m.widths.splice(c, 1);
  for (const row of m.rows) row.splice(c, 1);
  spliceFlags(m, 'vcols', c, 1);
}

/** Whether a cell taking several rows (or, for columns, several columns) touches any of the rows (columns) from `a` to `b`. */
function joinedAcross(m: TableModel, kind: 'row' | 'col', a: number, b: number): boolean {
  if (!m.joins) return false;
  const j = tableJoins(m);
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return j.span.some((row, r) => row.some((s, c) => {
    if (!s || (kind === 'row' ? s[0] : s[1]) < 2) return false;
    const start = kind === 'row' ? r : c;
    const end = start + (kind === 'row' ? s[0] : s[1]) - 1;
    return end >= lo && start <= hi;
  }));
}

/** Whether a body row can be moved from grid row `from` to `to` without tearing a cell that takes several rows. */
export const canMoveRow = (m: TableModel, from: number, to: number): boolean => !joinedAcross(m, 'row', from, to);
/** Whether a column can be moved from `from` to `to` without tearing a cell that takes several columns. */
export const canMoveCol = (m: TableModel, from: number, to: number): boolean => !joinedAcross(m, 'col', from, to);
/** Whether the body rows can be sorted: not while a cell takes several of them. */
export const canSortRows = (m: TableModel): boolean => !joinedAcross(m, 'row', 1, m.rows.length);

/** Put a table in a `::: table` block's way of reading: a cell that holds only `<` or `^` as text is written escaped. */
export function enableJoins(m: TableModel): void {
  if (m.joins) return;
  m.joins = true;
  for (const row of [m.head, ...m.rows]) row.forEach((c, i) => (row[i] = escapeJoinText(c.trim())));
}

const esc = (c: string): string => c.replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');

/**
 * The Markdown for a table: padded so the raw text lines up, with the size comment under it when sizes are set. A list
 * table is written as its list (without the `::: table` fences around it).
 */
export function serializeTable(m: TableModel): string {
  if (m.form === 'list') {
    const meta = tableMetaLine(m);
    return serializeListTable(m) + (meta ? `\n${meta}` : '');
  }
  const n = m.head.length;
  const w = Array.from({ length: n }, (_, c) => Math.max(3, Math.min(30, esc(m.head[c] ?? '').length), ...m.rows.map((r) => Math.min(30, esc(r[c] ?? '').length))));
  const row = (cells: string[]): string => `| ${cells.map((c, i) => esc(c).padEnd(w[i]!)).join(' | ')} |`;
  const delim = `| ${m.align.slice(0, n).map((a, i) => {
    const k = w[i]!;
    return a === 'center' ? `:${'-'.repeat(k - 2)}:` : a === 'right' ? `${'-'.repeat(k - 1)}:` : a === 'left' ? `:${'-'.repeat(k - 1)}` : '-'.repeat(k);
  }).join(' | ')} |`;
  const meta = tableMetaLine(m);
  return [row(m.head), delim, ...m.rows.map(row), ...(meta ? [meta] : [])].join('\n');
}

/** `rows` columns wide and as many rows tall (header included): the table "Insert table" adds. */
export function blankTable(columns = 2, rows = 2): TableModel {
  return {
    head: Array.from({ length: columns }, (_, i) => `Column ${i + 1}`),
    align: Array.from({ length: columns }, () => null),
    rows: Array.from({ length: Math.max(0, rows - 1) }, () => Array.from({ length: columns }, () => '')),
    widths: Array.from({ length: columns }, () => null),
    heights: Array.from({ length: Math.max(1, rows) }, () => null),
  };
}

// ---------------------------------------------------------------- where a table is in the page

/** The end of a table's text: after its size comment when the line right below it is one. */
export function tableEnd(state: EditorState, to: number): number {
  const line = state.doc.lineAt(to);
  if (line.number >= state.doc.lines) return to;
  const next = state.doc.line(line.number + 1);
  return META_RE.test(next.text) ? next.to : to;
}

/** A list table in the page: its text (the list and its size comment), the fences round it, and the indent of its lines. */
export interface ListTableRange {
  /** where the list starts (after the indent of its first line) */
  from: number;
  /** the end of its last line (the size comment's, when it has one) */
  to: number;
  /** the start of the opening fence's line and the end of the closing fence's */
  outerFrom: number;
  outerTo: number;
  indent: string;
  /** the text with the indent of its lines taken off */
  text: string;
}

const listTableCache = new WeakMap<DocText, ListTableRange[]>();

/** Lines with up to `indent` of their leading blank space taken off. */
const dedent = (text: string, indent: number): string => text.split('\n').map((l) => l.replace(new RegExp(`^[ \\t]{0,${indent}}`), '')).join('\n');

/** The list tables of a page: `::: table` blocks that hold a list of rows (and maybe a size comment) and nothing else. */
export function listTables(state: EditorState): ListTableRange[] {
  const doc = state.doc;
  const cached = listTableCache.get(doc);
  if (cached) return cached;
  const out: ListTableRange[] = [];
  const lines = divLines(state);
  for (let k = 0; k < lines.length; k++) {
    const open = lines[k]!;
    if (open.kind !== 'open' || !open.opens?.includes('table')) continue;
    let close = 0;
    let nested = false;
    for (let q = k + 1; q < lines.length; q++) {
      const d = lines[q]!;
      if (d.kind === 'open') nested = true;
      if (d.kind === 'close' && d.depth - (d.closes ?? 1) < open.depth) {
        close = d.line;
        break;
      }
    }
    if (!close || nested || close <= open.line + 1) continue;
    let first = 0;
    let last = 0;
    for (let n = open.line + 1; n < close; n++) {
      if (doc.line(n).text.trim() === '') continue;
      if (!first) first = n;
      last = n;
    }
    if (!first) continue;
    const firstLine = doc.line(first);
    const indent = /^[ \t]*/.exec(firstLine.text)![0];
    const from = firstLine.from + indent.length;
    const to = doc.line(last).to;
    const text = dedent(doc.sliceString(from, to), indent.length);
    if (!isListTableText(text) || !readTable(text, true)) continue;
    out.push({ from, to, outerFrom: doc.line(open.line).from, outerTo: doc.line(close).to, indent, text });
  }
  listTableCache.set(doc, out);
  return out;
}

/** The list table whose text holds a position, or null. */
export function listTableAt(state: EditorState, pos: number): ListTableRange | null {
  return listTables(state).find((t) => pos >= t.from && pos <= t.to) ?? null;
}

/** The pipe table at a position (its text, and its size comment too), or null. */
export function tableAt(state: EditorState, pos: number): { from: number; to: number } | null {
  for (let n = syntaxTree(state).resolveInner(Math.min(pos, state.doc.length), 1); n; n = n.parent as typeof n) {
    if (n.name === 'Table') return { from: n.from, to: tableEnd(state, n.to) };
    if (!n.parent) break;
  }
  return null;
}

// ---------------------------------------------------------------- copying cells out (and in)

/** A cell's text as a spreadsheet should see it: the Markdown marks of its content taken away. */
export function plainCell(md: string): string {
  return md
    .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2')
    .replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1$2')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/<br\s*\/?>/gi, '\n');
}

// ---- sorting and exporting

export type TableExportFormat = 'csv' | 'xlsx' | 'ods';
/** What the app does with a table the person asked to export (the cells are plain text). */
export type TableExportHandler = (format: TableExportFormat, table: { head: string[]; align: Align[]; rows: string[][] }) => void;
/** Where the app says how a table is exported; without it the table menu has no export entries. */
export const tableExportHost = Facet.define<TableExportHandler, TableExportHandler | null>({ combine: (v) => v[0] ?? null });

const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** The number a cell says (`1,200`, `$3.50`, `(12)`, `12%`), or null: a code such as `02134` is not one. */
function sortNumber(text: string): number | null {
  let s = text.trim();
  let negative = false;
  const paren = /^\((.*)\)$/.exec(s);
  if (paren) {
    s = paren[1]!.trim();
    negative = true;
  }
  if (!/^[-+\u2212]?[$\u20AC\u00A3\u00A5]?\s*[-+\u2212]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s*%?$/.test(s)) return null;
  const digits = s.replace(/[%\s$\u20AC\u00A3\u00A5,]/g, '').replace(/\u2212/g, '-');
  if (/^[-+]?0\d/.test(digits)) return null;
  const n = Number(digits);
  return Number.isFinite(n) ? (negative ? -n : n) / (s.endsWith('%') ? 100 : 1) : null;
}
/** The day a cell says (`2026-03-04`, `4 Mar 2026`, `March 4, 2026`) as a number that orders by time, or null. */
function sortDate(text: string): number | null {
  const s = text.trim();
  let r: RegExpExecArray | null;
  let y: number, m: number, d: number;
  if ((r = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(s))) [y, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else if ((r = /^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/.exec(s)) && MONTH_NAMES.includes(r[2]!.slice(0, 3).toLowerCase())) [y, m, d] = [Number(r[3]), MONTH_NAMES.indexOf(r[2]!.slice(0, 3).toLowerCase()) + 1, Number(r[1])];
  else if ((r = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(s)) && MONTH_NAMES.includes(r[1]!.slice(0, 3).toLowerCase())) [y, m, d] = [Number(r[3]), MONTH_NAMES.indexOf(r[1]!.slice(0, 3).toLowerCase()) + 1, Number(r[2])];
  else return null;
  return Date.UTC(y, m - 1, d) + (r && r[4] !== undefined && /^\d{4}-/.test(s) ? (Number(r[4]) * 60 + Number(r[5])) * 60000 : 0);
}

/**
 * The order the body rows take when the table is sorted by one column: numbers by value, dates by time, anything else as
 * text (digits inside words in their natural order, letters without regard to case or accents). A column counts as numbers
 * or dates only when every filled cell is one. Empty cells go last whichever way it is sorted, and rows that tie stay as
 * they were. Returns the old index of each row, in the new order.
 */
export function sortedRowOrder(rows: string[][], col: number, dir: 'asc' | 'desc'): number[] {
  const texts = rows.map((r) => plainCell(r[col] ?? '').trim());
  const filled = texts.filter((t) => t !== '');
  const numbers = filled.length > 0 && filled.every((t) => sortNumber(t) !== null) ? texts.map((t) => (t === '' ? null : sortNumber(t))) : null;
  const dates = !numbers && filled.length > 0 && filled.every((t) => sortDate(t) !== null) ? texts.map((t) => (t === '' ? null : sortDate(t))) : null;
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const sign = dir === 'asc' ? 1 : -1;
  return texts
    .map((t, i) => i)
    .sort((a, b) => {
      const ea = texts[a] === '';
      const eb = texts[b] === '';
      if (ea || eb) return ea === eb ? a - b : ea ? 1 : -1;
      const keyA = (numbers ?? dates)?.[a];
      const keyB = (numbers ?? dates)?.[b];
      const c = keyA != null && keyB != null ? keyA - keyB : collator.compare(texts[a]!, texts[b]!);
      return c !== 0 ? sign * c : a - b;
    });
}

/** Sort a table's body rows by a column (the header stays first); the heights of the rows go with their rows. */
/** Move a body row (grid row `from`, 1 or more: the header stays first) so that it ends up as grid row `to`. */
export function moveRowIn(m: TableModel, from: number, to: number): void {
  const last = m.rows.length;
  if (from < 1 || from > last || to < 1 || to > last || from === to) return;
  const [row] = m.rows.splice(from - 1, 1);
  m.rows.splice(to - 1, 0, row!);
  const [h] = m.heights.splice(from, 1);
  m.heights.splice(to, 0, h ?? null);
  if (m.vrows) {
    const [v] = m.vrows.splice(from, 1);
    m.vrows.splice(to, 0, !!v);
  }
}

/** Move a column so that it ends up as column `to`, with its width, alignment and header. */
export function moveColIn(m: TableModel, from: number, to: number): void {
  const n = m.head.length;
  if (from < 0 || from >= n || to < 0 || to >= n || from === to) return;
  const shift = <T,>(a: T[]): void => {
    const [x] = a.splice(from, 1);
    a.splice(to, 0, x as T);
  };
  shift(m.head);
  shift(m.align);
  shift(m.widths);
  for (const row of m.rows) shift(row);
  if (m.vcols) {
    while (m.vcols.length < n) m.vcols.push(false);
    shift(m.vcols);
  }
}

/** Where a dragged row or column ends up when it is dropped into the gap before item `gap` (0 to n): its index afterwards. */
export function dropIndex(from: number, gap: number): number {
  return gap > from ? gap - 1 : gap;
}

export function sortTable(m: TableModel, col: number, dir: 'asc' | 'desc'): void {
  // a place that is part of the cell before it sorts as an empty cell
  const order = sortedRowOrder(m.joins ? readCells(m).slice(1) : m.rows, col, dir);
  const rows = order.map((i) => m.rows[i]!);
  const heights = order.map((i) => m.heights[i + 1] ?? null);
  const vertical = m.vrows ? order.map((i) => !!m.vrows![i + 1]) : null;
  m.rows.splice(0, m.rows.length, ...rows);
  for (let i = 0; i < heights.length; i++) m.heights[i + 1] = heights[i]!;
  if (vertical) for (let i = 0; i < vertical.length; i++) m.vrows![i + 1] = vertical[i]!;
}

/** Tab-separated text for cells, the way spreadsheets write it (a cell with a tab, a newline or a quote is quoted). */
export function cellsToTsv(cells: string[][]): string {
  const one = (c: string): string => {
    const t = plainCell(c);
    return /[\t\n"]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return cells.map((r) => r.map(one).join('\t')).join('\n');
}

const escHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** An HTML table for cells, which Excel, LibreOffice and Google Sheets paste as separate cells. */
export function cellsToHtml(cells: string[][], headerRow = false): string {
  const rows = cells.map((r, i) => `<tr>${r.map((c) => `<${headerRow && i === 0 ? 'th' : 'td'}>${escHtml(plainCell(c)).replace(/\n/g, '<br>')}</${headerRow && i === 0 ? 'th' : 'td'}>`).join('')}</tr>`);
  return `<table>${rows.join('')}</table>`;
}

/** Cells out of text copied from a spreadsheet (tabs between cells, newlines between rows, quoted cells allowed). */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let quoted = false;
  const src = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"' && cur === '') quoted = true;
    else if (ch === '\t') {
      row.push(cur);
      cur = '';
    } else if (ch === '\n') {
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
    } else cur += ch;
  }
  if (cur !== '' || row.length > 0) {
    row.push(cur);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => c.replace(/\n/g, '<br>')));
}

/** Cells out of copied HTML that holds a table, or null. */
export function parseHtmlTable(html: string): string[][] | null {
  if (!/<table[\s>]/i.test(html) || typeof DOMParser === 'undefined') return null;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const t = doc.querySelector('table');
  if (!t) return null;
  const rows = [...t.querySelectorAll('tr')].map((tr) => [...tr.querySelectorAll('th,td')].map((c) => (c.textContent ?? '').replace(/\s+/g, ' ').trim()));
  return rows.length > 0 ? rows : null;
}

/** The cells to paste from a clipboard: a table in its HTML, else tab-separated text. */
export function clipboardCells(html: string, text: string): string[][] {
  // a table copied as its code (pipes) comes in as a table, not as one column of lines
  const md = text.split('\n').filter((l) => !META_RE.test(l)).join('\n').trim();
  const parsed = /^\s*\|.*\|\s*\n\s*\|?[\s:|-]*-[\s:|-]*\|?\s*(\n|$)/.test(md) ? parseTable(md) : null;
  if (parsed) return [parsed.head, ...parsed.rows];
  return parseHtmlTable(html) ?? parseTsv(text);
}

// ---------------------------------------------------------------- commands

/** What to focus once a table has been drawn again after a change (a table is rebuilt when its shape changes). */
let pending: { view: EditorView; from: number; row: number; col: number } | null = null;

/** Insert a 2 × 2 table (a header row and one more) on a line of its own after the cursor, and put the cursor in its first cell. */
export function insertTable(view: EditorView): boolean {
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  const text = serializeTable(blankTable(2, 2));
  const blank = line.text.trim() === '';
  const from = blank ? line.from : line.to;
  const insert = (blank ? '' : '\n\n') + text + '\n\n';
  const start = from + (blank ? 0 : 2);
  // the cursor goes on the blank line after the table, which keeps the grid drawn (the cursor inside would show the text)
  view.dispatch({ changes: { from, to: blank ? line.to : from, insert }, selection: { anchor: start + text.length + 1 }, scrollIntoView: true, userEvent: 'input.table' });
  pending = { view, from: start, row: 0, col: 0 };
  focusPending(view);
  return true;
}

function focusPending(view: EditorView): void {
  const want = pending;
  if (!want || want.view !== view) return;
  requestAnimationFrame(() => {
    if (pending !== want) return;
    for (const wrap of view.dom.querySelectorAll<HTMLElement>('.cm-table-wrap')) {
      let at = -1;
      try {
        at = view.posAtDOM(wrap);
      } catch {
        continue;
      }
      if (at !== want.from) continue;
      const cell = wrap.querySelector<HTMLElement>(`[data-r="${want.row}"][data-c="${want.col}"]`);
      if (cell) {
        pending = null;
        cell.focus();
      }
      return;
    }
  });
}

// ---------------------------------------------------------------- inline rendering of a cell

/** Simple inline rendering for cells: `code`, **bold**, *italic*, [[wikilinks]], line breaks (`<br>`); everything else is text. */
export function renderInline(parent: HTMLElement, text: string): void {
  const re = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*|\[\[([^\]]+)\]\]|<br\s*\/?>|\n/gi;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) parent.append(text.slice(last, m.index));
    last = m.index + m[0].length;
    if (!m[1] && !m[2] && !m[3] && !m[4]) {
      parent.append(document.createElement('br'));
      continue;
    }
    const el = document.createElement(m[1] ? 'code' : m[2] ? 'strong' : m[3] ? 'em' : 'span');
    if (m[4]) el.className = 'cm-wikilink';
    el.textContent = m[1] ?? m[2] ?? m[3] ?? (m[4] ?? '').split('|').pop() ?? '';
    parent.append(el);
  }
  if (last < text.length) parent.append(text.slice(last));
}

const LIST_ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])([ \t]+|$)(.*)$/;

/**
 * The Markdown of a list table's cell drawn as blocks: paragraphs, headings, bulleted and numbered lists, quotes and code.
 * `inline` draws the text of each (with its bold, links, expressions). Lines of a paragraph are joined as Markdown joins
 * them; a line ending in `\` or two spaces, or a `<br>`, breaks the line.
 */
export function renderCellBlocks(parent: HTMLElement, md: string, inline: (el: HTMLElement, text: string) => void): void {
  const lines = md.split('\n');
  const para: string[] = [];
  const add = (tag: string, cls: string): HTMLElement => {
    const el = document.createElement(tag);
    el.className = cls;
    parent.append(el);
    return el;
  };
  const flush = (): void => {
    if (para.length === 0) return;
    const text = para.map((l, k) => (k < para.length - 1 && /(\\| {2,})$/.test(l) ? `${l.replace(/(\\| +)$/, '').trim()}<br>` : k < para.length - 1 ? `${l.trim()} ` : l.trim())).join('');
    inline(add('div', 'cm-cell-p'), text);
    para.length = 0;
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (line.trim() === '') {
      flush();
      i++;
      continue;
    }
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      flush();
      const body: string[] = [];
      for (i++; i < lines.length && !lines[i]!.trimStart().startsWith(fence[1]!); i++) body.push(lines[i]!);
      i++;
      add('pre', 'cm-cell-code').textContent = body.join('\n');
      continue;
    }
    const h = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/.exec(line);
    if (h) {
      flush();
      inline(add('div', `cm-cell-h cm-cell-h${h[1]!.length}`), h[2] ?? '');
      i++;
      continue;
    }
    if (/^ {0,3}>/.test(line)) {
      flush();
      const inner: string[] = [];
      for (; i < lines.length && /^ {0,3}>/.test(lines[i]!); i++) inner.push(lines[i]!.replace(/^ {0,3}> ?/, ''));
      renderCellBlocks(add('blockquote', 'cm-cell-quote'), inner.join('\n'), inline);
      continue;
    }
    const first = LIST_ITEM.exec(line);
    if (first && (first[4] !== '' || para.length === 0)) {
      flush();
      const ordered = /\d/.test(first[2]!);
      const list = add(ordered ? 'ol' : 'ul', 'cm-cell-list');
      if (ordered && Number.parseInt(first[2]!, 10) !== 1) list.setAttribute('start', String(Number.parseInt(first[2]!, 10)));
      let item: string[] | null = null;
      let col = 0;
      const items: string[][] = [];
      for (; i < lines.length; i++) {
        const l = lines[i]!;
        const m = LIST_ITEM.exec(l);
        if (m && /\d/.test(m[2]!) === ordered && m[1]!.length < (item ? col : 4)) {
          item = [m[4]!];
          items.push(item);
          col = m[1]!.length + m[2]!.length + Math.max(1, Math.min(m[3]!.length, 4));
          continue;
        }
        if (l.trim() === '') {
          // a blank line goes on with the item only when what follows is indented into it (or is another item)
          const next = lines.slice(i + 1).find((x) => x.trim() !== '');
          const nm = next !== undefined ? LIST_ITEM.exec(next) : null;
          if (next !== undefined && (/^ */.exec(next)![0].length >= col || (nm && /\d/.test(nm[2]!) === ordered && nm[1]!.length < col))) {
            item!.push('');
            continue;
          }
          break;
        }
        const lead = /^ */.exec(l)![0].length;
        if (lead >= col) item!.push(l.slice(col));
        else if (m || BLOCK_LINE.test(l)) break;
        else item!.push(l.trim()); // a lazy line: more of the item's paragraph
      }
      for (const it of items) renderCellBlocks(list.appendChild(document.createElement('li')), it.join('\n'), inline);
      continue;
    }
    para.push(line);
    i++;
  }
  flush();
}

// ---------------------------------------------------------------- the editable grid

/** Is this a cell of the header row (which stays text: an input there would have no row to belong to)? */
const r0 = (td: HTMLElement): boolean => td.dataset.r === '0';

interface Rect { r0: number; c0: number; r1: number; c1: number }

const editors = new WeakMap<HTMLElement, TableEditor>();

const MIN_COL = 40;
const MIN_ROW = 24;

/** One table drawn as a grid. Row 0 of the grid is the header; body row i is grid row i + 1. */
class TableEditor {
  readonly dom: HTMLElement;
  private table!: HTMLTableElement;
  private cols!: HTMLElement[];
  private sel: Rect | null = null;
  /** the cell that selecting several cells started from */
  private anchor: { r: number; c: number } = { r: 0, c: 0 };
  /** the shape changed: the grid must be drawn again from the text */
  structural = false;
  private menu: HTMLElement | null = null;
  private closeMenu: (() => void) | null = null;
  /** watches for calculated values arriving in cells */
  private valueWatch: MutationObserver | null = null;
  /** which places make up which cells (worked out each time the grid is drawn) */
  private j!: Joins;
  /** the table was in a `::: table` block when it was drawn (else one is put round it once a cell is merged) */
  private readonly fenced: boolean;
  /** the table was a list table when it was drawn (where its text is in the page is found accordingly) */
  private readonly drawnAsList: boolean;
  private mergeBtn!: HTMLButtonElement;
  private unmergeBtn!: HTMLButtonElement;

  constructor(public view: EditorView, readonly model: TableModel) {
    this.fenced = !!model.joins;
    this.drawnAsList = model.form === 'list';
    this.dom = document.createElement('div');
    this.dom.className = 'cm-table-wrap';
    this.dom.tabIndex = -1;
    editors.set(this.dom, this);
    this.build();
    this.fitWordsSoon();
    // calculated values (`${…}`) arrive after the grid is drawn: fit the columns to them again, so a number is never broken
    if (typeof MutationObserver !== 'undefined') {
      this.valueWatch = new MutationObserver((records) => {
        const isValue = (n: Node): boolean => (n instanceof Element ? n : n.parentElement)?.closest('.cm-expression') != null;
        if (records.some((r) => isValue(r.target))) this.fitWordsSoon();
      });
      this.valueWatch.observe(this.dom, { childList: true, characterData: true, subtree: true });
    }
    this.dom.addEventListener('keydown', (e) => this.onWrapKey(e));
    this.dom.addEventListener('copy', (e) => this.onCopy(e, false));
    this.dom.addEventListener('cut', (e) => this.onCopy(e, true));
    this.dom.addEventListener('paste', (e) => this.onPaste(e));
    this.dom.addEventListener('focusout', (e) => {
      const to = e.relatedTarget as Node | null;
      if (this.guard || (to && (this.dom.contains(to) || this.menu?.contains(to)))) return;
      this.clearSelection();
    });
    this.dom.addEventListener('selectstart', (e) => {
      if (this.ranging) e.preventDefault();
    });
    focusPending(view);
  }

  /** the text this grid would write */
  text(): string {
    return serializeTable(this.model);
  }

  /** the table's text to copy elsewhere: a list table with its `::: table` fences, so it is a table wherever it is pasted */
  copyText(): string {
    return this.model.form === 'list' ? `::: table\n${this.text()}\n:::` : this.text();
  }

  // ---- drawing

  private get nCols(): number {
    return this.model.head.length;
  }
  private get nRows(): number {
    return this.model.rows.length + 1;
  }
  private value(r: number, c: number): string {
    return (r === 0 ? this.model.head[c] : this.model.rows[r - 1]?.[c]) ?? '';
  }
  private setValue(r: number, c: number, v: string): void {
    if (r === 0) this.model.head[c] = v;
    else if (this.model.rows[r - 1]) this.model.rows[r - 1]![c] = v;
  }
  /** What a cell shows: in a `::: table` block, `\<` is shown as `<` (a mark that joins nothing shows as it is) */
  private shown(r: number, c: number): string {
    const v = this.value(r, c);
    return this.model.joins && !this.j.bad[r]?.[c] ? unescapeJoinText(v) : v;
  }
  /** What typed text is written as: in a `::: table` block a cell of only `<` or `^` is text, so it is escaped */
  private stored(text: string): string {
    return this.model.joins ? escapeJoinText(text) : text;
  }
  /** The place of the cell a place belongs to. */
  private own(r: number, c: number): { r: number; c: number } {
    const o = this.j.owner[r]?.[c];
    return o ? { r: o[0], c: o[1] } : { r, c };
  }
  /** How many rows and columns the cell that starts at a place takes. */
  private size(r: number, c: number): [number, number] {
    return this.j.span[r]?.[c] ?? [1, 1];
  }
  /** The cell that a place belongs to. */
  cell(r: number, c: number): HTMLElement | null {
    const o = this.own(r, c);
    return this.dom.querySelector<HTMLElement>(`[data-r="${o.r}"][data-c="${o.c}"]`);
  }

  private build(): void {
    this.j = tableJoins(this.model);
    const bar = document.createElement('div');
    bar.className = 'cm-table-bar';
    const edit = this.button('cm-table-edit', 'Edit as text', 'Edit the table as Markdown text', () => this.editAsText());
    edit.textContent = '</>';
    this.mergeBtn = this.button('cm-table-edit cm-table-merge', 'Merge cells', 'Merge the selected cells into one', () => this.merge());
    this.unmergeBtn = this.button('cm-table-edit cm-table-unmerge', 'Unmerge', 'Split the merged cell back into separate cells', () => this.unmerge());
    this.mergeBtn.hidden = true;
    this.unmergeBtn.hidden = true;
    bar.append(this.mergeBtn, this.unmergeBtn, edit);

    const main = document.createElement('div');
    main.className = 'cm-table-main';
    const scroll = document.createElement('div');
    scroll.className = 'cm-table-scroll';
    const table = document.createElement('table');
    table.className = 'cm-table cm-table-grid';
    this.table = table;
    const group = document.createElement('colgroup');
    const corner = document.createElement('col');
    corner.className = 'cm-col-grip-col';
    group.append(corner);
    this.cols = [];
    for (let c = 0; c < this.nCols; c++) {
      const col = document.createElement('col');
      group.append(col);
      this.cols.push(col);
    }
    table.append(group);
    this.applyWidths();

    const grips = table.createTHead().insertRow();
    grips.className = 'cm-table-grips';
    const all = document.createElement('th');
    all.className = 'cm-table-corner';
    all.append(this.gripButton('Table: select, copy, duplicate, delete', () => {
      this.select({ r0: 0, c0: 0, r1: this.nRows - 1, c1: this.nCols - 1 });
      this.tableMenu(all);
    }));
    grips.append(all);
    for (let c = 0; c < this.nCols; c++) grips.append(this.colGrip(c));

    const head = table.tHead!.insertRow();
    this.fillRow(head, 0);
    const body = table.createTBody();
    for (let r = 1; r < this.nRows; r++) this.fillRow(body.insertRow(), r);
    scroll.append(table);

    const addCol = this.button('cm-table-add-col', '+', 'Add a column', () => this.mutate(() => this.insertCol(this.nCols), { row: 0, col: this.nCols }));
    main.append(scroll, addCol);
    const addRow = this.button('cm-table-add-row', '+', 'Add a row', () => this.mutate(() => this.insertRow(this.nRows), { row: this.nRows, col: 0 }));
    this.dom.append(bar, main, addRow);
  }

  private button(cls: string, label: string, title: string, run: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = label;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', run);
    return b;
  }

  /** Set when a grip was just dragged, so that the click that ends the drag does not open the menu as well. */
  private dragged = false;

  private gripButton(title: string, run: () => void, drag?: { kind: 'row' | 'col'; index: number }): HTMLButtonElement {
    const b = this.button('cm-table-grip', '', title, () => {
      if (this.dragged) {
        this.dragged = false;
        return;
      }
      run();
    });
    b.textContent = '\u283F'; // the six dots of the grips of the views
    if (drag) this.wireDrag(b, drag.kind, drag.index);
    return b;
  }

  /** The gap (0 to n) before which a row or column dragged to this pointer position would be dropped. */
  private gapAt(kind: 'row' | 'col', ev: PointerEvent): number {
    const n = kind === 'row' ? this.nRows : this.nCols;
    const min = kind === 'row' ? 1 : 0; // the header row stays first
    let gap = n;
    for (let i = min; i < n; i++) {
      const el = kind === 'row' ? this.rowEl(i) : this.colGripEl(i);
      const rect = el?.getBoundingClientRect();
      if (!rect) continue;
      const mid = kind === 'row' ? rect.top + rect.height / 2 : rect.left + rect.width / 2;
      if ((kind === 'row' ? ev.clientY : ev.clientX) < mid) {
        gap = i;
        break;
      }
    }
    return gap;
  }

  /** Show where a drop would go: a line before the cells of the gap (or after the last ones). */
  private showDrop(kind: 'row' | 'col', gap: number | null): void {
    for (const el of this.table.querySelectorAll('.cm-drop-row-before, .cm-drop-row-after, .cm-drop-col-before, .cm-drop-col-after')) el.classList.remove('cm-drop-row-before', 'cm-drop-row-after', 'cm-drop-col-before', 'cm-drop-col-after');
    if (gap === null) return;
    const n = kind === 'row' ? this.nRows : this.nCols;
    const at = Math.min(gap, n - 1);
    const cells = kind === 'row' ? Array.from(this.rowEl(at)?.querySelectorAll<HTMLElement>('td, th.cm-table-cell') ?? []) : Array.from(this.table.querySelectorAll<HTMLElement>(`[data-c="${at}"]`));
    const cls = (kind === 'row' ? 'cm-drop-row-' : 'cm-drop-col-') + (gap >= n ? 'after' : 'before');
    for (const el of cells) el.classList.add(cls);
  }

  /** Drag a grip to move its row or column; a click that does not move still opens the menu. */
  private wireDrag(b: HTMLButtonElement, kind: 'row' | 'col', index: number): void {
    if (kind === 'row' && index === 0) return; // the header row stays first
    b.style.touchAction = 'none';
    b.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const x0 = e.clientX;
      const y0 = e.clientY;
      let moving = false;
      let gap: number | null = null;
      b.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent): void => {
        if (!moving && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        moving = true;
        b.classList.add('cm-grip-dragging');
        gap = this.gapAt(kind, ev);
        // a merged cell is never torn in two: a move across one is not offered
        const to = dropIndex(index, gap);
        if (!(kind === 'row' ? canMoveRow(this.model, index, to) : canMoveCol(this.model, index, to))) gap = null;
        this.showDrop(kind, gap === null || dropIndex(index, gap) === index ? null : gap);
      };
      const end = (ev: PointerEvent): void => {
        b.removeEventListener('pointermove', move);
        b.removeEventListener('pointerup', end);
        b.removeEventListener('pointercancel', end);
        b.classList.remove('cm-grip-dragging');
        this.showDrop(kind, null);
        if (!moving) return;
        this.dragged = true; // the click that follows is the end of the drag
        setTimeout(() => (this.dragged = false), 0);
        if (ev.type === 'pointercancel' || gap === null) return;
        const to = dropIndex(index, gap);
        if (to === index) return;
        this.mutate(() => (kind === 'row' ? moveRowIn(this.model, index, to) : moveColIn(this.model, index, to)), kind === 'row' ? { row: to, col: 0 } : { row: 0, col: to });
      };
      b.addEventListener('pointermove', move);
      b.addEventListener('pointerup', end);
      b.addEventListener('pointercancel', end);
    });
  }

  private colGrip(c: number): HTMLElement {
    const th = document.createElement('th');
    th.className = 'cm-col-grip';
    th.dataset.grip = 'col';
    th.dataset.col = String(c);
    th.append(this.gripButton(`Column ${c + 1}: select, insert, delete (drag to move)`, () => this.gripClick(th, 'col', c), { kind: 'col', index: c }));
    th.append(this.resizer('col', c));
    return th;
  }

  private rowGrip(r: number): HTMLElement {
    const th = document.createElement('th');
    th.className = 'cm-row-grip';
    th.dataset.grip = 'row';
    th.dataset.row = String(r);
    th.append(this.gripButton(r === 0 ? `Row ${r + 1}: select, insert, delete` : `Row ${r + 1}: select, insert, delete (drag to move)`, () => this.gripClick(th, 'row', r), { kind: 'row', index: r }));
    th.append(this.resizer('row', r));
    return th;
  }

  private fillRow(tr: HTMLTableRowElement, r: number): void {
    const h = this.model.heights[r];
    if (h) tr.style.height = `${h}px`;
    tr.append(this.rowGrip(r));
    for (let c = 0; c < this.nCols; c++) {
      // a place that is part of a cell before it or above it has no cell of its own
      const span = this.j.span[r]?.[c];
      if (span === null) continue;
      const td = document.createElement(r === 0 ? 'th' : 'td');
      td.className = 'cm-table-cell';
      td.dataset.r = String(r);
      td.dataset.c = String(c);
      if (span && span[0] > 1) (td as HTMLTableCellElement).rowSpan = span[0];
      if (span && span[1] > 1) (td as HTMLTableCellElement).colSpan = span[1];
      if (span && (span[0] > 1 || span[1] > 1)) td.classList.add('cm-table-merged');
      if (isVertical(this.model, r, c)) td.classList.add('cm-cell-vertical');
      if (this.model.form === 'list') td.classList.add('cm-cell-blocks');
      if (this.j.bad[r]?.[c]) {
        td.classList.add('cm-table-cell-bad');
        td.title = this.value(r, c).trim() === '<' ? 'This < joins nothing: a cell must have a cell to its left to join, and make a rectangle with it' : 'This ^ joins nothing: it cannot be in the first row of the header or of the body, and the cell it joins must make a rectangle';
      }
      td.setAttribute('contenteditable', 'plaintext-only');
      td.spellcheck = true;
      if (this.model.align[c]) td.style.textAlign = this.model.align[c]!;
      this.render(td, this.shown(r, c));
      this.wireCell(td, r, c);
      tr.append(td);
    }
  }

  /** the expressions drawn in each cell, to stop watching when the cell is drawn again or typed in */
  private cleanups = new Map<HTMLElement, Array<() => void>>();

  private stopDrawing(td: HTMLElement): void {
    for (const stop of this.cleanups.get(td) ?? []) stop();
    this.cleanups.delete(td);
  }

  /** The grid is gone: stop every expression it draws. */
  dispose(): void {
    this.valueWatch?.disconnect();
    for (const td of [...this.cleanups.keys()]) this.stopDrawing(td);
  }

  /** The attribute a cell holding nothing but `${=this.name}` writes, or null for an ordinary cell. */
  private attrOf(raw: string): string | null {
    const f = findExpressions(raw.trim());
    if (f.length !== 1 || f[0]!.link || f[0]!.index !== 0 || f[0]!.length !== raw.trim().length || !isInputExpr(f[0]!.expr)) return null;
    return inputKey(f[0]!.expr);
  }

  private render(td: HTMLElement, raw: string): void {
    this.stopDrawing(td);
    td.textContent = '';
    td.dataset.editing = '0';
    const key = r0(td) ? null : this.attrOf(raw);
    td.classList.toggle('cm-attr-cell', key !== null);
    if (key !== null) {
      // an input cell shows the attribute; typing in it writes the attribute, not the table
      td.dataset.attr = key;
      td.dataset.placeholder = key; // shown, dimmed, while the field is empty
      td.title = `${key} (saved in the page's properties)`;
      td.textContent = frontmatterValue(this.view.state.doc, key);
      return;
    }
    delete td.dataset.attr;
    delete td.dataset.placeholder;
    if (!td.classList.contains('cm-table-cell-bad')) td.removeAttribute('title');
    const stops: Array<() => void> = [];
    const inline = (el: HTMLElement, text: string): void => this.inlineInto(el, text, stops);
    // a list table's cell is Markdown of its own (paragraphs, headings, lists); a pipe table's a line of text
    if (this.model.form === 'list') renderCellBlocks(td, raw, inline);
    else inline(td, raw);
    markAbbreviations(td, abbreviationsIn(this.view.state.doc).matcher);
    if (stops.length > 0) this.cleanups.set(td, stops);
  }

  /** Draw a piece of text with its inline marks, and any `${…}` in it as its value (as in the text of the page). */
  private inlineInto(parent: HTMLElement, raw: string, stops: Array<() => void>): void {
    if (!raw.includes('${')) {
      renderInline(parent, raw);
      return;
    }
    const host = this.view.state.facet(embedHost);
    let last = 0;
    for (const f of findExpressions(raw)) {
      if (f.index > last) renderInline(parent, raw.slice(last, f.index));
      const span = document.createElement('span');
      if (isInputExpr(f.expr) && !f.link) {
        // a box needs the whole cell to itself: alone it is an input cell
        span.className = 'cm-expression cm-expression-bad';
        span.textContent = 'Put ${=this.name} alone in its cell';
      } else if (host?.expression) stops.push(drawExpression(span, host, f.expr, f.link, f.label));
      else span.textContent = raw.slice(f.index, f.index + f.length);
      parent.append(span);
      last = f.index + f.length;
    }
    if (last < raw.length) renderInline(parent, raw.slice(last));
  }

  /** What a cell shows while it is typed in: an input cell its attribute's value, any other cell its text. */
  private editText(td: HTMLElement, r: number, c: number): string {
    if (td.dataset.attr) return frontmatterValue(this.view.state.doc, td.dataset.attr);
    // a pipe table's line breaks are `<br>` in its text: typed in as new lines
    return this.model.form === 'list' ? this.shown(r, c) : this.shown(r, c).replace(/<br\s*\/?>/gi, '\n');
  }

  /** The page's text changed elsewhere (an attribute typed in another box): show input cells' new values. */
  refreshAttrCells(): void {
    for (const td of this.dom.querySelectorAll<HTMLElement>('.cm-table-cell.cm-attr-cell')) {
      if (td.dataset.editing === '1' || !td.dataset.attr) continue;
      const v = frontmatterValue(this.view.state.doc, td.dataset.attr);
      if (td.textContent !== v) td.textContent = v;
    }
  }

  // ---- words

  private fitPending = false;
  /** Fit the columns to their words once the table is on the page (and the browser has drawn what was just typed). */
  private fitWordsSoon(tries = 20): void {
    if (this.fitPending) return;
    this.fitPending = true;
    // a timer, not an animation frame: measuring needs no drawing, and a window that is not drawn (hidden) gets no frames
    setTimeout(() => {
      this.fitPending = false;
      if (this.dom.isConnected) this.fitWords();
      else if (tries > 0) this.fitWordsSoon(tries - 1); // not put on the page yet
    }, 0);
  }

  /**
   * Keep a column wide enough for its longest word, so no word is broken, up to the word limit setting (`--vb-word-max`
   * letters, 22 unless set, applied in the CSS): a longer word is broken at that width. The browser would otherwise narrow a column down to a
   * letter or two when the table is wider than the page, since a cell may break a word anywhere. The minimum is in `em`,
   * so it holds when the text size changes. Columns given a width by hand keep it.
   */
  fitWords(): void {
    // the minimum goes on each column's grip (the header cell of a column may be part of a merged one)
    const heads = [...this.table.querySelectorAll<HTMLElement>('th.cm-col-grip[data-col]')];
    if (this.model.widths.some((w) => w !== null)) {
      for (const th of heads) th.style.minWidth = '';
      return;
    }
    const fonts = new Map<Element, string>();
    const fontOf = (el: Element): string => {
      let f = fonts.get(el);
      if (f === undefined) {
        f = getComputedStyle(el).font;
        fonts.set(el, f);
      }
      return f;
    };
    const ctx = measureContext();
    if (!ctx) return;
    // the cells are sized with their padding and border (border-box): those are added to the word
    const cellStyle = getComputedStyle(this.table.querySelector('td.cm-table-cell') ?? this.table.querySelector('th.cm-table-cell') ?? this.dom);
    const sides = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'] as const;
    const extra = cellStyle.boxSizing === 'border-box' ? sides.reduce((sum, k) => sum + (Number.parseFloat(cellStyle[k]) || 0), 0) : 0;
    for (const th of heads) {
      const c = Number(th.dataset.col);
      const size = Number.parseFloat(getComputedStyle(this.table.querySelector('.cm-table-cell') ?? th).fontSize) || 16;
      let widest = 0;
      for (const cell of this.table.querySelectorAll<HTMLTableCellElement>(`.cm-table-cell[data-c="${c}"]`)) {
        if (cell.colSpan > 1) continue; // a merged cell's words have the room of all its columns
        if (cell.classList.contains('cm-cell-vertical')) continue; // upward text needs no width for its words
        const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
          if (!n.parentElement) continue;
          ctx.font = fontOf(n.parentElement);
          for (const w of n.data.split(/\s+/)) if (w) widest = Math.max(widest, ctx.measureText(w).width);
        }
      }
      // the longest word, up to the limit (in CSS, so a change of the setting shows at once); a pixel spare for rounding; never
      // less than the cell's own minimum
      const word = `${((Math.ceil(widest) + 1) / size).toFixed(3)}em`;
      th.style.minWidth = widest > 0 ? `max(3em, calc(min(${word}, var(--vb-word-max, 22) * 1ch) + ${extra}px))` : '';
    }
  }

  private applyWidths(): void {
    const w = this.model.widths;
    const any = w.some((x) => x !== null);
    this.cols.forEach((col, i) => {
      col.style.width = w[i] ? `${w[i]}px` : '';
    });
    this.table.style.tableLayout = any ? 'fixed' : '';
    this.fitWordsSoon(); // widths set by hand: no minimum; back to automatic: the words' minimum again
    this.table.style.width = any ? `${28 + w.reduce<number>((s, x) => s + (x ?? 140), 0)}px` : '';
  }

  // ---- cells

  private wireCell(td: HTMLElement, r: number, c: number): void {
    td.addEventListener('pointerdown', (e) => this.onCellDown(e, td, r, c));
    td.addEventListener('contextmenu', (e) => this.onCellMenu(e, r, c));
    td.addEventListener('focus', () => {
      if (td.dataset.editing === '1') return;
      td.dataset.editing = '1';
      this.stopDrawing(td);
      // an input cell is typed in as the attribute's value; any other cell as its text
      td.textContent = this.editText(td, r, c);
      // arriving by keyboard selects the whole cell, as a spreadsheet does
      if (!this.pointerFocus) selectContents(td);
      this.clearSelection();
      this.updateMergeButtons();
    });
    td.addEventListener('blur', (e) => {
      this.pointerFocus = false;
      // a spaced ellipsis typed in the cell gets non-breaking spaces as the cell is left (as in the page's own text)
      const typed = cellText(td);
      const raw = !td.dataset.attr && this.view.state.facet(typographyOn) ? nbspEllipses(typed) : typed;
      if (td.dataset.attr) {
        // the cell's own text (`${=this.name}`) is never a value: it would turn the attribute into a broken formula
        if (inputKey(raw.trim().replace(/^\$\{([\s\S]*)\}$/, '$1')) !== td.dataset.attr) writeAttribute(this.view, td.dataset.attr, raw);
        if (td.isConnected) this.render(td, this.shown(r, c));
        return;
      }
      if (raw !== this.editText(td, r, c) && this.stored(raw) !== this.value(r, c)) this.setValue(r, c, this.stored(raw));
      // a cell given paragraphs, a heading or a list makes the table a list table, as the cell is left (not while it is
      // typed in: the grid is drawn again); the focus goes on to the cell it was going to
      if (this.model.form !== 'list' && tableNeedsBlocks(this.model)) {
        const to = e.relatedTarget as HTMLElement | null;
        const next = to && this.dom.contains(to) && to.dataset.r !== undefined ? { row: Number(to.dataset.r), col: Number(to.dataset.c) } : null;
        toListForm(this.model);
        this.structural = true;
        const at = this.range();
        pending = next && at ? { view: this.view, from: at.from, ...next } : null;
        this.write(true);
        return;
      }
      this.write(false);
      if (td.isConnected) this.render(td, this.shown(r, c));
      this.fitWordsSoon(); // drawn again, as it shows (no Markdown marks)
    });
    td.addEventListener('paste', (e) => {
      // a column of amounts pasted into an input cell becomes one line of them, not new rows of the table
      if (!td.dataset.attr || td.dataset.editing !== '1') return;
      const text = e.clipboardData?.getData('text/plain');
      if (text === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      const one = text.replace(/[\r\n\t]+/g, ' ').trim();
      if (!document.execCommand?.('insertText', false, one)) td.textContent = `${td.textContent ?? ''}${one}`;
    });
    // smart quotes, as in the text of the page (a cell is typed in outside the editor, so its own handling never sees the key)
    td.addEventListener('beforeinput', (e) => this.onCellQuote(e, td));
    td.addEventListener('compositionend', () => setTimeout(() => this.curlCellApostrophes(td), 0));
    td.addEventListener('input', (e) => {
      // a phone keyboard's autocorrect puts in a whole word (it's) without the quote key ever being typed
      const kind = (e as InputEvent).inputType;
      if ((kind === 'insertReplacementText' || kind === 'insertFromComposition') && !(e as InputEvent).isComposing) setTimeout(() => this.curlCellApostrophes(td), 0);
      if (td.dataset.attr) return; // saved in the attributes when the cell is left
      this.fitWordsSoon();
      this.setValue(r, c, this.stored(cellText(td)));
      this.write(false);
      this.updateMergeButtons();
    });
    td.addEventListener('keydown', (e) => this.onCellKey(e, td, r, c));
  }

  /** Smart quotes are on, and the cell is one whose text they apply to (not an attribute's value, which is kept as typed). */
  private curlyIn(td: HTMLElement): boolean {
    return !td.dataset.attr && !this.view.state.readOnly && this.view.state.facet(smartQuotesOn);
  }

  /** A quote key typed in a cell writes the curly quote the text around it asks for (or stays straight in code and links). */
  private onCellQuote(e: InputEvent, td: HTMLElement): void {
    if (e.inputType !== 'insertText' || (e.data !== '"' && e.data !== "'") || e.isComposing || !this.curlyIn(td)) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !td.contains(sel.getRangeAt(0).startContainer)) return;
    const start = sel.getRangeAt(0).cloneRange();
    start.collapse(true);
    const curly = curlyQuoteFor(textBefore(td, start), e.data);
    if (!curly) return;
    e.preventDefault();
    // through the browser's own editing, so Ctrl+Z in the cell takes it back
    document.execCommand('insertText', false, curly);
  }

  /** The straight apostrophes of the word just put in a cell (by autocorrect) made curly. */
  private curlCellApostrophes(td: HTMLElement): void {
    if (!this.curlyIn(td) || document.activeElement !== td) return;
    const sel = window.getSelection();
    if (!sel || !sel.isCollapsed || sel.rangeCount === 0 || !td.contains(sel.anchorNode)) return;
    const caret = sel.getRangeAt(0).cloneRange();
    const before = textBefore(td, caret);
    const spots = straightApostrophesIn(before);
    if (spots.length === 0) return;
    const end = before.length;
    for (const at of spots) {
      const r = rangeOf(td, at, at + 1);
      if (!r) continue;
      sel.removeAllRanges();
      sel.addRange(r);
      document.execCommand('insertText', false, RIGHT_SINGLE);
    }
    // the caret back where it was (each swap keeps the length)
    const back = rangeOf(td, end, end);
    if (back) {
      sel.removeAllRanges();
      sel.addRange(back);
    }
  }

  private pointerFocus = false;
  private ranging = false;
  /** the grid is moving focus itself (to its own frame, for a block of cells): that is not the user leaving */
  private guard = false;

  /** Take focus off the cell being typed in and put it on the grid's frame, which gets the keys for a selected block. */
  private holdFocus(): void {
    this.guard = true;
    (document.activeElement as HTMLElement | null)?.blur?.();
    window.getSelection()?.removeAllRanges();
    this.dom.focus({ preventScroll: true });
    this.guard = false;
  }

  private onCellDown(e: PointerEvent, td: HTMLElement, r: number, c: number): void {
    if (e.button !== 0) return;
    if (e.shiftKey && this.sel !== null || (e.shiftKey && document.activeElement instanceof HTMLElement && document.activeElement.dataset.r)) {
      const a = this.anchorCell();
      e.preventDefault();
      this.selectBetween(a.r, a.c, r, c);
      return;
    }
    this.anchor = { r, c };
    this.pointerFocus = true;
    this.clearSelection();
    if (td.dataset.editing !== '1') {
      td.dataset.editing = '1';
      this.stopDrawing(td);
      td.textContent = this.editText(td, r, c);
    }
    const move = (ev: PointerEvent): void => {
      const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-r]');
      if (!under || !this.dom.contains(under)) return;
      const rr = Number(under.dataset.r);
      const cc = Number(under.dataset.c);
      if (!this.ranging && (rr !== r || cc !== c)) {
        this.ranging = true;
        this.holdFocus();
      }
      if (this.ranging) this.selectBetween(this.anchor.r, this.anchor.c, rr, cc);
    };
    const up = (): void => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      this.ranging = false;
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  }

  private anchorCell(): { r: number; c: number } {
    const a = document.activeElement as HTMLElement | null;
    if (a && a.dataset.r !== undefined && this.dom.contains(a)) return { r: Number(a.dataset.r), c: Number(a.dataset.c) };
    return this.sel ? { r: this.sel.r0, c: this.sel.c0 } : this.anchor;
  }

  private onCellKey(e: KeyboardEvent, td: HTMLElement, r: number, c: number): void {
    const mod = e.ctrlKey || e.metaKey;
    const go = (rr: number, cc: number): void => {
      e.preventDefault();
      const next = this.cell(rr, cc);
      if (next) next.focus();
    };
    const sel = window.getSelection();
    const text = cellText(td);
    const len = text.length;
    const at = sel && sel.isCollapsed ? offsetIn(td, sel) : -1;
    const atStart = at === 0;
    const atEnd = at === len;
    // in a cell of several lines Up and Down move between its lines, and leave it from the first or the last
    const firstLine = at < 0 || !text.slice(0, at).includes('\n');
    const lastLine = at < 0 || !text.slice(at).includes('\n');
    // a merged cell takes several places: the next cell down or to the right is past all of them
    const [tall, wide] = this.size(r, c);
    if (e.key === 'Tab' && !mod) {
      const next = this.nextCell(r, c, e.shiftKey ? -1 : 1);
      if (next) return go(next.r, next.c);
      e.preventDefault();
      if (e.shiftKey) return;
      return void this.mutate(() => this.insertRow(this.nRows), { row: this.nRows, col: 0 });
    }
    if (e.key === 'Enter' && !mod) {
      e.preventDefault();
      // a new line in the cell: a line break in a pipe table (`<br>`), the next line of the cell's Markdown in a list table
      if (e.shiftKey) return void (td.dataset.attr || document.execCommand('insertText', false, '\n'));
      if (r + tall < this.nRows) return go(r + tall, c);
      return this.mutate(() => this.insertRow(this.nRows), { row: this.nRows, col: c });
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      return this.leave();
    }
    if (!mod && !e.shiftKey && !e.altKey) {
      if (e.key === 'ArrowUp' && r > 0 && firstLine) return go(r - 1, c);
      if (e.key === 'ArrowDown' && r + tall < this.nRows && lastLine) return go(r + tall, c);
      if (e.key === 'ArrowLeft' && atStart && c > 0) return go(r, c - 1);
      if (e.key === 'ArrowRight' && atEnd && c + wide < this.nCols) return go(r, c + wide);
    }
    if (mod && e.key.toLowerCase() === 'a' && sel && !sel.isCollapsed && (sel.toString() === text || len === 0)) {
      e.preventDefault();
      this.select({ r0: 0, c0: 0, r1: this.nRows - 1, c1: this.nCols - 1 });
    }
  }

  /** The cell after (or before) the one at a place, in reading order, or null at the end (start) of the table. */
  private nextCell(r: number, c: number, dir: 1 | -1): { r: number; c: number } | null {
    const total = this.nRows * this.nCols;
    for (let i = r * this.nCols + c + dir; i >= 0 && i < total; i += dir) {
      const rr = Math.floor(i / this.nCols);
      const cc = i % this.nCols;
      if (this.j.span[rr]?.[cc]) return { r: rr, c: cc };
    }
    return null;
  }

  private onWrapKey(e: KeyboardEvent): void {
    if (e.target !== this.dom || !this.sel) return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') {
      e.preventDefault();
      this.clearSelection();
      return this.leave();
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      this.clearCells();
      return;
    }
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      this.cell(this.sel.r0, this.sel.c0)?.focus();
      return;
    }
    if (mod && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      this.select({ r0: 0, c0: 0, r1: this.nRows - 1, c1: this.nCols - 1 });
    }
  }

  /** Put the text cursor on the line after the table. */
  private leave(): void {
    const at = this.range();
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (!at) return;
    const pos = Math.min(this.view.state.doc.length, at.to + 1);
    this.view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
    this.view.focus();
  }

  private editAsText(): void {
    const at = this.range();
    if (!at) return;
    this.view.dispatch({ selection: { anchor: Math.min(at.from + 1, at.to) }, scrollIntoView: true });
    this.view.focus();
  }

  // ---- selecting several cells

  private selectBetween(r0: number, c0: number, r1: number, c1: number): void {
    this.select({ r0: Math.min(r0, r1), c0: Math.min(c0, c1), r1: Math.max(r0, r1), c1: Math.max(c0, c1) });
  }

  /** Select a block of cells: they are highlighted and the grid takes the keyboard (for copy, paste and delete). */
  select(rect: Rect): void {
    this.sel = this.whole(rect);
    this.anchor = { r: this.sel.r0, c: this.sel.c0 };
    this.holdFocus();
    this.paint();
  }

  /** A block of places grown until it holds every merged cell it touches whole. */
  private whole(rect: Rect): Rect {
    const s = { ...rect };
    for (let grew = true; grew; ) {
      grew = false;
      for (let r = s.r0; r <= s.r1; r++) for (let c = s.c0; c <= s.c1; c++) {
        const o = this.own(r, c);
        const [h, w] = this.size(o.r, o.c);
        const box = { r0: Math.min(s.r0, o.r), c0: Math.min(s.c0, o.c), r1: Math.max(s.r1, o.r + h - 1), c1: Math.max(s.c1, o.c + w - 1) };
        if (box.r0 !== s.r0 || box.c0 !== s.c0 || box.r1 !== s.r1 || box.c1 !== s.c1) {
          Object.assign(s, box);
          grew = true;
        }
      }
    }
    return s;
  }

  // ---- merging

  /** Why the selected cells cannot be merged, or null when they can (undefined: nothing to merge). */
  private mergeProblem(): string | null | undefined {
    const s = this.sel;
    if (!s) return undefined;
    let cells = 0;
    for (let r = s.r0; r <= s.r1; r++) for (let c = s.c0; c <= s.c1; c++) if (this.j.span[r]?.[c]) cells++;
    if (cells < 2) return undefined;
    if (s.r0 === 0 && s.r1 > 0) return 'A header cell cannot be merged with cells below the header';
    return null;
  }

  /** The merged cells that Unmerge would split: those in the selection, or the one being typed in. */
  private mergedTargets(at?: { r: number; c: number }): Array<{ r: number; c: number }> {
    const out: Array<{ r: number; c: number }> = [];
    const big = (r: number, c: number): boolean => {
      const sz = this.j.span[r]?.[c];
      return !!sz && (sz[0] > 1 || sz[1] > 1);
    };
    const s = this.sel;
    if (s) {
      for (let r = s.r0; r <= s.r1; r++) for (let c = s.c0; c <= s.c1; c++) if (big(r, c)) out.push({ r, c });
      return out;
    }
    if (at) return big(at.r, at.c) ? [at] : [];
    const a = document.activeElement as HTMLElement | null;
    if (a && this.dom.contains(a) && a.dataset.r !== undefined && big(Number(a.dataset.r), Number(a.dataset.c))) out.push({ r: Number(a.dataset.r), c: Number(a.dataset.c) });
    return out;
  }

  /** Show the Merge and Unmerge buttons only while they would do something. */
  private updateMergeButtons(): void {
    if (!this.mergeBtn) return;
    const problem = this.mergeProblem();
    this.mergeBtn.hidden = problem === undefined || this.view.state.readOnly;
    this.mergeBtn.disabled = typeof problem === 'string';
    this.mergeBtn.title = problem ?? 'Merge the selected cells into one';
    this.unmergeBtn.hidden = this.mergedTargets().length === 0 || this.view.state.readOnly;
  }

  /** Merge the selected cells into one, keeping the text of all of them. */
  merge(): void {
    const s = this.sel;
    if (!s || this.mergeProblem() !== null) return;
    this.mutate(() => mergeCells(this.model, s.r0, s.c0, s.r1, s.c1), { row: s.r0, col: s.c0 });
  }

  /** Split the selected merged cells (or the one being typed in) back into cells of their own. */
  unmerge(at?: { r: number; c: number }): void {
    const targets = this.mergedTargets(at);
    if (targets.length === 0) return;
    // the text typed in a cell that has not been left yet goes with it
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.mutate(() => targets.forEach((t) => unmergeCell(this.model, t.r, t.c)), { row: targets[0]!.r, col: targets[0]!.c });
  }

  /** The entries for merging and unmerging, for the menus. */
  private mergeItems(at?: { r: number; c: number }): MenuItem[] {
    const problem = this.mergeProblem();
    const items: MenuItem[] = [];
    if (problem !== undefined) items.push({ label: 'Merge cells', disabled: problem !== null, run: () => this.merge() });
    if (this.mergedTargets(at).length > 0) items.push({ label: 'Unmerge cells', run: () => this.unmerge(at) });
    return items;
  }

  private clearSelection(): void {
    if (!this.sel) return;
    this.sel = null;
    this.paint();
  }

  /** Right-click on a cell: merging and unmerging, when either would do something (else the usual menu, for spelling). */
  private onCellMenu(e: MouseEvent, r: number, c: number): void {
    if (this.view.state.readOnly) return;
    const s = this.sel;
    // a right-click outside the selection is about that cell alone
    if (s && !(r >= s.r0 && r <= s.r1 && c >= s.c0 && c <= s.c1)) this.clearSelection();
    const items = this.mergeItems(this.sel ? undefined : { r, c });
    if (items.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    this.openMenu(e.target instanceof HTMLElement ? e.target : this.dom, items, { x: e.clientX, y: e.clientY });
  }

  private paint(): void {
    const s = this.sel;
    this.dom.querySelectorAll<HTMLElement>('.cm-table-cell').forEach((td) => {
      const r = Number(td.dataset.r);
      const c = Number(td.dataset.c);
      td.classList.toggle('cm-cell-selected', !!s && r >= s.r0 && r <= s.r1 && c >= s.c0 && c <= s.c1);
    });
    this.dom.classList.toggle('cm-table-selecting', !!s);
    this.updateMergeButtons();
  }

  /** The selected cells as rows of text. */
  selectedCells(): string[][] {
    const s = this.sel;
    if (!s) return [];
    const out: string[][] = [];
    for (let r = s.r0; r <= s.r1; r++) {
      const row: string[] = [];
      // a place that is part of a merged cell is copied as an empty cell
      for (let c = s.c0; c <= s.c1; c++) row.push(this.j.span[r]?.[c] ? this.shown(r, c) : '');
      out.push(row);
    }
    return out;
  }

  private onCopy(e: ClipboardEvent, cut: boolean): void {
    if (!this.sel || !e.clipboardData) return;
    const cells = this.selectedCells();
    e.preventDefault();
    const whole = this.sel.r0 === 0 && this.sel.c0 === 0 && this.sel.r1 === this.nRows - 1 && this.sel.c1 === this.nCols - 1;
    // the whole table goes out as its code, so pasting it elsewhere makes the same table (cells still go as HTML, for a spreadsheet)
    e.clipboardData.setData('text/plain', whole ? this.copyText() : cellsToTsv(cells));
    e.clipboardData.setData('text/html', cellsToHtml(cells, this.sel.r0 === 0));
    if (cut) this.clearCells();
  }

  private clearCells(): void {
    const s = this.sel;
    if (!s) return;
    // only the cells themselves: the places a merged cell takes stay part of it
    for (let r = s.r0; r <= s.r1; r++) for (let c = s.c0; c <= s.c1; c++) if (this.j.span[r]?.[c]) this.setValue(r, c, '');
    this.dom.querySelectorAll<HTMLElement>('.cm-cell-selected').forEach((td) => this.render(td, ''));
    this.write(false);
  }

  private onPaste(e: ClipboardEvent): void {
    const data = e.clipboardData;
    if (!data) return;
    const cells = clipboardCells(data.getData('text/html'), data.getData('text/plain'));
    const focused = document.activeElement as HTMLElement | null;
    const inCell = !!focused && focused.dataset.r !== undefined;
    // one value pasted into a cell being typed in is ordinary text
    if (cells.length === 0 || (cells.length === 1 && cells[0]!.length === 1 && inCell)) return;
    e.preventDefault();
    const at = this.sel ? { r: this.sel.r0, c: this.sel.c0 } : inCell ? { r: Number(focused!.dataset.r), c: Number(focused!.dataset.c) } : { r: 0, c: 0 };
    this.mutate(() => {
      const width = Math.max(...cells.map((r) => r.length));
      while (at.c + width > this.nCols) this.insertCol(this.nCols);
      while (at.r + cells.length > this.nRows) this.insertRow(this.nRows);
      // what lands on a place that is part of a merged cell is left out (the merged cell keeps what lands on its first place)
      const joins = tableJoins(this.model);
      cells.forEach((row, i) => row.forEach((v, k) => {
        if (joins.span[at.r + i]?.[at.c + k] !== null) this.setValue(at.r + i, at.c + k, this.stored(v));
      }));
    }, { row: at.r, col: at.c });
  }

  // ---- changing the shape

  // (a cell merged across the gap grows; one merged from a deleted row or column keeps its text)
  private insertRow(at: number): void {
    insertRowIn(this.model, at); // at is a grid row (1 or more: the header stays first)
  }
  private deleteRow(r: number): void {
    deleteRowIn(this.model, r);
  }
  private insertCol(at: number): void {
    insertColIn(this.model, at);
  }
  private deleteCol(c: number): void {
    deleteColIn(this.model, c);
  }

  /** Change the shape (or many cells) and write it: the grid is drawn again, with the cursor in the cell asked for. */
  private mutate(change: () => void, focus: { row: number; col: number }): void {
    this.closeMenu?.();
    change();
    this.structural = true;
    const at = this.range();
    pending = at ? { view: this.view, from: at.from, row: Math.min(focus.row, this.nRows - 1), col: Math.min(focus.col, this.nCols - 1) } : null;
    this.write(true);
  }

  private gripClick(anchor: HTMLElement, kind: 'row' | 'col', i: number): void {
    if (kind === 'row') this.select({ r0: i, c0: 0, r1: i, c1: this.nCols - 1 });
    else this.select({ r0: 0, c0: i, r1: this.nRows - 1, c1: i });
    const items: MenuItem[] =
      kind === 'row'
        ? [
            { label: 'Insert row above', disabled: i === 0, run: () => this.mutate(() => this.insertRow(i), { row: i, col: 0 }) },
            { label: 'Insert row below', run: () => this.mutate(() => this.insertRow(i + 1), { row: i + 1, col: 0 }) },
            { label: 'Delete row', disabled: i === 0, run: () => this.mutate(() => this.deleteRow(i), { row: Math.max(0, i - 1), col: 0 }) },
            { label: 'Reset row height', disabled: !this.model.heights[i], run: () => this.mutate(() => void (this.model.heights[i] = null), { row: i, col: 0 }) },
            { label: 'Vertical text', checked: !!this.model.vrows?.[i], run: () => this.mutate(() => toggleVertical(this.model, 'row', i), { row: i, col: 0 }) },
            ...this.mergeItems(),
          ]
        : [
            { label: 'Insert column left', run: () => this.mutate(() => this.insertCol(i), { row: 0, col: i }) },
            { label: 'Insert column right', run: () => this.mutate(() => this.insertCol(i + 1), { row: 0, col: i + 1 }) },
            { label: 'Delete column', disabled: this.nCols < 2, run: () => this.mutate(() => this.deleteCol(i), { row: 0, col: Math.min(i, this.nCols - 2) }) },
            // rows cannot be put in another order while a merged cell takes several of them
            { label: 'Sort ascending (A \u2192 Z, 1 \u2192 9)', disabled: this.model.rows.length < 2 || !canSortRows(this.model), run: () => this.mutate(() => sortTable(this.model, i, 'asc'), { row: 0, col: i }) },
            { label: 'Sort descending (Z \u2192 A, 9 \u2192 1)', disabled: this.model.rows.length < 2 || !canSortRows(this.model), run: () => this.mutate(() => sortTable(this.model, i, 'desc'), { row: 0, col: i }) },
            ...this.mergeItems(),
            ...this.exportItems(),
            { label: 'Align left', checked: this.model.align[i] === 'left', run: () => this.mutate(() => void (this.model.align[i] = 'left'), { row: 0, col: i }) },
            { label: 'Align centre', checked: this.model.align[i] === 'center', run: () => this.mutate(() => void (this.model.align[i] = 'center'), { row: 0, col: i }) },
            { label: 'Align right', checked: this.model.align[i] === 'right', run: () => this.mutate(() => void (this.model.align[i] = 'right'), { row: 0, col: i }) },
            { label: 'Vertical text', checked: !!this.model.vcols?.[i], run: () => this.mutate(() => toggleVertical(this.model, 'col', i), { row: 0, col: i }) },
            { label: 'Reset column widths', disabled: !this.model.widths.some(Boolean), run: () => this.mutate(() => this.model.widths.fill(null), { row: 0, col: i }) },
          ];
    this.openMenu(anchor, items);
  }

  /** The menu of the whole-table grip: copy the table's code, duplicate the table, delete it. */
  private tableMenu(anchor: HTMLElement): void {
    const done = (): void => this.closeMenu?.();
    const list = this.model.form === 'list';
    this.openMenu(anchor, [
      { label: 'Copy table', run: () => { done(); void navigator.clipboard?.writeText(this.copyText()).catch(() => undefined); } },
      {
        label: 'Duplicate table',
        run: () => {
          done();
          const at = this.outerRange();
          if (at) this.view.dispatch({ changes: { from: at.to, insert: `\n\n${this.copyText()}` }, userEvent: 'input.table' });
        },
      },
      {
        label: 'Delete table',
        run: () => {
          done();
          const at = this.outerRange();
          if (!at) return;
          const doc = this.view.state.doc;
          // the blank line after it goes too, so no gap is left
          const to = Math.min(doc.length, at.to + (doc.sliceString(at.to, at.to + 2) === '\n\n' ? 2 : doc.sliceString(at.to, at.to + 1) === '\n' ? 1 : 0));
          this.view.dispatch({ changes: { from: at.from, to }, userEvent: 'delete.table' });
        },
      },
      // a list table's cells can hold paragraphs, headings and lists; a pipe table's a line of text each
      list
        ? { label: 'Write as pipe table', disabled: tableNeedsBlocks(this.model), run: () => this.mutate(() => void toPipeForm(this.model), { row: 0, col: 0 }) }
        : { label: 'Write as list table (Markdown in cells)', run: () => this.mutate(() => toListForm(this.model), { row: 0, col: 0 }) },
      ...this.exportItems(),
    ]);
  }

  /** Entries that save the table as a spreadsheet file, when the app says how. */
  private exportItems(): MenuItem[] {
    const handler = this.view.state.facet(tableExportHost);
    if (!handler) return [];
    const send = (format: TableExportFormat): void => {
      this.closeMenu?.();
      // a place that is part of a merged cell goes out empty
      const [head = [], ...rows] = readCells(this.model);
      handler(format, { head: head.map((c) => plainCell(c)), align: [...this.model.align], rows: rows.map((r) => r.map((c) => plainCell(c))) });
    };
    return [
      { label: 'Export table as CSV\u2026', run: () => send('csv') },
      { label: 'Export table as Excel (.xlsx)\u2026', run: () => send('xlsx') },
      { label: 'Export table as OpenDocument (.ods)\u2026', run: () => send('ods') },
    ];
  }

  private openMenu(anchor: HTMLElement, items: MenuItem[], at?: { x: number; y: number }): void {
    this.closeMenu?.();
    installFormatMenuStyles();
    const menu = document.createElement('div');
    menu.className = 'cm-table-menu';
    menu.setAttribute('role', 'menu');
    for (const it of items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cm-table-menu-item';
      b.setAttribute('role', 'menuitem');
      b.textContent = (it.checked ? '\u2713 ' : '') + it.label;
      b.disabled = !!it.disabled;
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => {
        it.run();
      });
      menu.append(b);
    }
    document.body.append(menu);
    const r = anchor.getBoundingClientRect();
    const mr = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(at?.x ?? r.left, window.innerWidth - mr.width - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(at ? at.y + 2 : r.bottom + 2, window.innerHeight - mr.height - 4))}px`;
    const onDown = (ev: Event): void => {
      if (!menu.contains(ev.target as Node)) close();
    };
    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape') close();
    };
    const close = (): void => {
      menu.remove();
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      if (this.menu === menu) {
        this.menu = null;
        this.closeMenu = null;
        if (this.sel && this.dom.isConnected) this.dom.focus({ preventScroll: true });
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    this.menu = menu;
    this.closeMenu = close;
    menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  }

  // ---- resizing

  private resizer(kind: 'row' | 'col', i: number): HTMLElement {
    const h = document.createElement('div');
    h.className = kind === 'col' ? 'cm-col-resize' : 'cm-row-resize';
    h.title = kind === 'col' ? 'Drag to change the column width (double-click: automatic)' : 'Drag to change the row height (double-click: automatic)';
    h.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      h.setPointerCapture(e.pointerId);
      const start = kind === 'col' ? e.clientX : e.clientY;
      if (kind === 'col') {
        // the first drag fixes every column at the width it has, so that only the dragged one changes
        for (let c = 0; c < this.nCols; c++) {
          if (!this.model.widths[c]) this.model.widths[c] = Math.round(this.colGripEl(c)?.getBoundingClientRect().width ?? 140);
        }
        this.applyWidths();
      }
      const from = kind === 'col' ? this.model.widths[i]! : this.rowEl(i)?.getBoundingClientRect().height ?? MIN_ROW;
      const move = (ev: PointerEvent): void => {
        const d = (kind === 'col' ? ev.clientX : ev.clientY) - start;
        const v = Math.max(kind === 'col' ? MIN_COL : MIN_ROW, Math.round(from + d));
        if (kind === 'col') {
          this.model.widths[i] = v;
          this.applyWidths();
        } else {
          this.model.heights[i] = v;
          const tr = this.rowEl(i);
          if (tr) tr.style.height = `${v}px`;
        }
      };
      const up = (): void => {
        h.removeEventListener('pointermove', move);
        h.removeEventListener('pointerup', up);
        h.removeEventListener('pointercancel', up);
        this.write(false);
      };
      h.addEventListener('pointermove', move);
      h.addEventListener('pointerup', up);
      h.addEventListener('pointercancel', up);
    });
    h.addEventListener('dblclick', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.mutate(() => void (kind === 'col' ? (this.model.widths[i] = null) : (this.model.heights[i] = null)), { row: kind === 'col' ? 0 : i, col: kind === 'col' ? i : 0 });
    });
    h.addEventListener('click', (e) => e.stopPropagation());
    return h;
  }

  private rowEl(r: number): HTMLTableRowElement | null {
    // by the row's grip: the row's first cell may be part of a merged cell above it
    return (this.table.querySelector(`th[data-row="${r}"]`)?.parentElement as HTMLTableRowElement | null) ?? null;
  }

  /** A column's grip: in the column whatever cells are merged. */
  private colGripEl(c: number): HTMLElement | null {
    return this.table.querySelector<HTMLElement>(`th[data-col="${c}"]`);
  }

  // ---- writing it back

  /** Where the table is in the page now (its text and size comment). */
  private range(): { from: number; to: number } | null {
    let from: number;
    try {
      from = this.view.posAtDOM(this.dom);
    } catch {
      return null;
    }
    return this.drawnAsList ? listTableAt(this.view.state, from) : tableAt(this.view.state, from);
  }

  /** The table with what belongs to it: a list table's `::: table` fences too. */
  private outerRange(): { from: number; to: number } | null {
    const at = this.range();
    if (!at || !this.drawnAsList) return at;
    const t = listTableAt(this.view.state, at.from);
    return t ? { from: t.outerFrom, to: t.outerTo } : at;
  }

  /** Replace the table's text by what the grid holds now. */
  write(structural: boolean): void {
    const at = this.range();
    if (!at) return;
    // a change of shape (the grid is drawn again anyway) makes a table whose cells need it a list table
    if (structural && this.model.form !== 'list' && tableNeedsBlocks(this.model)) toListForm(this.model);
    const doc = this.view.state.doc;
    const lead = doc.sliceString(doc.lineAt(at.from).from, at.from);
    const indent = /^[ \t]*$/.test(lead) ? lead : '';
    // a list table's lines are all at the indent of its first one (the lines of its cells further in)
    let insert = this.model.form === 'list' ? this.text().split('\n').map((l, i) => (i === 0 || l === '' ? l : indent + l)).join('\n') : this.text();
    if (this.model.joins && !this.fenced) {
      // merged cells and list tables are read only in a `::: table` block: the table goes into one (at the indent it has)
      const open = `::: table\n${indent}`;
      insert = `${open}${insert}\n${indent}:::`;
      if (pending?.view === this.view && pending.from === at.from) pending = { ...pending, from: at.from + open.length };
      this.structural = true;
      this.view.dispatch({ changes: { from: at.from, to: at.to, insert }, userEvent: 'input.table' });
      return;
    }
    if (this.view.state.doc.sliceString(at.from, at.to) === insert) {
      this.structural = false;
      return;
    }
    if (structural) this.structural = true;
    this.view.dispatch({ changes: { from: at.from, to: at.to, insert }, userEvent: structural ? 'input.table' : 'input.type' });
  }
}

interface MenuItem { label: string; run: () => void; disabled?: boolean; checked?: boolean }

function selectContents(el: HTMLElement): void {
  const range = document.createRange();
  range.selectNodeContents(el);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

let measurer: CanvasRenderingContext2D | null | undefined;
/** A canvas to measure text with, made once. */
function measureContext(): CanvasRenderingContext2D | null {
  if (measurer === undefined) measurer = document.createElement('canvas').getContext('2d');
  return measurer;
}

/** The text of a cell before a point in it. */
function textBefore(el: HTMLElement, at: Range): string {
  const r = document.createRange();
  r.selectNodeContents(el);
  r.setEnd(at.startContainer, at.startOffset);
  return r.toString();
}

/** A range over characters `from`..`to` of a cell's text, or null when it holds fewer. */
function rangeOf(el: HTMLElement, from: number, to: number): Range | null {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const r = document.createRange();
  let seen = 0;
  let started = false;
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    const len = n.data.length;
    if (!started && from <= seen + len) {
      r.setStart(n, from - seen);
      started = true;
    }
    if (started && to <= seen + len) {
      r.setEnd(n, to - seen);
      return r;
    }
    seen += len;
  }
  if (!started && from === 0 && to === 0) {
    r.selectNodeContents(el);
    r.collapse(true);
    return r;
  }
  return null;
}

/** The text typed in a cell: its line breaks (a `<br>` the browser may put in) as new lines. */
function cellText(el: HTMLElement): string {
  let out = '';
  const walk = (n: Node): void => {
    for (const k of n.childNodes) {
      if (k.nodeType === 3) out += (k as globalThis.Text).data;
      else if (k.nodeName === 'BR') out += '\n';
      else {
        if ((k.nodeName === 'DIV' || k.nodeName === 'P') && out !== '' && !out.endsWith('\n')) out += '\n';
        walk(k);
      }
    }
  };
  walk(el);
  return out;
}

/** The caret's offset within the text of a cell. */
function offsetIn(el: HTMLElement, sel: Selection): number {
  if (!sel.anchorNode || !el.contains(sel.anchorNode)) return -1;
  const r = document.createRange();
  r.selectNodeContents(el);
  r.setEnd(sel.anchorNode, sel.anchorOffset);
  return r.toString().length;
}

// ---------------------------------------------------------------- the widget

export class TableWidget extends WidgetType {
  /** `joins`: the table is in a `::: table` block, where cells can be merged */
  constructor(readonly text: string, readonly joins = false) {
    super();
  }
  override eq(o: TableWidget): boolean {
    return o.text === this.text && o.joins === this.joins;
  }
  /** a table by its header and its number of rows: what stays the same while cells are typed in (see blockHeights) */
  private get heightKey(): string {
    const lines = this.text.split('\n').filter((l) => l.trim() !== '');
    return `table:${lines.length}:${lines[0] ?? ''}`;
  }
  override get estimatedHeight(): number {
    return knownHeight(this.heightKey, (this.text.split('\n').filter((l) => l.trim() !== '').length - 1) * 35 + 60);
  }
  override toDOM(view: EditorView): HTMLElement {
    const model = readTable(this.text, this.joins);
    if (!model) {
      const wrap = document.createElement('div');
      wrap.className = 'cm-table-wrap';
      return wrap;
    }
    const dom = new TableEditor(view, model).dom;
    rememberHeight(dom, this.heightKey);
    return dom;
  }
  /** A change that came from the grid itself leaves it as it is (so typing is not interrupted); any other change draws it again. */
  override updateDOM(dom: HTMLElement, view: EditorView): boolean {
    const ed = editors.get(dom);
    if (!ed || ed.structural || ed.text() !== this.text || !!ed.model.joins !== this.joins) return false;
    ed.view = view;
    return true;
  }
  override ignoreEvent(): boolean {
    return true;
  }
  override destroy(dom: HTMLElement): void {
    editors.get(dom)?.dispose();
  }
}

/** After a change to the page, the input cells of every grid show their attribute's value as it now is. */
export const tableAttrRefresh = EditorView.updateListener.of((u) => {
  if (!u.docChanged) return;
  // the page's abbreviations changed: the cells show the meanings as they are now
  const said = (d: typeof u.state.doc): string => JSON.stringify([...(abbreviationsIn(d).matcher?.terms ?? [])]);
  if ((abbreviationsIn(u.state.doc).lines.size > 0 || abbreviationsIn(u.startState.doc).lines.size > 0) && said(u.state.doc) !== said(u.startState.doc)) {
    const { matcher } = abbreviationsIn(u.state.doc);
    for (const td of u.view.dom.querySelectorAll<HTMLElement>('.cm-table-cell[data-editing="0"]:not(.cm-attr-cell)')) markAbbreviations(td, matcher);
  }
  for (const wrap of u.view.dom.querySelectorAll<HTMLElement>('.cm-table-wrap')) {
    const ed = editors.get(wrap);
    if (ed) {
      ed.view = u.view;
      ed.refreshAttrCells();
    }
  }
});

// ---------------------------------------------------------------- copying a table out of the raw text

/**
 * Copying text that lies inside one table (shown as Markdown because the cursor is in it) puts the cells on the
 * clipboard as a spreadsheet wants them, not as pipes: tab-separated text, and an HTML table.
 */
export function tableCopy(): Extension {
  return EditorView.domEventHandlers({
    copy(e, view) {
      const sel = view.state.selection.main;
      if (sel.empty || !e.clipboardData) return false;
      const at = tableAt(view.state, sel.from);
      if (!at || sel.from < at.from || sel.to > at.to) return false;
      const a = view.state.doc.lineAt(sel.from);
      const b = view.state.doc.lineAt(sel.to);
      const rows: string[][] = [];
      for (let n = a.number; n <= b.number; n++) {
        const t = view.state.doc.line(n).text;
        if (META_RE.test(t) || !t.includes('|')) continue;
        const cells = splitRow(t);
        if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
        rows.push(cells);
      }
      if (rows.length === 0) return false;
      // a selection inside one line is a piece of text, not cells
      if (a.number === b.number && rows.length === 1 && sel.from > a.from) return false;
      e.preventDefault();
      e.clipboardData.setData('text/plain', cellsToTsv(rows));
      e.clipboardData.setData('text/html', cellsToHtml(rows, true));
      return true;
    },
  });
}
