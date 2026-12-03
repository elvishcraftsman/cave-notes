import { EditorView, runScopeHandlers } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { NoteEditor, insertMermaidBlock, insertViewBlock } from '../src/index';
import { toggleBlock } from '../src/formatting';

/** An editor with `doc`, the cursor where `|` is. */
function make(doc: string): NoteEditor {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const ed = new NoteEditor({ parent: el });
  const at = doc.indexOf('|');
  ed.load(doc.replace('|', ''));
  ed.view.dispatch({ selection: { anchor: at } });
  return ed;
}
/** The text, with `|` at the cursor. */
const shown = (ed: NoteEditor): string => {
  const h = ed.state.selection.main.head;
  return ed.state.doc.sliceString(0, h) + '|' + ed.state.doc.sliceString(h);
};
/** Type like the browser does: the editor's input handlers first, then plain insertion. */
function type(ed: NoteEditor, text: string): void {
  for (const ch of text) {
    const { from, to } = ed.state.selection.main;
    if (ed.state.facet(EditorView.inputHandler).some((h) => h(ed.view, from, to, ch, () => ed.state.update({ changes: { from, to, insert: ch } })))) continue;
    ed.view.dispatch(ed.state.update(ed.state.replaceSelection(ch), { userEvent: 'input.type' }));
  }
}
const typed = (doc: string, text: string): string => {
  const ed = make(doc);
  type(ed, text);
  return shown(ed);
};

describe('a code fence closes itself', () => {
  it('in a list item, when the next line is the next item', () => {
    expect(typed('1. one\n\n   |\n2. two', '```')).toBe('1. one\n\n   ```|\n   ```\n2. two');
    expect(typed('1. one\n   |\n2. two', '```js')).toBe('1. one\n   ```js|\n   ```\n2. two');
    expect(typed('- a\n  - b\n\n    |\n  - c', '```')).toBe('- a\n  - b\n\n    ```|\n    ```\n  - c');
  });
  it('as before outside lists', () => {
    expect(typed('|\n', '```')).toBe('```|\n```\n');
    // four spaces after a paragraph are an indented code block: left alone
    expect(typed('para\n\n    |\n', '```')).toBe('para\n\n    ```|\n');
    // text that is not a list item on the next line: the fence is going around it
    expect(typed('1. one\n\n   |\nmore', '```')).toBe('1. one\n\n   ```|\nmore');
  });
});

describe('comments and highlights close themselves', () => {
  it('{>> and {==', () => {
    expect(typed('text |', '{>>')).toBe('text {>>|<<}');
    expect(typed('|', '{==')).toBe('{==|==}');
    expect(typed('1. one\n\n   |\n2. two', '{>>note')).toBe('1. one\n\n   {>>note|<<}\n2. two');
    expect(typed('a |<!-- x -->', '<!--')).toContain('<!--');
  });
});

describe('blocks inserted in a list item stay in the item', () => {
  it('a view after an item’s text', () => {
    const ed = make('1. one|\n2. two');
    insertViewBlock(ed.view, 'type: table\n');
    expect(shown(ed)).toBe('1. one\n   ```view\n   type: table\n   ```\n|2. two');
  });
  it('a diagram on an empty item, the cursor in its text', () => {
    const ed = make('- a\n  - |\n- c');
    insertMermaidBlock(ed.view);
    expect(shown(ed)).toBe('- a\n  - ```mermaid\n    flowchart TD\n      A[Start] --> B[Finish]|\n    ```\n- c');
  });
  it('a diagram on an indented blank line', () => {
    const ed = make('1. one\n\n   |\n2. two');
    insertMermaidBlock(ed.view);
    expect(ed.state.doc.toString()).toBe('1. one\n\n   ```mermaid\n   flowchart TD\n     A[Start] --> B[Finish]\n   ```\n2. two');
  });
  it('outside a list as before', () => {
    const ed = make('text|\nmore');
    insertViewBlock(ed.view, 'type: table\n');
    expect(shown(ed)).toBe('text\n\n```view\ntype: table\n```\n|\nmore');
    const after = make('- a\n\n|');
    insertViewBlock(after.view, 'x\n');
    expect(after.state.doc.toString()).toBe('- a\n\n```view\nx\n```\n');
  });
  it('the code block button wraps an item’s text inside the item', () => {
    const ed = make('1. one\n2. let x|\n3. three');
    toggleBlock(ed.view, 'codeblock');
    expect(ed.state.doc.toString()).toBe('1. one\n2. ```\n   let x\n   ```\n3. three');
    const blank = make('- a\n\n  |\n- b');
    toggleBlock(blank.view, 'codeblock');
    expect(shown(blank)).toBe('- a\n\n  ```|\n\n  ```\n- b');
  });
});

describe('on an empty list item', () => {
  it('a fence closes under the item’s text', () => {
    expect(typed('1. one\n2. |\n3. three', '```')).toBe('1. one\n2. ```|\n   ```\n3. three');
    expect(typed('- a\n  - |', '```')).toBe('- a\n  - ```|\n    ```');
  });
});

describe('Tab in a code block inside a list item', () => {
  const press = (ed: NoteEditor, shift = false): void => {
    runScopeHandlers(ed.view, new KeyboardEvent('keydown', { key: 'Tab', shiftKey: shift }), 'editor');
  };
  const doc = '1. Item\n   ```mermaid\n   flowchart LR\n   A --> B\n   ```\n2. Next';
  it('indents the line of the block, not the item', () => {
    const ed = make(doc.replace('   A --> B', '   A -|-> B'));
    press(ed);
    expect(ed.state.doc.toString()).toBe(doc.replace('   A --> B', `   ${' '.repeat(2)}A --> B`));
  });
  it('Shift-Tab outdents it, but never out of the item', () => {
    const ed = make(doc.replace('   A --> B', '       A -|-> B'));
    press(ed, true);
    press(ed, true);
    press(ed, true);
    expect(ed.state.doc.toString()).toBe(doc);
  });
  it('on the opening fence or the item’s text the item moves as before', () => {
    const ed = make('1. One\n2. Item\n   ```mer|maid\n   x\n   ```');
    press(ed);
    expect(ed.state.doc.toString().startsWith('1. One\n   1. Item')).toBe(true);
  });
});
