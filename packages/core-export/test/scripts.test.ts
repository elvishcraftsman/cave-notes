import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, parseDoc, renderDocx, renderHtml, renderOdt, type Block, type Inline } from '../src/index';

const MD = 'Einstein: E = mc<sup>2</sup>, water is H<sub>2</sub>O, and a <kbd>key</kbd>.\n';
const para = (md: string): Inline[] => (parseDoc(md).find((b) => b.t === 'para') as Extract<Block, { t: 'para' }>).inlines;

describe('superscript and subscript in the exports', () => {
  it('reads <sup> and <sub> as raised and lowered text, other tags as their text', () => {
    const ins = para(MD);
    expect(ins.find((i) => i.text === '2' && i.sup)).toBeTruthy();
    expect(ins.find((i) => i.text === '2' && i.sub)).toBeTruthy();
    expect(ins.map((i) => i.text).join('')).toBe('Einstein: E = mc2, water is H2O, and a key.');
  });

  it('writes them in HTML, Word and OpenDocument', async () => {
    const html = renderHtml(parseDoc(MD), BUILTIN_STYLES[0]!);
    expect(html).toContain('mc<sup>2</sup>');
    expect(html).toContain('H<sub>2</sub>O');
    const docx = await (await JSZip.loadAsync(await renderDocx(parseDoc(MD), BUILTIN_STYLES[0]!))).file('word/document.xml')!.async('string');
    expect(docx).toContain('<w:vertAlign w:val="superscript"/>');
    expect(docx).toContain('<w:vertAlign w:val="subscript"/>');
    const odt = await (await JSZip.loadAsync(await renderOdt(parseDoc(MD), BUILTIN_STYLES[0]!))).file('content.xml')!.async('string');
    expect(odt).toContain('style:text-position="super 58%"');
    expect(odt).toContain('style:text-position="sub 58%"');
  });
});
