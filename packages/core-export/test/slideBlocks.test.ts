import { describe, expect, it } from 'vitest';
import { buildSlides, hasSlideBlocks, parseDoc, setSlideLayout, slideBlocks, splitSlides, withoutSlides } from '../src/index';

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

describe('a block whose fence is not indented to the list item it follows', () => {
  const md = '10. Where we stand\n::: slide\n    # Title\n    Some text.\n:::\n11. Next\n';
  it('is not the item’s, and its lines are not code: in exports', () => {
    const blocks = parseDoc(md) as Array<{ t: string; classes?: string[]; blocks?: Array<{ t: string }> }>;
    expect(blocks.map((b) => b.t)).toEqual(['list', 'div', 'list']);
    expect(blocks[1]!.blocks!.map((b) => b.t)).toEqual(['heading', 'para']);
  });
  it('nor in slides', () => {
    expect(slideBlocks(md)).toEqual([{ open: 2, close: 5, indent: 4 }]);
    expect(buildSlides(md, { mode: 'blocks' }).map((s) => s.blocks.map((b) => b.kind))).toEqual([['title', 'text']]);
  });
});

describe('the Cyprian example: a block, separators, blank slides', () => {
  const owned = ['IV. Discuss.', '    A. Background.', '    B. Here is what.', '     ::: slide', '    Does he think', '    —Cyprian', '    ---', '    :::', '    C. Cyprian says.', ''].join('\n');
  it('a `---` right under a line of text ends the slide (it is not a heading’s underline), and white space after it is a blank slide', () => {
    expect(splitSlides(owned, 'blocks').map((g) => g.text.trim())).toEqual(['Does he think\n—Cyprian', '']);
    const slides = buildSlides(owned, { mode: 'blocks' });
    expect(slides.map((s) => s.blocks.map((b) => b.kind))).toEqual([['text'], []]);
  });
  it('blank slides: before a separator, between two, after the last, in a presentation too', () => {
    expect(splitSlides('---\npresentation: true\n---\n\n---\n# A\n---\n\n---\n# B\n---\n').map((g) => g.text.trim())).toEqual(['', '# A', '', '# B', '']);
    // a page with no separators has no blank slides, and footnote definitions after the last one are not a slide
    expect(splitSlides('---\npresentation: true\n---\n\n# A\n').length).toBe(1);
    expect(splitSlides('# A[^1]\n\n---\n\n[^1]: Note\n').map((g) => g.text.trim())).toEqual(['# A[^1]']);
  });
  it('a blank slide is drawn, and a layout can be given to it', async () => {
    const { BUILTIN_THEMES, placeSlide, renderSlidesHtml } = await import('../src/index');
    const md = '# A\n\n---\n\n---\n\n# B\n';
    const slides = buildSlides(md);
    expect(slides).toHaveLength(3);
    expect(placeSlide(slides[1]!, BUILTIN_THEMES[0]!).dropped).toEqual([]);
    const out = renderSlidesHtml(md, BUILTIN_THEMES[0]!);
    expect(out.slides).toHaveLength(3);
    expect(out.placed[1]!.regions.every((r) => r.blocks.length === 0)).toBe(true);
    expect(setSlideLayout(md, 1, 'section')).toContain('---\n\n:::: {layout=section}\n::::\n---');
  });
  it('in exports, the block whose fence is past the marker stays in the item, `+++` in it too; the list goes on', () => {
    const md = '1. Here.\n  ::: note\n  Inside.\n  +++\n  After.\n  :::\n2. Next\n';
    const blocks = parseDoc(md) as Array<{ t: string; items?: Array<{ blocks: Array<{ t: string; blocks?: Array<{ t: string }> }> }> }>;
    expect(blocks.map((b) => b.t)).toEqual(['list']);
    expect(blocks[0]!.items).toHaveLength(2);
    expect(blocks[0]!.items![0]!.blocks.map((b) => b.t)).toEqual(['para', 'div']);
  });
  it('and the one whose fence is under the marker breaks the list', () => {
    const md = '1. Here.\n::: note\n   Inside.\n:::\n1. Again\n';
    expect((parseDoc(md) as Array<{ t: string }>).map((b) => b.t)).toEqual(['list', 'div', 'list']);
  });
});

