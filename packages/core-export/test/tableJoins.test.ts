import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, parseDoc, renderDocx, renderHtml, renderOdt, type Block } from '../src/index';

const MD = `Before

::: table
| Region | 2025 | <   | 2026 | <   |
|:--|--:|--:|--:|--:|
| North  | 120  | 26  | 140  | 31  |
| ^      | 80   | 18  | no figures | < |
| \\<    | ^    | x   | y | z |
:::

| A | B |
| - | - |
| < | ^ |
`;

type Table = Extract<Block, { t: 'table' }>;
const tables = (md: string): Table[] => parseDoc(md).flatMap((b) => (b.t === 'div' ? b.blocks : [b])).filter((b): b is Table => b.t === 'table');

describe('joined table cells in the exports', () => {
  it('reads which cells are joined in a ::: table block, and nowhere else', () => {
    const [joined, plain] = tables(MD);
    expect(joined!.spans![0]).toEqual([[1, 1], [1, 2], null, [1, 2], null]);
    expect(joined!.spans![1]![0]).toEqual([2, 1]);
    expect(joined!.spans![2]![3]).toEqual([1, 2]);
    // `\<` is the text <; the ^ beside it makes 80 two rows tall, and holds nothing itself
    expect(joined!.rows[2]![0]).toEqual([{ text: '<' }]);
    expect(joined!.spans![2]![1]).toEqual([2, 1]);
    expect(joined!.spans![3]![1]).toBeNull();
    expect(joined!.rows[2]![1]).toEqual([]);
    expect(plain!.spans).toBeUndefined();
    expect(plain!.rows[0]).toEqual([[{ text: '<' }], [{ text: '^' }]]);
  });

  it('writes rowspan and colspan in HTML, leaving out the places a cell takes', () => {
    const html = renderHtml(parseDoc(MD), BUILTIN_STYLES[0]!);
    expect(html).toContain('<th colspan="2" style="text-align:right">2025</th>');
    expect(html).toMatch(/<td rowspan="2" style="text-align:left">North<\/td>/);
    expect(html).toContain('<td colspan="2" style="text-align:right">no figures</td>');
  });

  it('writes spanned and covered cells in ODT', async () => {
    const zip = await JSZip.loadAsync(await renderOdt(parseDoc(MD), BUILTIN_STYLES[0]!));
    const xml = await zip.file('content.xml')!.async('string');
    expect(xml).toContain('table:number-columns-spanned="2"');
    expect(xml).toContain('table:number-rows-spanned="2"');
    expect(xml.match(/<table:covered-table-cell\/>/g)).toHaveLength(5);
  });

  it('writes merged cells in Word', async () => {
    const zip = await JSZip.loadAsync(await renderDocx(parseDoc(MD), BUILTIN_STYLES[0]!));
    const xml = await zip.file('word/document.xml')!.async('string');
    expect(xml).toContain('<w:gridSpan w:val="2"/>');
    expect(xml).toMatch(/<w:vMerge w:val="restart"\/>/);
    expect(xml).toMatch(/<w:vMerge w:val="continue"\/>|<w:vMerge\/>/);
  });
});
