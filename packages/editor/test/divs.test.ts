import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { divLines } from '../src/divs';

const lines = (doc: string) => divLines(EditorState.create({ doc }));

describe('fenced divs', () => {
  it('nest, and each closing line closes the innermost', () => {
    const l = lines('::: nocount\n# Bib\n::: hanging\nitem\n:::\nstill in the first\n:::\nafter');
    expect(l.map((x) => [x.line, x.kind])).toEqual([[1, 'open'], [2, 'body'], [3, 'open'], [4, 'body'], [5, 'close'], [6, 'body'], [7, 'close']]);
    expect(l[5]!.classes).toEqual(['nocount']);
  });

  it('a line of `::: :::` closes two blocks at once', () => {
    const l = lines('::: nocount\n# Bib\n::: hanging\nitem\n::: :::\nafter');
    expect(l.map((x) => [x.line, x.kind])).toEqual([[1, 'open'], [2, 'body'], [3, 'open'], [4, 'body'], [5, 'close']]);
    expect(l.some((x) => x.line === 6)).toBe(false);
  });

  it('a block can have several classes: `::: hanging nocount`', () => {
    const l = lines('::: hanging nocount\nitem\n:::');
    expect(l[1]!.classes).toEqual(['hanging', 'nocount']);
  });
});

describe('frames around styled blocks', () => {
  const classesOf = (doc: string): Map<number, string> => {
    const out = new Map<number, string>();
    for (const d of lines(doc)) out.set(d.line, String(d.depth) + (d.closes ? `/${d.closes}` : ''));
    return out;
  };

  it('knows how deep each line is, and how many blocks a fence closes', () => {
    expect([...classesOf('::: slide\n:::: {layout=compare}\n::: left\nA\n:::\n::::\n:::')]).toEqual([
      [1, '1'],
      [2, '2'],
      [3, '3'],
      [4, '3'],
      [5, '3/1'],
      [6, '2/1'],
      [7, '1/1'],
    ]);
    expect(lines('::: a\n::: b\nx\n::: :::')[3]).toMatchObject({ kind: 'close', depth: 2, closes: 2 });
  });

  it('draws the top of a frame on the open fence and its bottom on the close fence', async () => {
    const { divs } = await import('../src/divs');
    const state = EditorState.create({ doc: '::: note\ntext\n:::', extensions: [divs()] });
    const { EditorView } = await import('@codemirror/view');
    const found: string[] = [];
    for (const f of state.facet(EditorView.decorations)) {
      const set = typeof f === 'function' ? null : f;
      set?.between(0, state.doc.length, (from, _to, v) => {
        found.push(`${state.doc.lineAt(from).number}:${(v.spec as { class: string }).class}`);
      });
    }
    expect(found).toEqual([
      '1:cm-div-fence cm-div-framed cm-div-f1 cm-div-f1-top',
      '2:cm-div cm-div-note cm-div-framed cm-div-f1',
      '3:cm-div-fence cm-div-framed cm-div-f1 cm-div-f1-bottom',
    ]);
  });

  it('a fence indented to the text of a list item opens a block of the item; one indented further outside a list does not', () => {
    expect(lines('5. Where we stand\n   ::: slide\n   # A\n   :::\n6. Next').map((x) => [x.line, x.kind])).toEqual([[2, 'open'], [3, 'body'], [4, 'close']]);
    expect(lines('10. Ten\n    ::: note\n    x\n    :::').map((x) => x.kind)).toEqual(['open', 'body', 'close']);
    expect(lines('Text\n\n      ::: note\n      x\n      :::')).toEqual([]);
  });

  it('finds the slide blocks', async () => {
    const { slideBlockLines } = await import('../src/divs');
    const doc = EditorState.create({ doc: 'a\n::: slide\n::: left\nx\n:::\n:::\n::: note\n:::\n- i\n  ::: {.slide}\n  # B\n  :::' }).doc;
    expect(slideBlockLines(doc)).toEqual([
      { open: 2, close: 6 },
      { open: 10, close: 12 },
    ]);
    // one that nothing closes is text (as in Pandoc), not a block that takes in the rest of the page
    const open = EditorState.create({ doc: 'a\n::: slide\n# B\n- i\n  - ii' }).doc;
    expect(slideBlockLines(open)).toEqual([]);
  });
});