describe('a page without its slides', () => {
  const texts = (md: string): string => JSON.stringify(parseDoc(withoutSlides(md)));
  const kinds = (md: string): string => parseDoc(withoutSlides(md)).map((b) => b.t).join(' ');

  it('has nothing of the blocks in it, in a list item either, and leaves other pages as they are', () => {
    const t = texts(PAGE);
    for (const gone of ['One', 'Hello', 'Second', 'Third', 'In a list']) expect(t).not.toContain(gone);
    for (const kept of ['Notes', 'Some text.', 'More text.', 'Item']) expect(t).toContain(kept);
    const code = '# A\n\n```\n::: slide\nx\n:::\n```\n\n::: note\nslide\n:::\n';
    expect(withoutSlides(code)).toBe(code);
    expect(texts('A\n\n::: slide\nnever closed\n')).not.toContain('never closed');
    expect(texts(':::: note\nin\n\n::: slide\nout\n:::\n\nafter\n::::\n\nlast')).toMatch(/in.*after.*last/);
  });

  it('keeps what stood on either side apart', () => {
    expect(kinds('one\n::: slide\nx\n:::\ntwo')).toBe('para para');
    expect(kinds('1. a\n\n::: slide\nx\n:::\n\n1. b')).toBe('list list');
  });

  it('leaves no empty page where a block stood between page breaks', () => {
    const S = '::: slide\nx\n:::';
    expect(kinds(`a\n\n+++\n\n${S}\n\n+++\n\nb`)).toBe('para pagebreak para');
    expect(kinds(`a\n\n+++\n\n${S}\n\n+++\n\n${S}\n\n+++\n\nb`)).toBe('para pagebreak para');
    expect(kinds(`a\n\n---\n\n${S}\n\n---\n\nb`)).toBe('para hr para');
    expect(kinds(`a\n\n+++\n\n${S}\n`)).toBe('para');
    expect(kinds(`a\n\n+++\n\n${S}\n\n+++\n\n${S}\n`)).toBe('para');
    expect(kinds(`---\nx: 1\n---\n\n${S}\n\n+++\n\nb`)).toBe('para');
    expect(kinds(`a\n\n+++\n\n${S}\n\nb`)).toBe('para pagebreak para'); // the one break is still a break
    expect(withoutSlides(`---\nx: 1\n---\n${S}\n`)).toMatch(/^---\nx: 1\n---\n/);
  });

  it('keeps a footnote, a link or an abbreviation that the rest of the page uses, and prints no note of a slide', () => {
    const md = 'The LXX[^a] and [this][l].\n\n::: slide\n# S[^note]\n\n[^note]: Pause.\n\n[^a]: Kept\n    on.\n\n    Second part.\n\nSlide text.\n\n[l]: https://example.com\n*[LXX]: Septuagint\n:::\n\nEnd.\n';
    const t = texts(md);
    expect(withoutSlides(md)).toContain('[l]: https://example.com');
    for (const kept of ['Kept', 'on.', 'Second part.', 'Septuagint', 'End.']) expect(t).toContain(kept);
    for (const gone of ['Pause', 'Slide text', 'no text']) expect(t).not.toContain(gone);
  });

  it('has no headings of slides in its table of contents', () => {
    const toc = parseDoc(withoutSlides('${toc()}\n\n# A\n\n::: slide\n# B\n:::\n\n# C')).find((b) => b.t === 'toc');
    expect(toc && toc.t === 'toc' && toc.entries.map((e) => e.text)).toEqual(['A', 'C']);
  });
});
