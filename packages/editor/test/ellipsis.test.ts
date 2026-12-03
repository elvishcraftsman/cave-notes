import { EditorState } from '@codemirror/state';
import { ensureSyntaxTree } from '@codemirror/language';
import { describe, expect, it } from 'vitest';
import { markdownSupport } from '../src/index';
import { nbspEllipses, spacedEllipsis } from '../src/dashes';

const NB = ' ';

/** `doc` with `insert` put in at `at`, as typing (or pasting) does, then what the text has become. */
function type(doc: string, at: number, insert: string, userEvent = 'input.type'): string {
  let state = EditorState.create({ doc, extensions: [markdownSupport(), spacedEllipsis()] });
  ensureSyntaxTree(state, state.doc.length, 5000);
  state = state.update({ changes: { from: at, insert }, userEvent }).state;
  return state.doc.toString();
}

describe('spaced ellipsis', () => {
  it('gets non-breaking spaces when its last dot is typed', () => {
    expect(type('and then . . ', 13, '.')).toBe(`and then${NB}.${NB}.${NB}.`);
    // not before the third dot
    expect(type('and then .', 10, ' .')).toBe('and then . .');
  });

  it('works for the four dots at the end of a sentence, and when pasted', () => {
    expect(type('the end. . .', 12, ' .')).toBe(`the end.${NB}.${NB}.${NB}.`);
    expect(type('x', 1, ' . . . y', 'input.paste')).toBe(`x${NB}.${NB}.${NB}. y`);
  });

  it('leaves code, table rows and other changes alone', () => {
    expect(type('`a . .`', 6, ' .')).toBe('`a . . .`');
    expect(type('| a . . |', 7, ' .')).toBe('| a . . . |');
    expect(type('a . .', 5, ' .', 'undo')).toBe('a . . .');
  });

  it('changes a text in one go (table cells)', () => {
    expect(nbspEllipses('wait . . . and the end. . . .')).toBe(`wait${NB}.${NB}.${NB}. and the end.${NB}.${NB}.${NB}.`);
    expect(nbspEllipses('no dots')).toBe('no dots');
  });
});