describe('styled blocks in list items', () => {
  it('start at the item’s text, with the list’s spaces hidden', async () => {
    const { computeDecorations, markdownSupport } = await import('../src/index');
    const doc = '5. Where we stand\n   ::: note\n   Inside.\n   :::\n6. Next\n';
    const state = EditorState.create({ doc, selection: { anchor: doc.length }, extensions: [markdownSupport()] });
    const styles = new Map<number, string>();
    const hidden: number[] = [];
    computeDecorations(state, [{ from: 0, to: doc.length }]).between(0, doc.length, (from, to, v) => {
      const spec = v.spec as { class?: string; attributes?: { style?: string } };
      if (v.constructor.name === 'LineDecoration' && spec.class?.includes('cm-li')) styles.set(state.doc.lineAt(from).number, `${spec.class}|${spec.attributes?.style ?? ''}`);
      if (spec.class === 'cm-list-indent') hidden.push(state.doc.lineAt(from).number);
    });
    for (const n of [2, 3, 4]) expect(styles.get(n)).toMatch(/^cm-li cm-li-div\|border-left:calc\(1\.4 \* var\(--cm-text-em, 1em\)\) solid transparent$/);
    expect(hidden).toEqual([2, 3, 4]);
  });
});

describe('a `:::` block after a list item', () => {
  const classes = async (doc: string): Promise<Map<number, string>> => {
    const { computeDecorations, markdownSupport } = await import('../src/index');
    const state = EditorState.create({ doc, selection: { anchor: doc.length }, extensions: [markdownSupport()] });
    const cls = new Map<number, string>();
    computeDecorations(state, [{ from: 0, to: doc.length }]).between(0, doc.length, (from, _to, v) => {
      const n = state.doc.lineAt(from).number;
      if (v.constructor.name === 'LineDecoration') cls.set(n, `${cls.get(n) ?? ''} ${(v.spec as { class?: string }).class ?? ''}`.trim());
    });
    return cls;
  };
  it('whose fence is not indented past the marker breaks the list: drawn outside it, its indented text not code', async () => {
    const doc = '5. Where we stand\n::: slide\n    # Title\n    Text\n:::\n6. Next\n';
    const cls = await classes(doc);
    for (const n of [2, 3, 4, 5]) expect(cls.get(n) ?? '', `line ${n}`).not.toMatch(/(^| )cm-li( |$)|cm-li-div|cm-code/);
    expect(lines(doc)[0]).toMatchObject({ kind: 'open', fence: 0, item: 3, marker: 0, owned: false });
  });
  it('whose fence is indented past the marker is the item’s, whatever the indent of its text, past a `+++` too', async () => {
    const doc = '5. Where we stand\n ::: slide\n Quoted\n +++\n More\n :::\n6. Next\n';
    const cls = await classes(doc);
    for (const n of [2, 3, 4, 5, 6]) expect(cls.get(n), `line ${n}`).toMatch(/cm-li-div/);
    expect(lines(doc)[0]).toMatchObject({ owned: true });
  });
});

describe('a Markdown page shown as its source', () => {
  it('is text with no live preview, keeps its outline, and wraps by its own setting', async () => {
    const { NoteEditor } = await import('../src/index');
    const el = document.createElement('div');
    document.body.appendChild(el);
    let outline: unknown[] = [];
    const ed = new NoteEditor({ parent: el, onOutline: (o) => (outline = o) });
    ed.setWrapCode(false);
    ed.load('# Title\n\n- **bold** item\n', { source: true });
    expect(ed.isSource).toBe(true);
    expect(ed.isPlain).toBe(false);
    expect(el.querySelector('.cm-list-indent, .cm-li')).toBeNull();
    expect(outline.length).toBe(1);
    expect(el.querySelector('.cm-editor')!.classList.contains('cm-wrapcode')).toBe(true);
    ed.setWrapSource(false);
    expect(el.querySelector('.cm-editor')!.classList.contains('cm-wrapcode')).toBe(false);
    ed.setWrapCode(true);
    expect(el.querySelector('.cm-editor')!.classList.contains('cm-wrapcode')).toBe(false);
    ed.load('# Title\n', {});
    expect(ed.isSource).toBe(false);
  });
});

describe('`---` right under a line of text', () => {
  const names = async (doc: string): Promise<string[]> => {
    const { markdownSupport } = await import('../src/index');
    const { ensureSyntaxTree } = await import('@codemirror/language');
    const state = EditorState.create({ doc, extensions: [markdownSupport()] });
    const out: string[] = [];
    ensureSyntaxTree(state, doc.length, 5000)!.iterate({ enter: (n) => { if (/Setext|HorizontalRule/.test(n.name)) out.push(n.name); } });
    return out;
  };
  it('ends a slide in a `::: slide` block and in a presentation', async () => {
    expect(await names('::: slide\nQuote\n—Cyprian\n---\nNext\n:::\n')).toEqual(['HorizontalRule']);
    expect(await names('1. Item\n   ::: slide\n   —Cyprian\n   ---\n   :::\n')).toEqual(['HorizontalRule']);
    expect(await names('---\npresentation: true\n---\n# A\nText\n---\n# B\n')).toEqual(['HorizontalRule']);
  });
  it('is a heading’s underline anywhere else', async () => {
    expect(await names('Title\n---\n')).toEqual(['SetextHeading2']);
    expect(await names('::: note\nTitle\n---\n:::\n')).toEqual(['SetextHeading2']);
  });
});
