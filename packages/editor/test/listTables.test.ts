import { describe as suite, expect, it } from 'vitest';
import { NoteEditor, deleteRowIn, insertColIn, insertRowIn, moveRowIn, needsBlocks, parseListTable, readTable, renderCellBlocks, serializeTable, sortTable, toListForm, toPipeForm, toggleVertical } from '../src/index';

function make(text: string, cursor?: number): { ed: NoteEditor; el: HTMLElement } {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const ed = new NoteEditor({ parent: el });
  ed.load(text);
  ed.view.dispatch({ selection: { anchor: cursor ?? text.length } });
  return { ed, el };
}

const LIST = '- - Region\n  - Notes\n- - North\n  - ### Summary\n    First paragraph.\n\n    - one\n    - two\n- - South\n  -';
const DOC = `Intro\n\n::: table\n${LIST}\n:::\n\nend`;

suite('list table text', () => {
  it('reads rows of cells, each cell Markdown of its own', () => {
    expect(parseListTable(LIST)).toEqual({
      head: ['Region', 'Notes'],
      rows: [['North', '### Summary\nFirst paragraph.\n\n- one\n- two'], ['South', '']],
    });
  });

  it('writes it back the same, and reads what it writes', () => {
    const m = readTable(LIST)!;
    expect(m.form).toBe('list');
    expect(m.joins).toBe(true);
    expect(serializeTable(m)).toBe(LIST);
    expect(readTable(serializeTable(m))).toEqual(m);
  });

  it('reads a row whose cells start on the next line, other markers, and short rows', () => {
    expect(parseListTable('-\n  - A\n  - B\n* * 1')).toEqual({ head: ['A', 'B'], rows: [['1', '']] });
    expect(parseListTable('text')).toBeNull();
  });

  it('tells which cells need a list table', () => {
    expect(needsBlocks('one line')).toBe(false);
    expect(needsBlocks('two\nlines')).toBe(false); // a pipe table writes these with <br>
    expect(needsBlocks('para\n\npara')).toBe(true);
    expect(needsBlocks('Title\n- a\n- b')).toBe(true);
    expect(needsBlocks('### Head\ntext')).toBe(true);
    expect(needsBlocks('# alone')).toBe(false);
  });

  it('turns a pipe table into a list table, keeping one-line cells as text', () => {
    const m = readTable('| A | B |\n| - | -: |\n| 1. Intro | < |\n| # 5 | x<br>y |')!;
    toListForm(m);
    expect(serializeTable(m)).toBe('- - A\n  - B\n- - 1\\. Intro\n  - \\<\n- - \\# 5\n  - x<br>y\n<!-- cave-table: align=,right -->');
    expect(readTable(serializeTable(m))!.align).toEqual([null, 'right']);
    expect(toPipeForm(m)).toBe(true);
    expect(serializeTable(m).split('\n')[1]).toMatch(/^\| -+ \| -+: \|$/);
    m.rows[0]![0] = 'a\n\nb';
    toListForm(m);
    expect(toPipeForm(m)).toBe(false);
  });
});

suite('vertical text', () => {
  it('is kept in the size comment, for rows and columns', () => {
    const m = readTable('| A | B |\n| - | - |\n| 1 | 2 |')!;
    toggleVertical(m, 'row', 0);
    toggleVertical(m, 'col', 1);
    const text = serializeTable(m);
    expect(text.split('\n').pop()).toBe('<!-- cave-table: vertical=r1,c2 -->');
    expect(readTable(text)).toEqual(m);
    toggleVertical(m, 'row', 0);
    toggleVertical(m, 'col', 1);
    expect(serializeTable(m)).not.toContain('cave-table');
  });

  it('moves with its rows and columns', () => {
    const m = readTable('| A | B |\n| - | - |\n| b | 1 |\n| a | 2 |\n<!-- cave-table: vertical=r2,c1 -->')!;
    insertColIn(m, 0);
    expect(m.vcols).toEqual([false, true, false]);
    insertRowIn(m, 1);
    expect(m.vrows).toEqual([false, false, true, false]);
    deleteRowIn(m, 1);
    expect(m.vrows).toEqual([false, true, false]);
    moveRowIn(m, 1, 2);
    expect(m.vrows).toEqual([false, false, true]);
    sortTable(m, 1, 'desc'); // b, a → the row holding b (vertical) goes first
    expect(m.rows.map((r) => r[1])).toEqual(['b', 'a']);
    expect(m.vrows).toEqual([false, true, false]);
  });

  it('draws the cells of a vertical row or column so', () => {
    const { el } = make('Intro\n\n| A | B |\n| - | - |\n| 1 | 2 |\n<!-- cave-table: vertical=c2 -->\n\nend', 0);
    expect(el.querySelector('[data-r="0"][data-c="1"]')!.classList.contains('cm-cell-vertical')).toBe(true);
    expect(el.querySelector('[data-r="1"][data-c="1"]')!.classList.contains('cm-cell-vertical')).toBe(true);
    expect(el.querySelector('[data-r="1"][data-c="0"]')!.classList.contains('cm-cell-vertical')).toBe(false);
  });

  it('is set from the column menu', () => {
    const { ed, el } = make('Intro\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\nend', 0);
    el.querySelectorAll<HTMLElement>('[data-grip="col"] button')[0]!.click();
    [...document.querySelectorAll<HTMLButtonElement>('.cm-table-menu-item')].find((b) => b.textContent === 'Vertical text')!.click();
    expect(ed.text()).toContain('| 1   | 2   |\n<!-- cave-table: vertical=c1 -->\n\nend');
  });
});

