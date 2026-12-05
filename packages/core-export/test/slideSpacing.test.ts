import { describe, expect, it } from 'vitest';
import { BUILTIN_THEMES, cleanTheme, fitSize, headingEm, parseDoc, themeHeadingFit, renderSlidesHtml, slideCss, themeToYaml, themeWarnings, themesFromConfig } from '../src/index';

const clean = BUILTIN_THEMES[0]!;

describe('spacing in slide themes', () => {
  it('reads lineHeight, spaceAfter, firstLineIndent and list on a theme', () => {
    const t = cleanTheme('T', { lineHeight: 1.5, spaceAfter: '0.6em', firstLineIndent: '1em', list: { spacing: '0.2em', indent: '1.6em' } });
    expect(t.lineHeight).toBe(1.5);
    expect(t.spaceAfter).toEqual({ n: 0.6, unit: 'em' });
    expect(t.firstLineIndent).toEqual({ n: 1, unit: 'em' });
    expect(t.itemSpacing).toEqual({ n: 0.2, unit: 'em' });
    expect(t.listIndent).toEqual({ n: 1.6, unit: 'em' });
  });

  it('takes a bare number or pt as points, as an export style does', () => {
    expect(cleanTheme('T', { spaceAfter: 12 }).spaceAfter).toEqual({ n: 12, unit: 'pt' });
    expect(cleanTheme('T', { spaceAfter: '18pt' }).spaceAfter).toEqual({ n: 18, unit: 'pt' });
  });

  it('leaves out what it cannot read', () => {
    const t = cleanTheme('T', { lineHeight: 'tall', spaceAfter: '2cm', list: { spacing: 'wide' } });
    expect(t.lineHeight).toBeUndefined();
    expect(t.spaceAfter).toBeUndefined();
    expect(t.itemSpacing).toBeUndefined();
  });

  it('accepts the body: block of an export style', () => {
    const t = cleanTheme('T', { body: { font: 'Crimson Pro', size: '40pt', color: '#202020', lineHeight: 1.4, spaceAfter: '0.5em', indent: '1em' } });
    expect(t.font).toBe('Crimson Pro');
    expect(t.sizePt).toBe(40);
    expect(t.color).toBe('#202020');
    expect(t.lineHeight).toBe(1.4);
    expect(t.spaceAfter).toEqual({ n: 0.5, unit: 'em' });
    expect(t.firstLineIndent).toEqual({ n: 1, unit: 'em' });
  });

  it('lets a setting at the top win over body:', () => {
    expect(cleanTheme('T', { lineHeight: 1.6, body: { lineHeight: 1.2 } }).lineHeight).toBe(1.6);
  });

  it('inherits spacing from base: and can override it', () => {
    const all = themesFromConfig({ Airy: { lineHeight: 1.6, spaceAfter: '1em' }, Airier: { base: 'Airy', spaceAfter: '2em' } });
    const t = all.find((x) => x.name === 'Airier')!;
    expect(t.lineHeight).toBe(1.6);
    expect(t.spaceAfter).toEqual({ n: 2, unit: 'em' });
  });

  it('reads spacing on a region, keeping the rest of the region', () => {
    const t = cleanTheme('T', { layouts: { 'title-content': { regions: { body: { lineHeight: 1.1, spaceAfter: '0.3em', list: { spacing: 0 } } } } } });
    const body = t.layouts['title-content']!.regions.body!;
    expect(body.lineHeight).toBe(1.1);
    expect(body.spaceAfter).toEqual({ n: 0.3, unit: 'em' });
    expect(body.itemSpacing).toEqual({ n: 0, unit: 'pt' });
    expect(body.sizePt).toBe(52); // from Clean
  });

  it('is not a css warning: it carries over', () => {
    expect(themeWarnings(cleanTheme('T', { lineHeight: 1.5, layouts: { section: { regions: { title: { lineHeight: 1 } } } } }))).toEqual([]);
  });

  it('writes the spacing back as YAML', () => {
    const y = themeToYaml(cleanTheme('T', { lineHeight: 1.5, spaceAfter: 6, list: { spacing: '0.2em' }, layouts: { section: { regions: { title: { spaceAfter: '0.5em' } } } } }));
    expect(y).toContain('lineHeight: 1.5');
    expect(y).toContain('spaceAfter: 6');
    expect(y).toMatch(/list:\s*\n\s*spacing: 0.2em/);
    expect(y).not.toContain('itemSpacing');
    expect(y).not.toContain('unit:');
  });
});

