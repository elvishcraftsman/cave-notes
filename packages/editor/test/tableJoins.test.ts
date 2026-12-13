import { describe as suite, expect, it } from 'vitest';
import { NoteEditor, canMoveRow, canSortRows, deleteColIn, deleteRowIn, insertColIn, insertRowIn, mergeCells, readCells, readTable, resolveJoins, serializeTable, tableJoins, unmergeCell } from '../src/index';

function make(text: string, cursor?: number): { ed: NoteEditor; el: HTMLElement } {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const ed = new NoteEditor({ parent: el });
  ed.load(text);
  ed.view.dispatch({ selection: { anchor: cursor ?? text.length } });
  return { ed, el };
}

const rowsOf = (text: string): string[][] =>
  text.split('\n').filter((l) => l.trim().startsWith('|') && !/^\|[\s:|-]+\|$/.test(l.trim())).map((l) => l.trim().slice(1, -1).split('|').map((c) => c.trim()));

suite('which places make which cells', () => {
  it('reads < as joining the cell before and ^ the cell above, chains included', () => {
    const j = resolveJoins([
      ['Region', '2025', '<'],
      ['North', '120', '26'],
      ['^', '<', 'x'],
    ]);
    expect(j.span[0]![1]).toEqual([1, 2]);
    expect(j.span[0]![2]).toBeNull();
    // `^` then `<` under a cell one column wide makes no rectangle: the joins of that cell are undone
    expect(j.bad[2]![1]).toBe(true);
    expect(j.span[2]![0]).toEqual([1, 1]);
    expect(j.bad[2]![0]).toBe(true);
  });

  it('makes a cell two rows tall and two columns wide', () => {
    const j = resolveJoins([['H', 'I', 'J'], ['a', '<', 'b'], ['^', '^', 'c'], ['d', 'e', 'f']]);
    expect(j.span[1]![0]).toEqual([2, 2]);
    expect(j.owner[2]![1]).toEqual([1, 0]);
    expect(j.any).toBe(true);
  });

  it('never joins across the header line, nor from the first column or row', () => {
    const j = resolveJoins([['<', 'B'], ['^', 'x']]);
    expect(j.bad[0]![0]).toBe(true);
    expect(j.bad[1]![0]).toBe(true);
    expect(j.any).toBe(false);
  });
});

suite('merging and unmerging in the model', () => {
  it('merges a block, keeping all its text, and writes < and ^', () => {
    const m = readTable('| A | B | C |\n| - | - | - |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |')!;
    mergeCells(m, 1, 0, 2, 1);
    expect(m.joins).toBe(true);
    expect(m.rows).toEqual([['1 2 4 5', '<', '3'], ['^', '<', '6']]);
    expect(tableJoins(m).span[1]![0]).toEqual([2, 2]);
    unmergeCell(m, 1, 0);
    expect(m.rows).toEqual([['1 2 4 5', '', '3'], ['', '', '6']]);
  });

  it('escapes a cell that held < as text when the table starts reading joins', () => {
    const m = readTable('| A | B |\n| - | - |\n| < | x |\n| y | z |')!;
    mergeCells(m, 2, 0, 2, 1);
    expect(m.rows[0]![0]).toBe('\\<');
    expect(readCells(m)[1]![0]).toBe('<');
  });

  it('grows a merged cell when a row or column goes in across it, and keeps its text when its first row or column goes', () => {
    const m = readTable('| A | B | C |\n| - | - | - |\n| a | < | b |\n| ^ | ^ | c |', true)!;
    insertRowIn(m, 2);
    expect(tableJoins(m).span[1]![0]).toEqual([3, 2]);
    insertColIn(m, 1);
    expect(tableJoins(m).span[1]![0]).toEqual([3, 3]);
    expect(m.head[1]).toBe('Column 4');
    deleteRowIn(m, 1);
    expect(m.rows[0]![0]).toBe('a');
    expect(tableJoins(m).span[1]![0]).toEqual([2, 3]);
    deleteColIn(m, 0);
    expect(m.rows[0]![0]).toBe('a');
    expect(tableJoins(m).span[1]![0]).toEqual([2, 2]);
  });

  it('will not sort or move rows through a cell that takes several rows', () => {
    const m = readTable('| A | B |\n| - | - |\n| a | 1 |\n| ^ | 2 |\n| c | 3 |', true)!;
    expect(canSortRows(m)).toBe(false);
    expect(canMoveRow(m, 3, 1)).toBe(false);
    const flat = readTable('| A | B |\n| - | - |\n| a | < |\n| c | 3 |', true)!;
    expect(canSortRows(flat)).toBe(true);
  });
});

