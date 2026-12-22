import { undo, redo } from '@codemirror/commands';
import { describe, expect, it } from 'vitest';
import { NoteEditor } from '../src/index';

describe('switching between the page and its source', () => {
  it('keeps what can be undone, both ways', () => {
    const el = document.createElement('div');
    document.body.append(el);
    const ed = new NoteEditor({ parent: el });
    ed.load('- one\n- two');
    ed.view.dispatch({ changes: { from: ed.text().length, insert: '\n- three' }, userEvent: 'input' });
    ed.load(ed.text(), { source: true, keepHistory: true });
    expect(ed.isSource).toBe(true);
    ed.view.dispatch({ changes: { from: 0, insert: 'Top\n\n' }, userEvent: 'input' });
    ed.load(ed.text(), { keepHistory: true });
    expect(ed.isSource).toBe(false);
    undo(ed.view);
    expect(ed.text()).toBe('- one\n- two\n- three');
    undo(ed.view);
    expect(ed.text()).toBe('- one\n- two');
    redo(ed.view);
    expect(ed.text()).toBe('- one\n- two\n- three');
    ed.destroy();
  });

  it('a page opened afresh starts with nothing to undo', () => {
    const el = document.createElement('div');
    document.body.append(el);
    const ed = new NoteEditor({ parent: el });
    ed.load('a');
    ed.view.dispatch({ changes: { from: 1, insert: 'b' }, userEvent: 'input' });
    ed.load('other');
    expect(undo(ed.view)).toBe(false);
    ed.destroy();
  });
});