describe('spacing in the slides', () => {
  it('keeps the old values when nothing is set', () => {
    const css = slideCss(clean);
    expect(css).toContain('--lh:1.25');
    expect(css).toContain('--para:1.875em');
    expect(css).toContain('--item:0.4em');
    expect(css).toContain('--list:1.3em');
  });

  it('puts a theme’s spacing in the slide CSS', () => {
    const css = slideCss(cleanTheme('T', { lineHeight: 1.5, spaceAfter: '0.75em', firstLineIndent: '2em', list: { spacing: '0.1em', indent: '2em' } }));
    expect(css).toContain('--lh:1.5');
    expect(css).toContain('--para:0.75em');
    expect(css).toContain('--indent:2em');
    expect(css).toContain('--item:0.1em');
    expect(css).toContain('--list:2em');
    // every box reads the line height itself, so one box can have its own
    expect(css).toMatch(/\.r \{[^}]*line-height: var\(--lh\)/);
  });

  it('puts a region’s spacing on its box', () => {
    const t = cleanTheme('T', { layouts: { 'title-content': { regions: { body: { lineHeight: 1.1, spaceAfter: '8pt' } } } } });
    const { html } = renderSlidesHtml('# Hi\n\nOne.\n\nTwo.\n', t);
    const body = /<div class="r r-body"[^>]*>/.exec(html)![0];
    expect(body).toContain('--lh:1.1');
    expect(body).toContain('--para:8pt');
    const title = /<div class="r r-title"[^>]*>/.exec(html)![0];
    expect(title).not.toContain('--lh');
  });

  it('fits text smaller when it is spaced more widely', () => {
    const blocks = parseDoc(Array.from({ length: 6 }, (_, i) => `Paragraph ${i} with a few words in it.`).join("\n\n"));
    const same = fitSize(blocks, 700, 700, 52);
    expect(fitSize(blocks, 700, 700, 52, {})).toBe(same);
    expect(fitSize(blocks, 700, 700, 52, { lineHeight: 1.25, spaceAfter: { n: 1.875, unit: 'em' } })).toBe(same);
    expect(fitSize(blocks, 700, 700, 52, { lineHeight: 2, spaceAfter: { n: 3, unit: 'em' } })).toBeLessThan(same);
    expect(fitSize(blocks, 700, 700, 52, { lineHeight: 1, spaceAfter: { n: 0, unit: 'em' } })).toBeGreaterThanOrEqual(same);
  });
});

