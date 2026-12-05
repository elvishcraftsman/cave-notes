import { describe, expect, it } from 'vitest';
import { BUILTIN_THEMES, cleanTheme, fitSize, parseDoc, renderSlidesHtml, slideCss, themeToYaml, themeWarnings, themesFromConfig } from '../src/index';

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
