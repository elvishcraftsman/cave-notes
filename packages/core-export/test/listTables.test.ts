import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, parseDoc, renderDocx, renderHtml, renderOdt, type Block } from '../src/index';

const MD = `::: table
- - Region
  - Notes
- - North
  - ### Summary
    First paragraph.

    - one
    - two
- - ^
  -
- - South
  - <
- - \\<
  - plain
<!-- cave-table: align=,right vertical=r1,c1 -->
:::

| A | B |
| - | - |
| 1 | 2 |
<!-- cave-table: vertical=c2 -->
`;

type Table = Extract<Block, { t: 'table' }>;
const tables = (md: string): Table[] => parseDoc(md).flatMap((b) => (b.t === 'div' ? b.blocks : [b])).filter((b): b is Table => b.t === 'table');

describe('list tables in the exports', () => {
  it('reads a ::: table block holding a list of rows as a table whose cells are blocks', () => {
    const [t] = tables(MD);
    expect(t!.cells).toHaveLength(5);
    expect(t!.head).toEqual([[{ text: 'Region' }], [{ text: 'Notes' }]]);
    const notes = t!.cells![1]![1]!;
    expect(notes.map((b) => b.t)).toEqual(['heading', 'para', 'list']);
    // the text of the cell, for whatever reads text only: a line break between the blocks
    expect(t!.rows[0]![1]!.map((i) => i.text || (i.br ? '|' : ''))).toEqual(['Summary', '|', 'First paragraph.', '|', 'one', '|', 'two']);
    expect(t!.align).toEqual([null, 'right']);
  });

  it('joins cells of only < or ^, and keeps an escaped mark as text', () => {
    const [t] = tables(MD);
    expect(t!.spans![1]![0]).toEqual([2, 1]);
    expect(t!.spans![2]![0]).toBeNull();
    expect(t!.spans![3]![0]).toEqual([1, 2]);
    expect(t!.spans![3]![1]).toBeNull();
    expect(t!.rows[3]![0]).toEqual([{ text: '<' }]);
  });

  it('reads the vertical rows and columns of both kinds of table', () => {
    const [list, pipe] = tables(MD);
    expect(list!.vrows).toEqual([true]);
    expect(list!.vcols).toEqual([true]);
    expect(pipe!.vcols).toEqual([false, true]);
    expect(pipe!.vrows).toBeUndefined();
    expect(tables('| A |\n| - |\n| 1 |\n\n<!-- cave-table: vertical=c1 -->\n')[0]!.vcols).toBeUndefined();
  });

  it('is a plain list anywhere but in a ::: table block', () => {
    const doc = parseDoc('- - a\n  - b\n');
    expect(doc[0]!.t).toBe('list');
  });

  it('writes blocks in the cells and vertical cells in HTML', () => {
    const html = renderHtml(parseDoc(MD), BUILTIN_STYLES[0]!);
    expect(html).toMatch(/<td rowspan="2"[^>]*><p>North<\/p><\/td>|<td rowspan="2"[^>]*>.*North/);
    expect(html).toContain('<h3>Summary</h3><p>First paragraph.</p><ul>');
    expect(html).toContain('<th class="cn-vertical">');
    expect(html).toMatch(/\.cn-vertical\{writing-mode:vertical-rl;transform:rotate\(180deg\)/);
  });

  it('writes blocks in the cells and vertical cells in Word', async () => {
    const zip = await JSZip.loadAsync(await renderDocx(parseDoc(MD), BUILTIN_STYLES[0]!));
    const xml = await zip.file('word/document.xml')!.async('string');
    expect(xml).toContain('<w:textDirection w:val="btLr"/>');
    expect(xml).toContain('Summary');
    expect(xml).toContain('First paragraph.');
  });

  it('writes blocks in the cells and vertical cells in ODT', async () => {
    const zip = await JSZip.loadAsync(await renderOdt(parseDoc(MD), BUILTIN_STYLES[0]!));
    const xml = await zip.file('content.xml')!.async('string');
    expect(xml).toContain('table:style-name="CellHeadV"');
    expect(xml).toContain('style:name="CellV"');
    expect(xml).toMatch(/<table:table-cell[^>]*><text:h[^>]*>Summary<\/text:h>/);
  });
});
