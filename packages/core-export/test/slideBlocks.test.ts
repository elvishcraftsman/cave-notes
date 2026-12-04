import { describe, expect, it } from 'vitest';
import { buildSlides, hasSlideBlocks, parseDoc, setSlideLayout, slideBlocks, splitSlides } from '../src/index';

const PAGE = [
  '---', // 1
  'presentationTheme: Clean', // 2
  '---', // 3
  '# Notes', // 4
  '', // 5
  'Some text.', // 6
  '', // 7
  '::: slide', // 8
  '# One', // 9
  'Hello', // 10
  '', // 11
  '---', // 12
  '', // 13
  'Second', // 14
  '# Third', // 15
  ':::', // 16
  '', // 17
  'More text.', // 18
  '', // 19
  '1. Item', // 20
  '   ::: {.slide}', // 21
  '   # In a list', // 22
  '   :::', // 23
].join('\n');

describe('slides in `::: slide` blocks of a page that is not a presentation', () => {
  it('finds the blocks, indented ones too, and not in code', () => {
    expect(slideBlocks(PAGE)).toEqual([
      { open: 8, close: 16, indent: 0 },
      { open: 21, close: 23, indent: 3 },
    ]);
    expect(hasSlideBlocks(PAGE)).toBe(true);
    expect(hasSlideBlocks('```\n::: slide\n# no\n:::\n```\n')).toBe(false);
    expect(hasSlideBlocks('::: note\nslide\n:::\n')).toBe(false);
  });

  it('cuts only the blocks into slides, as a presentation is cut', () => {
    const segs = splitSlides(PAGE, 'blocks');
    expect(segs.map((g) => [g.from, g.to])).toEqual([
      [9, 11],
      [13, 14],
      [15, 15],
      [22, 22],
    ]);
    // the lines of a block in a list item lose the list's indent
    expect(segs[3]!.text).toBe('# In a list');
    const slides = buildSlides(PAGE, { mode: 'blocks' });
    expect(slides.map((s) => s.blocks.map((b) => b.kind))).toEqual([['title', 'text'], ['text'], ['title'], ['title']]);
  });

  it('cuts the whole page when it is a presentation (a `::: slide` block is then one block, as any other)', () => {
    expect(splitSlides(PAGE)[0]).toMatchObject({ from: 4 });
    expect(splitSlides(PAGE)[0]!.text).toContain('Some text.');
    // a `---` inside a `::: name` block starts a new slide in a presentation too (the docs say so)
    expect(splitSlides(PAGE).map((g) => g.from)).toEqual([4, 13]);
  });

  it('a block left open runs to the end of the page', () => {
    expect(slideBlocks('Intro\n\n::: slide\n# A')).toEqual([{ open: 3, close: 5, indent: 0 }]);
    expect(splitSlides('Intro\n\n::: slide\n# A', 'blocks').map((g) => g.text)).toEqual(['# A']);
  });

  it('a slide holding left and right blocks, and a slide block holding a layout, close in the right places', () => {
    const md = '::: slide\n:::: {layout=compare}\n# Two\n::: left\nA\n:::\n::: right\nB\n:::\n::::\n:::\n\nAfter';
    expect(slideBlocks(md)).toEqual([{ open: 1, close: 11, indent: 0 }]);
    const [s] = buildSlides(md, { mode: 'blocks' });
    expect(s!.manual).toBe('compare');
    expect(s!.blocks.map((b) => b.kind)).toEqual(['title', 'text-left', 'text-right']);
  });

  it('gives a slide in a block of a list item a layout at the block’s indent', () => {
    const out = setSlideLayout(PAGE, 3, 'section', 'blocks').split('\n');
    expect(out.slice(20, 25)).toEqual(['   ::: {.slide}', '   :::: {layout=section}', '   # In a list', '   ::::', '   :::']);
    expect(setSlideLayout(setSlideLayout(PAGE, 3, 'section', 'blocks'), 3, null, 'blocks')).toBe(PAGE);
  });
});

describe('`::: name` blocks in list items, in exports', () => {
  it('are blocks of the item', () => {
    const blocks = parseDoc('5. Where we stand\n   ::: note\n   Inside.\n   :::\n6. Next\n');
    const list = blocks[0]!;
    expect(list.t).toBe('list');
    const items = (list as { items: Array<{ blocks: Array<{ t: string; classes?: string[] }> }> }).items;
    expect(items).toHaveLength(2);
    expect(items[0]!.blocks.map((b) => b.t)).toEqual(['para', 'div']);
    expect(items[0]!.blocks[1]!.classes).toEqual(['note']);
  });
});
