import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, parseDoc, renderDocx, renderHtml, renderOdt, styleCss } from '../src/index';

const MD = '1. Opening\n2. # The sufficiency of Scripture\n3. Last\n';
const style = BUILTIN_STYLES[0]!;
const part = async (bytes: Uint8Array, name: string): Promise<string> => (await JSZip.loadAsync(bytes)).file(name)!.async('string');

describe('a heading that is the text of a list item', () => {
  it('HTML and PDF: a heading in the item, about the size of the text', () => {
    const html = renderHtml(parseDoc(MD), style, {});
    expect(html).toMatch(/<li><h1[^>]*>The sufficiency of Scripture<\/h1><\/li>/);
    const size = +(style.body.sizePt * 1.2).toFixed(2);
    expect(styleCss(style)).toContain(`li>h1:first-child{font-size:${size}pt;font-weight:700;margin:0`);
  });

  it('Word: the item’s own numbered line, bold and a little larger, at its outline level', async () => {
    const doc = await part(await renderDocx(parseDoc(MD), style), 'word/document.xml');
    const para = /<w:p>(?:(?!<w:p>)[\s\S])*?The sufficiency of Scripture[\s\S]*?<\/w:p>/.exec(doc)![0];
    expect(para).toContain('<w:numPr>');
    expect(para).toContain('<w:outlineLvl w:val="0"/>');
    expect(para).toContain('<w:b/>');
    expect(para).toContain(`<w:sz w:val="${Math.round(style.body.sizePt * 1.2 * 2)}"/>`);
    // no empty numbered line of its own before it
    expect((doc.match(/<w:numPr>/g) ?? []).length).toBe(3);
  });

  it('OpenDocument: a heading of the outline, in the list item', async () => {
    const content = await part(await renderOdt(parseDoc(MD), style), 'content.xml');
    expect(content).toMatch(/<text:list-item><text:h text:style-name="ListItem" text:outline-level="1">(?:<text:span text:style-name="LH1">)[\s\S]*The sufficiency of Scripture/);
    const styles = await part(await renderOdt(parseDoc(MD), style), 'styles.xml');
    expect(styles).toContain('style:name="LH1" style:family="text"');
  });
});
