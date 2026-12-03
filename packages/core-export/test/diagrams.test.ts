import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, cleanStyleSet, diagramKey, diagramSources, exportPage, parseDoc, renderHtml, renderSlidesHtml, BUILTIN_THEMES, type DiagramImage } from '../src/index';

// a 1×1 PNG
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const FLOW = 'flowchart TD\n  A --> B';
const SEQ = 'sequenceDiagram\n  A->>B: hi';
const MD = `# Page\n\nBefore.\n\n\`\`\`mermaid\n${FLOW}\n\`\`\`\n\n- item\n\n  \`\`\`mermaid\n  ${SEQ.replace('\n', '\n  ')}\n  \`\`\`\n\n\`\`\`js\nx()\n\`\`\`\n`;
const img = (over: Partial<DiagramImage> = {}): DiagramImage => ({ svg: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><text>A &amp; B</text></svg>', png: PNG, width: 200, height: 100, ...over });
const style = cleanStyleSet(BUILTIN_STYLES[0]!);

describe('diagrams in exports', () => {
  it('finds the text of every diagram, nested ones too, and no other code', () => {
    expect(diagramSources(MD)).toEqual([FLOW, SEQ]);
    expect(diagramKey('a\n\n  ')).toBe('a');
  });

  it('a diagram with a picture becomes a diagram block; without one it stays code', () => {
    const with_ = parseDoc(MD, { diagrams: { [FLOW]: img() } });
    expect(with_.find((b) => b.t === 'diagram')).toMatchObject({ t: 'diagram', lang: 'mermaid', source: FLOW });
    expect(parseDoc(MD).some((b) => b.t === 'diagram')).toBe(false);
    expect(parseDoc(MD).some((b) => b.t === 'code' && b.lang === 'mermaid')).toBe(true);
    // the nested one is drawn too
    const list = parseDoc(MD, { diagrams: { [FLOW]: img(), [SEQ]: img() } }).find((b) => b.t === 'list');
    expect(list?.t === 'list' && list.items[0]!.blocks.some((b) => b.t === 'diagram')).toBe(true);
  });

  it('HTML (and so PDF) shows the SVG as a picture of its own', () => {
    const html = renderHtml(parseDoc(MD, { diagrams: { [FLOW]: img() } }), style, { title: 'T' });
    expect(html).toContain('<figure class="diagram"><img src="data:image/svg+xml;charset=utf-8,%3Csvg');
    expect(html).toContain('width="200" height="100"');
    expect(html).not.toContain('flowchart TD');
  });

  it('Word gets the PNG, sized to fit the page', async () => {
    const zip = await JSZip.loadAsync((await exportPage(MD, 'docx', style, 'T', { [FLOW]: img({ width: 4000, height: 1000 }) })) as Uint8Array);
    const media = Object.keys(zip.files).filter((f) => f.startsWith('word/media/') && !f.endsWith('/'));
    expect(media).toHaveLength(1);
    const doc = await zip.file('word/document.xml')!.async('string');
    const cx = Number(/<wp:extent cx="(\d+)"/.exec(doc)![1]);
    // A4 with its margins is well under 4000px (EMU: 9525 to a pixel)
    expect(cx / 9525).toBeLessThan(800);
    // its text is the picture's description, not printed
    expect(doc).not.toMatch(/<w:t[^>]*>flowchart TD/);
    expect(doc).toContain('descr="flowchart TD');
  });

  it('OpenDocument gets the PNG in Pictures, listed in the manifest', async () => {
    const zip = await JSZip.loadAsync((await exportPage(MD, 'odt', style, 'T', { [FLOW]: img(), [SEQ]: img() })) as Uint8Array);
    expect(zip.file('Pictures/diagram-1.png')).toBeTruthy();
    expect(zip.file('Pictures/diagram-2.png')).toBeTruthy();
    const manifest = await zip.file('META-INF/manifest.xml')!.async('string');
    expect(manifest).toContain('manifest:full-path="Pictures/diagram-2.png" manifest:media-type="image/png"');
    const content = await zip.file('content.xml')!.async('string');
    expect(content).toContain('<draw:image xlink:href="Pictures/diagram-1.png"');
    expect(content).toContain('xmlns:draw=');
  });

  it('Word and OpenDocument print the text of a diagram that has no PNG', async () => {
    const docx = await JSZip.loadAsync((await exportPage(MD, 'docx', style, 'T', { [FLOW]: img({ png: undefined }) })) as Uint8Array);
    expect(await docx.file('word/document.xml')!.async('string')).toContain('flowchart TD');
    const odt = await JSZip.loadAsync((await exportPage(MD, 'odt', style, 'T', { [FLOW]: img({ png: undefined }) })) as Uint8Array);
    expect(await odt.file('content.xml')!.async('string')).toContain('flowchart TD');
  });

  it('slides show the diagram', () => {
    const { html } = renderSlidesHtml(`# One\n\n\`\`\`mermaid\n${FLOW}\n\`\`\`\n`, BUILTIN_THEMES[0]!, { diagrams: { [FLOW]: img() } });
    expect(html).toContain('<figure class="diagram">');
  });
});
