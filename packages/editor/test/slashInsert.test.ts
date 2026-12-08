import { EditorSelection } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { NoteEditor, insertItems } from '../src/index';

function run(text: string, label: string): { text: string; cursor: number } {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const ed = new NoteEditor({ parent: el });
  const at = text.indexOf('‸');
  ed.load(text.replace('‸', ''));
  ed.view.dispatch({ selection: EditorSelection.cursor(at) });
  const item = insertItems(ed.view.state).find((i) => i.label === label);
  if (!item) throw new Error(`no item “${label}”`);
  item.run(ed.view);
  return { text: ed.text(), cursor: ed.view.state.selection.main.head };
}

describe('what the slash menu inserts', () => {
  it('a slide block, ready for its title', () => {
    const r = run('Notes.\n\n‸\nMore.', 'Slide');
    expect(r.text).toBe('Notes.\n\n::: slide\n# \n\n:::\n\nMore.');
    expect(r.text.slice(0, r.cursor)).toBe('Notes.\n\n::: slide\n# ');
  });

  it('a blank line before the block after text, and after it at the end of the page', () => {
    const r = run('Notes.\n‸', 'Slide');
    expect(r.text).toBe('Notes.\n\n::: slide\n# \n\n:::\n\n');
  });

  it('keeps one blank line when there is one already', () => {
    const r = run('‸\n\nMore.', 'Page break');
    expect(r.text).toBe('+++\n\nMore.');
  });

  it('two columns, as columns only (ordinary text in an export)', () => {
    const r = run('‸', 'Two columns');
    expect(r.text).toBe('::: column-left\n\n:::\n\n::: column-right\n\n:::\n\n');
    expect(r.text.slice(0, r.cursor)).toBe('::: column-left\n');
  });

  it('a template block, its name to be picked', () => {
    const r = run('‸', 'Embed a template');
    expect(r.text).toBe('![[@]]');
    expect(r.cursor).toBe(4);
  });

  it('the date and time', () => {
    expect(run('‸', 'Date and time').text).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });
});
