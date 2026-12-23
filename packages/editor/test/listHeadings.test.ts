import { EditorSelection, EditorState } from '@codemirror/state';
import { runScopeHandlers } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { NoteEditor, computeDecorations, extractOutline, markdownSupport } from '../src/index';

const DOC = '# Sermon\n\n1. Opening\n2. Points\n   a. # The sufficiency of Scripture\n   b. Plain\n3. ## Closing\n4. Last\n\n## After\n';

function make(doc: string, at: number): NoteEditor {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const ed = new NoteEditor({ parent: el });
  ed.load(doc);
  ed.view.dispatch({ selection: { anchor: at } });
  return ed;
}

describe('a heading that is an item of a list', () => {
  it('is in the outline at the depth of its item, with its number, and leaves the headings after the list as they were', () => {
    const o = extractOutline(EditorState.create({ doc: DOC, extensions: [markdownSupport()] }));
    expect(o.map((h) => [h.level, h.marker ?? '', h.text, h.slug])).toEqual([
      [1, '', 'Sermon', 'sermon'],
      [3, 'a.', 'The sufficiency of Scripture', 'the-sufficiency-of-scripture'],
      [2, '3.', 'Closing', 'closing'],
      [2, '', 'After', 'after'],
    ]);
    // with the numbered lists in the outline, such an item is listed once, as the heading
    const all = extractOutline(EditorState.create({ doc: DOC, extensions: [markdownSupport()] }), { orderedLists: true });
    expect(all.map((h) => [h.level, h.kind ?? 'h', h.marker ?? '', h.text])).toEqual([
      [1, 'h', '', 'Sermon'],
      [2, 'list', '1.', 'Opening'],
      [2, 'list', '2.', 'Points'],
      [3, 'h', 'a.', 'The sufficiency of Scripture'],
      [3, 'list', 'b.', 'Plain'],
      [2, 'h', '3.', 'Closing'],
      [2, 'list', '4.', 'Last'],
      [2, 'h', '', 'After'],
    ]);
  });

  it('is drawn in line with the list: its size on the text, not the line, and a tag with its level', () => {
    const ed = make(DOC, 0);
    const line = [...ed.view.contentDOM.querySelectorAll('.cm-line')].find((l) => l.textContent?.includes('sufficiency'))! as HTMLElement;
    expect(line.classList.contains('cm-li')).toBe(true);
    expect(line.classList.contains('cm-list-heading')).toBe(true);
    expect([...line.classList].some((c) => /^cm-h\d$/.test(c))).toBe(false);
    expect(line.querySelector('.cm-list-heading-text.cm-lh1')?.textContent).toBe('The sufficiency of Scripture');
    expect(line.querySelector('.cm-list-heading-tag')?.textContent).toBe('H1');
    expect(line.textContent).not.toContain('#');
    // a heading that is not in a list is drawn as before
    expect(ed.view.contentDOM.querySelector('.cm-line.cm-h1')?.textContent).toBe('Sermon');
  });

  it('shows its # and no tag while the cursor is on it, and Enter goes on with the list', () => {
    const at = DOC.indexOf('Scripture') + 'Scripture'.length;
    const state = EditorState.create({ doc: DOC, selection: EditorSelection.cursor(at), extensions: [markdownSupport()] });
    const lineFrom = DOC.indexOf('   a. #');
    const seen = (reveal: boolean): { hidden: string[]; tags: number } => {
      const out = { hidden: [] as string[], tags: 0 };
      computeDecorations(state, [{ from: 0, to: DOC.length }], {}, reveal).between(lineFrom, at, (f, t, v) => {
        const spec = v.spec as { widget?: { constructor: { name: string } }; class?: string };
        if (spec.widget?.constructor.name === 'HeadingTagWidget') out.tags++;
        else if ((v.constructor.name === 'PointDecoration' && !spec.widget) || spec.class === 'cm-hidden-mark') out.hidden.push(DOC.slice(f, t));
      });
      return out;
    };
    expect(seen(true)).toEqual({ hidden: [], tags: 0 });
    expect(seen(false)).toEqual({ hidden: ['# '], tags: 1 });
    const ed = make(DOC, at);
    runScopeHandlers(ed.view, new KeyboardEvent('keydown', { key: 'Enter' }), 'editor');
    expect(ed.text()).toContain('   a. # The sufficiency of Scripture\n   b. \n   c. Plain\n');
  });
});