describe('headings and body for the whole theme', () => {
  it('reads h1 … h6 as an export style writes them', () => {
    const t = cleanTheme('T', { h2: { font: 'Open Sans', size: '1.2em', color: '#7A1F1F', bold: false, italic: true, lineHeight: 1.05, before: '0.6em', after: 4 } });
    expect(t.headings?.[2]).toEqual({ font: 'Open Sans', size: { n: 1.2, unit: 'em' }, color: '#7a1f1f', bold: false, italic: true, lineHeight: 1.05, before: { n: 0.6, unit: 'em' }, after: { n: 4, unit: 'pt' } });
    expect(t.headings?.[1]).toBeUndefined();
  });

  it('takes a heading size in points at the theme’s fontSize, so it shrinks with the text', () => {
    const t = cleanTheme('T', { fontSize: 40, h1: { size: 60 } });
    expect(headingEm(t, 1)).toBe(1.5);
    expect(headingEm(t, 3)).toBe(1.12); // the default
  });

  it('puts the heading settings in the slide CSS, for text headings only', () => {
    const css = slideCss(cleanTheme('T', { h1: { size: '1.6em', color: '#123456', after: '0.2em', before: '0.5em' }, h3: { bold: false, italic: true } }));
    expect(css).toMatch(/:not\(\.r-caption\) h1 \{ font-size: 1\.6em;[^}]*margin: 0\.5em 0 0\.2em;[^}]*color: #123456 \}/);
    expect(css).toMatch(/h3 \{ font-size: 1\.12em; font-weight: 400; font-style: italic/);
    expect(css).toContain(':first-child { margin-top: 0 }');
  });

  it('keeps the old heading look when nothing is set', () => {
    const css = slideCss(clean);
    expect(css).toMatch(/h1 \{ font-size: 1\.4em; font-weight: 700; font-style: normal; line-height: 1\.15; margin: 0em 0 0\.4em \}/);
    expect(css).toMatch(/h2 \{ font-size: 1\.25em;/);
  });

  it('inherits headings from base: one setting at a time', () => {
    const all = themesFromConfig({ A: { h2: { color: '#111111', size: '1.3em' } }, B: { base: 'A', h2: { size: '1.1em' } } });
    expect(all.find((x) => x.name === 'B')!.headings?.[2]).toEqual({ color: '#111111', size: { n: 1.1, unit: 'em' } });
  });

  it('styles the title, subtitle and caption of every layout from the top of the theme', () => {
    const t = cleanTheme('T', { title: { font: 'Crimson Pro', color: '#8a3b12', lineHeight: 1.0, align: 'center', at: [0, 0, 1, 1] }, subtitle: { italic: true }, caption: { size: 28 } });
    for (const [name, l] of Object.entries(t.layouts)) {
      if (l.regions.title) {
        expect(l.regions.title.font, name).toBe('Crimson Pro');
        expect(l.regions.title.lineHeight, name).toBe(1);
        expect(l.regions.title.align, name).toBe('center');
      }
      if (l.regions.subtitle) expect(l.regions.subtitle.italic, name).toBe(true);
      if (l.regions.caption) expect(l.regions.caption.sizePt, name).toBe(28);
    }
    // where the box is, and what it holds, stay the layout's
    expect(t.layouts.section!.regions.title!.at).toEqual(clean.layouts.section!.regions.title!.at);
    // a layout's own setting still wins
    const u = cleanTheme('T', { title: { color: '#8a3b12' }, layouts: { section: { regions: { title: { color: '#000000' } } } } });
    expect(u.layouts.section!.regions.title!.color).toBe('#000000');
    expect(u.layouts['title-content']!.regions.title!.color).toBe('#8a3b12');
  });

  it('gives a title box its own line height', () => {
    const t = cleanTheme('T', { title: { lineHeight: 0.95 } });
    const { html } = renderSlidesHtml('# A title that is long enough to wrap onto a second line on the slide\n\nText.\n', t);
    expect(/<div class="r r-title"[^>]*>/.exec(html)![0]).toContain('--tlh:0.95');
    expect(slideCss(t)).toContain('line-height: var(--tlh, 1.15)');
  });

  it('reads justify from body:', () => {
    const t = cleanTheme('T', { body: { justify: true } });
    expect(t.justify).toBe(true);
    expect(slideCss(t)).toMatch(/:not\(\.r-quote\) \{ text-align: justify \}/);
    expect(slideCss(clean)).not.toMatch(/:not\(\.r-quote\) \{ text-align: justify \}/);
  });

  it('writes headings and justify back as YAML', () => {
    const y = themeToYaml(cleanTheme('T', { body: { justify: true }, h1: { size: '1.5em', after: 6 } }));
    expect(y).toContain('justify: true');
    expect(y).toMatch(/h1:\s*\n\s*size: 1.5em\s*\n\s*after: 6/);
  });

  it('fits text with large headings smaller than with small ones', () => {
    const md = Array.from({ length: 4 }, (_, i) => `## Heading ${i}\n\nA paragraph of words under it.`).join('\n\n');
    const blocks = parseDoc(md);
    const big = cleanTheme('Big', { h2: { size: '2em', before: '1em' } });
    const small = cleanTheme('Small', { h2: { size: '1em' } });
    expect(fitSize(blocks, 700, 500, 52, {}, themeHeadingFit(big))).toBeLessThan(fitSize(blocks, 700, 500, 52, {}, themeHeadingFit(small)));
  });

  it('does not count the gap after the last block', () => {
    const one = parseDoc('One line.');
    // one line at 1.25 × 1.05 fits a box just taller than that, whatever spaceAfter is
    expect(fitSize(one, 2000, 52 * 1.25 * 1.05 + 1, 52, { spaceAfter: { n: 5, unit: 'em' } })).toBe(52);
  });
});