const FENCED = 'Intro\n\n::: table\n| Region | 2025 | <   |\n| :--    | --:  | --: |\n| North  | 120  | 26  |\n| ^      | 80   | 18  |\n| \\<     | 1    | 2   |\n:::\n\nend';

suite('merged cells in the grid', () => {
  it('draws a joined cell across its places in a ::: table block', () => {
    const { el } = make(FENCED);
    const year = el.querySelector<HTMLTableCellElement>('[data-r="0"][data-c="1"]')!;
    expect(year.colSpan).toBe(2);
    expect(el.querySelector('[data-r="0"][data-c="2"]')).toBeNull();
    expect(el.querySelector<HTMLTableCellElement>('[data-r="1"][data-c="0"]')!.rowSpan).toBe(2);
    expect(el.querySelector('[data-r="3"][data-c="0"]')!.textContent).toBe('<');
  });

  it('shows < and ^ as text in a table outside such a block', () => {
    const { el } = make('| A | B |\n| - | - |\n| 1 | < |\n\nend');
    expect(el.querySelector('[data-r="1"][data-c="1"]')!.textContent).toBe('<');
  });

  it('merges selected cells from the button, putting the table in a ::: table block', () => {
    const { ed, el } = make('Intro\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\nend');
    el.querySelectorAll<HTMLElement>('[data-grip="row"] button')[1]!.click(); // the body row
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    const merge = el.querySelector<HTMLButtonElement>('.cm-table-merge')!;
    expect(merge.hidden).toBe(false);
    merge.click();
    expect(ed.text()).toMatch(/::: table\n\| A +\| B +\|\n[^\n]+\n\| 1 2 \| < +\|\n:::\n\nend/);
    expect(el.querySelector<HTMLTableCellElement>('[data-r="1"][data-c="0"]')!.colSpan).toBe(2);
  });

  it('will not merge a header cell with one below it', () => {
    const { el } = make(FENCED);
    el.querySelectorAll<HTMLElement>('[data-grip="col"] button')[2]!.click();
    const item = [...document.querySelectorAll<HTMLButtonElement>('.cm-table-menu-item')].find((b) => b.textContent === 'Merge cells')!;
    expect(item.disabled).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  });

  it('unmerges a merged cell from its right-click menu', () => {
    const { ed, el } = make(FENCED);
    const cell = el.querySelector<HTMLElement>('[data-r="1"][data-c="0"]')!;
    cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    [...document.querySelectorAll<HTMLElement>('.cm-table-menu-item')].find((b) => b.textContent === 'Unmerge cells')!.click();
    const rows = rowsOf(ed.text());
    expect(rows[2]).toEqual(['', '80', '18']);
    expect(rows[0]).toEqual(['Region', '2025', '<']); // the other merged cell is left as it was
  });

  it('keeps a cell typed as < text, escaped', () => {
    const { ed, el } = make(FENCED);
    const cell = el.querySelector<HTMLElement>('[data-r="2"][data-c="1"]')!;
    cell.focus();
    cell.textContent = '^';
    cell.dispatchEvent(new Event('input', { bubbles: true }));
    expect(rowsOf(ed.text())[2]).toEqual(['^', '\\^', '18']);
  });

  it('writes the table back unchanged when nothing is changed', () => {
    const m = readTable('| A | < |\n| - | - |\n| \\^ | x |', true)!;
    expect(readTable(serializeTable(m), true)).toEqual(m);
  });
});
