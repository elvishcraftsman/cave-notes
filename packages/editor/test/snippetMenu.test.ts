import { expect, it } from 'vitest';
import { NoteEditor, showFormatMenu, startEmbed } from '../src/index';

it('offers “Make a Snippet…” on selected text, when the app takes snippets', () => {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const asked: string[] = [];
  const ed = new NoteEditor({ parent: el, onMakeSnippet: (v) => asked.push(v.state.sliceDoc(v.state.selection.main.from, v.state.selection.main.to)) });
  ed.load('Keep this.\n\nAnd not this.');
  showFormatMenu(ed.view, 10, 10);
  expect(document.querySelector('.cm-format-snippet')).toBeNull(); // nothing selected
  ed.view.dispatch({ selection: { anchor: 0, head: 10 } });
  showFormatMenu(ed.view, 10, 10);
  document.querySelector<HTMLElement>('.cm-format-snippet button')!.click();
  expect(asked).toEqual(['Keep this.']);
  expect(document.querySelector('.cm-format-menu')).toBeNull();
  // “A page or section…”: an embed in place of the selection, the cursor in it
  startEmbed(ed.view, 0, 10);
  expect(ed.text()).toBe('![[]]\n\nAnd not this.');
  expect(ed.state.selection.main.head).toBe(3);
});