suite('list tables in the grid', () => {
  it('draws a list table as a grid whose cells show their blocks', () => {
    const { el } = make(DOC, 0);
    const cell = el.querySelector<HTMLElement>('[data-r="1"][data-c="1"]')!;
    expect(cell.querySelector('.cm-cell-h3')!.textContent).toBe('Summary');
    expect(cell.querySelector('.cm-cell-p')!.textContent).toBe('First paragraph.');
    expect([...cell.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['one', 'two']);
    // the fences stay text around the grid
    expect(el.querySelectorAll('.cm-table-wrap')).toHaveLength(1);
  });

  it('shows the Markdown while the cursor is in it', () => {
    const { el } = make(DOC, DOC.indexOf('Notes'));
    expect(el.querySelector('.cm-table-wrap')).toBeNull();
  });

  it('writes a cell typed in as the cell Markdown, indented under its marker', () => {
    const { ed, el } = make(DOC, 0);
    const cell = el.querySelector<HTMLElement>('[data-r="2"][data-c="1"]')!;
    cell.focus();
    cell.textContent = 'Line one\n\n- a';
    cell.dispatchEvent(new Event('input', { bubbles: true }));
    expect(ed.text()).toContain('- - South\n  - Line one\n\n    - a\n:::');
  });

  it('turns a pipe table into a list table when a cell gets paragraphs, as the cell is left', () => {
    const { ed, el } = make('Intro\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\nend', 0);
    const cell = el.querySelector<HTMLElement>('[data-r="1"][data-c="1"]')!;
    cell.focus();
    cell.textContent = 'one\ntwo';
    cell.dispatchEvent(new Event('input', { bubbles: true }));
    expect(ed.text()).toContain('| 1   | one<br>two |'); // more lines of text fit a pipe table
    cell.textContent = 'one\n\ntwo';
    cell.dispatchEvent(new Event('input', { bubbles: true }));
    cell.blur();
    expect(ed.text()).toBe('Intro\n\n::: table\n- - A\n  - B\n- - 1\n  - one\n\n    two\n:::\n\nend');
  });

  it('copies, duplicates and deletes a list table with its fences', () => {
    const { ed, el } = make(DOC, 0);
    el.querySelector<HTMLElement>('.cm-table-corner button')!.click();
    [...document.querySelectorAll<HTMLButtonElement>('.cm-table-menu-item')].find((b) => b.textContent === 'Duplicate table')!.click();
    expect(ed.text().split('::: table').length - 1).toBe(2);
    expect(ed.text()).toMatch(/:::\n\n::: table\n- - Region[\s\S]*:::\n\nend$/);
    el.querySelector<HTMLElement>('.cm-table-corner button')!.click();
    [...document.querySelectorAll<HTMLButtonElement>('.cm-table-menu-item')].find((b) => b.textContent === 'Delete table')!.click();
    expect(ed.text().split('::: table').length - 1).toBe(1);
  });

  it('writes a list table back as a pipe table from the table menu', () => {
    const { ed, el } = make('Intro\n\n::: table\n- - A\n  - B\n- - 1\n  - 2\n:::\n\nend', 0);
    el.querySelector<HTMLElement>('.cm-table-corner button')!.click();
    [...document.querySelectorAll<HTMLButtonElement>('.cm-table-menu-item')].find((b) => b.textContent === 'Write as pipe table')!.click();
    expect(ed.text()).toBe('Intro\n\n::: table\n| A   | B   |\n| --- | --- |\n| 1   | 2   |\n:::\n\nend');
  });
});

suite('cell blocks', () => {
  const draw = (md: string): HTMLElement => {
    const el = document.createElement('div');
    renderCellBlocks(el, md, (e, t) => (e.textContent = t));
    return el;
  };
  it('joins the lines of a paragraph, and breaks them at a trailing backslash', () => {
    expect(draw('a\nb').innerHTML).toBe('<div class="cm-cell-p">a b</div>');
    expect(draw('a\\\nb').querySelector('.cm-cell-p')!.textContent).toBe('a<br>b');
  });
  it('draws numbered lists from their first number, and quotes and code', () => {
    const el = draw('3. x\n4. y\n\n> quoted\n\n```\ncode\n```');
    expect(el.querySelector('ol')!.getAttribute('start')).toBe('3');
    expect(el.querySelector('blockquote')!.textContent).toBe('quoted');
    expect(el.querySelector('pre')!.textContent).toBe('code');
  });
});
