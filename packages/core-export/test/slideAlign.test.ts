import { describe, expect, it } from 'vitest';
import { divSpec } from '../src/doc';
import { BUILTIN_THEMES, buildSlides, parseDoc, slideCss, placeSlide, renderHtml, renderSlidesHtml, resolveNamed, BUILTIN_STYLES } from '../src/index';

const theme = BUILTIN_THEMES[0]!;
const quote = 'Does he think that he has Christ, who acts in opposition to Christ’s priests?';
const place = (md: string) => placeSlide(buildSlides(md)[0]!, theme);
const regionOf = (p: ReturnType<typeof place>, text: string) => p.regions.find((r) => JSON.stringify(r.blocks).includes(text));

describe('right and left on a slide: a column, or an alignment', () => {
  it('right-aligns a plain right block when the layout has no right column', () => {
    const p = place(`${quote}\n\n::: right\n—Cyprian\n:::\n`);
    expect(p.layoutName).toBe('content-only');
    const b = regionOf(p, 'Cyprian')!.blocks.find((x) => JSON.stringify(x).includes('Cyprian'))!;
    expect(b.styles).toEqual(['align-right']);
    const { html } = renderSlidesHtml(`${quote}\n\n::: right\n—Cyprian\n:::\n`, theme);
    expect(html).toContain('<div class="cn-align-right"><p>—Cyprian</p></div>');
  });

  it('still puts a plain right block in the right column when there is one', () => {
    const p = place(`# Two\n\n::: left\nThis side.\n:::\n\n::: right\nThat side.\n:::\n`);
    expect(p.layoutName).toBe('compare');
    const r = regionOf(p, 'That side')!;
    expect(r.name).toBe('right');
    expect(r.blocks[0]!.styles).toBeUndefined();
  });

  it('never moves align-right into a column, and never changes the layout', () => {
    const p = place(`# Two\n\n::: left\nThis side.\n:::\n\n::: align-right\nThat side.\n:::\n`);
    expect(p.layoutName).not.toBe('compare');
    const b = p.regions.flatMap((r) => r.blocks).find((x) => JSON.stringify(x).includes('That side'))!;
    expect(b.side).toBeUndefined();
    expect(b.styles).toEqual(['align-right']);
  });

  it('never aligns column-right: it is the column or nothing', () => {
    const p = place(`${quote}\n\n::: column-right\n—Cyprian\n:::\n`);
    const b = p.regions.flatMap((r) => r.blocks).find((x) => JSON.stringify(x).includes('Cyprian'))!;
    expect(b.side).toBe('right');
    expect(b.styles).toBeUndefined();
    const q = place(`# Two\n\n::: column-left\nThis side.\n:::\n\n::: column-right\nThat side.\n:::\n`);
    expect(q.layoutName).toBe('compare');
    expect(regionOf(q, 'That side')!.name).toBe('right');
  });

  it('reads the attribute forms {align=right} and {side=right}', () => {
    expect(divSpec('{align=right}').classes).toEqual(['align-right']);
    expect(divSpec('{.note side=left}').classes).toEqual(['note', 'column-left']);
    const p = place(`${quote}\n\n::: {align=center}\n—Cyprian\n:::\n`);
    expect(p.regions.flatMap((r) => r.blocks).find((x) => JSON.stringify(x).includes('Cyprian'))!.styles).toEqual(['align-center']);
  });

  it('shows center and noindent on slides too, and lets align- win over the side', () => {
    expect(place(`${quote}\n\n::: center\n—Cyprian\n:::\n`).regions.flatMap((r) => r.blocks).find((x) => JSON.stringify(x).includes('Cyprian'))!.styles).toEqual(['align-center']);
    expect(place(`${quote}\n\n::: right align-center\n—Cyprian\n:::\n`).regions.flatMap((r) => r.blocks).find((x) => JSON.stringify(x).includes('Cyprian'))!.styles).toEqual(['align-center']);
    expect(place(`${quote}\n\n::: noindent\nMore.\n:::\n`).regions.flatMap((r) => r.blocks).find((x) => JSON.stringify(x).includes('More'))!.styles).toEqual(['noindent']);
  });

  it('keeps differently aligned text apart', () => {
    const p = place(`${quote}\n\n::: align-right\n—Cyprian\n:::\n`);
    const body = p.regions.find((r) => r.name === 'body')!;
    expect(body.blocks.length).toBe(2);
  });
});

describe('the same names in an export', () => {
  it('align-left … align-justify are built-in paragraph styles', () => {
    const s = BUILTIN_STYLES[0]!;
    expect(resolveNamed(s, ['align-right']).align).toBe('right');
    expect(resolveNamed(s, ['align-center']).align).toBe('center');
    expect(resolveNamed(s, ['align-justify']).align).toBe('justify');
    expect(resolveNamed(s, ['align-left']).align).toBe('left');
  });

  it('a column block is ordinary text in an export', () => {
    const html = renderHtml(parseDoc('::: column-right\nText.\n:::\n'), BUILTIN_STYLES[0]!);
    expect(html).toContain('Text.');
    expect(resolveNamed(BUILTIN_STYLES[0]!, ['column-right']).align).toBeUndefined();
  });
});

describe('the quote box', () => {
  it('takes its italic from the box, so italic: false works', () => {
    expect(slideCss(BUILTIN_THEMES[0]!)).toMatch(/\.r\.r-quote blockquote \{[^}]*font-style: inherit/);
  });
});

describe('what the presenter pane is given', () => {
  it('has each slide with its note letters, and each slide’s notes', () => {
    const md = '# One\n\nText with a note.[^note]\n\n[^note]: Say this first.\n\n# Two\n\nNo notes here.\n';
    const r = renderSlidesHtml(md, BUILTIN_THEMES[0]!);
    expect(r.presenterSlides).toHaveLength(r.slides.length);
    expect(r.notes).toHaveLength(r.slides.length);
    expect(r.notes[0]).toContain('Say this first.');
    expect(r.notes[0]).toMatch(/data-l="a"/);
    expect(r.notes[1]).toBe('');
    expect(r.presenterSlides[0]).not.toBe(r.slides[0]); // the letter is there only for the presenter
  });
});
