import { EditorSelection, EditorState } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import { describe, expect, it } from 'vitest';
import { computeDecorations, markdownSupport } from '../src/index';

/** Each line's list layout (its left padding), and the parts of the tree. */
function layout(doc: string): { pad: Array<string | null>; tree: string } {
  const state = EditorState.create({ doc: doc + '\n\nend', selection: EditorSelection.cursor(doc.length + 5), extensions: [markdownSupport()] });
  const pad = new Map<number, string>();
  computeDecorations(state, [{ from: 0, to: state.doc.length }]).between(0, state.doc.length, (from, _t, v) => {
    const spec = v.spec as { class?: string; attributes?: { style?: string } };
    if (v.constructor.name === 'LineDecoration' && spec.class?.includes('cm-li')) pad.set(state.doc.lineAt(from).number, /padding-left:([^;]+)|border-left:calc\(([\d.]+)/.exec(spec.attributes?.style ?? '')?.slice(1).find(Boolean) ?? '');
  });
  const parts: string[] = [];
  syntaxTree(state).iterate({ enter: (n) => { if (['ListItem', 'Paragraph'].includes(n.name) && state.doc.lineAt(n.from).number <= doc.split('\n').length) parts.push(`${n.name}${state.doc.lineAt(n.from).number}-${state.doc.lineAt(n.to).number}`); } });
  return { pad: doc.split('\n').map((_l, i) => pad.get(i + 1) ?? null), tree: parts.join(' ') };
}

describe('back at an item after a list nested in it', () => {
  it('a line right under the nested item, at the outer item\'s text, is a paragraph of the outer item', () => {
    const r = layout('1. one\n   - sub\n   back in one');
    expect(r.tree).toBe('ListItem1-3 Paragraph1-1 ListItem2-2 Paragraph2-2 Paragraph3-3');
    expect(r.pad).toEqual(['1.4em', '2.8em', '1.4em']);
  });
  it('after a blank line too', () => {
    expect(layout('1. one\n   - sub\n\n   back in one').pad).toEqual(['1.4em', '2.8em', '1.4em', '1.4em']);
  });
  it('a lettered list nested in it, the same', () => {
    expect(layout('a. one\n   b. two\n   back').pad).toEqual(['1.4em', '2.8em', '1.4em']);
  });
  it('a code block after the nested list lines up with the outer item\'s text', () => {
    expect(layout('1. one\n   - sub\n   ```\n   code\n   ```').pad).toEqual(['1.4em', '2.8em', '1.4', '1.4', '1.4']);
  });
  it('a line that is not indented is still more of the paragraph above (lazy), as in Markdown', () => {
    expect(layout('1. one\n   - sub\nmore').tree).toBe('ListItem1-3 Paragraph1-1 ListItem2-3 Paragraph2-3');
  });
});

describe('a line of only spaces under an item', () => {
  it('lines up with the text of the item whose text it reaches', () => {
    expect(layout('1. one\n   ').pad).toEqual(['1.4em', '1.4em']);
    expect(layout('1. one\n   - two\n     ').pad).toEqual(['1.4em', '2.8em', '2.8em']);
    expect(layout('1. one\n   - two\n   ').pad).toEqual(['1.4em', '2.8em', '1.4em']);
  });
});
