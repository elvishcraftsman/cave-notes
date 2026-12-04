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

const PASTED = `  \`\`\`mermaid
quadrantChart
    title Books of the NT
    quadrant-4 5 additional books
  \`\`\``;
const FIXED = `   \`\`\`mermaid
   quadrantChart
       title Books of the NT
       quadrant-4 5 additional books
   \`\`\``;

describe('a code block or diagram just under a list item', () => {
  const tab = (ed: NoteEditor): void => void runScopeHandlers(ed.view, new KeyboardEvent('keydown', { key: 'Tab' }), 'editor');
  it('Tab on its opening fence moves the whole block into the item', () => {
    const ed = make(`8. The actual situation\n${PASTED.replace('```mermaid', '```merm|aid')}\na. The four options\nb. More`);
    tab(ed);
    // the lettered list right after it was under item 8 too: it goes in with the block (not numbered on as 9., 10.)
    expect(ed.state.doc.toString()).toBe(`8. The actual situation\n${FIXED}\n   a. The four options\n   b. More`);
  });
  it('the next item of the same list stays the next item', () => {
    const ed = make(`8. The actual situation\n${PASTED.replace('```mermaid', '```merm|aid')}\n9. Next`);
    tab(ed);
    expect(ed.state.doc.toString()).toBe(`8. The actual situation\n${FIXED}\n9. Next`);
  });
  it('a block that is not under an item is left to the usual Tab', () => {
    const ed = make('Text\n  ```js|\nx\n  ```');
    tab(ed);
    // only that line moves (the editor's usual Tab), not the block
    expect(ed.state.doc.toString()).toContain('\nx\n  ```');
  });
});

describe('pasting a code block or diagram into a list item', () => {
  const paste = (doc: string, text: string): string => {
    const ed = make(doc);
    const filtered = ed.state.facet(EditorView.clipboardInputFilter).reduce((t, f) => f(t, ed.state), text);
    ed.view.dispatch(ed.state.replaceSelection(filtered));
    return ed.state.doc.toString();
  };
  it('on a blank line in the item: indented to the item’s text, fences lined up', () => {
    expect(paste('8. The actual situation\n|\na. The four options', PASTED)).toBe(`8. The actual situation\n${FIXED}\na. The four options`);
  });
  it('after the item’s text: on the next line', () => {
    expect(paste('8. The actual situation|\n9. Next', PASTED)).toBe(`8. The actual situation\n${FIXED}\n9. Next`);
  });
  it('on an empty item: the item’s first block', () => {
    expect(paste('8. |\n9. Next', '```js\nlet x = 1;\n```')).toBe('8. ```js\n   let x = 1;\n   ```\n9. Next');
  });
  it('outside a list, and plain text in a list, as it is', () => {
    expect(paste('Text\n|', PASTED)).toBe(`Text\n${PASTED}`);
    expect(paste('8. One|', ' two\nthree')).toBe('8. One two\nthree');
  });
});

describe('the lettered list moved in with a block', () => {
  it('stops at the numbered list going on after it', () => {
    const ed = make(`8. The actual situation\n${PASTED.replace('```mermaid', '```merm|aid')}\na. One\nb. Two\n   i. deeper\n9. Nine\n10. Ten`);
    runScopeHandlers(ed.view, new KeyboardEvent('keydown', { key: 'Tab' }), 'editor');
    expect(ed.state.doc.toString()).toBe(`8. The actual situation\n${FIXED}\n   a. One\n   b. Two\n      i. deeper\n9. Nine\n10. Ten`);
  });
});

describe('styled `:::` blocks in list items', () => {
  const key = (ed: NoteEditor, k: string): void => {
    runScopeHandlers(ed.view, new KeyboardEvent('keydown', { key: k }), 'editor');
  };
  it('Enter makes a new line of the block, not a new item', () => {
    const ed = make('5. Where we stand\n   ::: slide\n   # Title\n   Some text|\n   :::\n6. Next');
    key(ed, 'Enter');
    expect(shown(ed)).toBe('5. Where we stand\n   ::: slide\n   # Title\n   Some text\n   |\n   :::\n6. Next');
    // on the blank line it made, at the block's indent, again
    key(ed, 'Enter');
    expect(shown(ed)).toBe('5. Where we stand\n   ::: slide\n   # Title\n   Some text\n\n   |\n   :::\n6. Next');
  });
  it('Enter on the opening fence starts the block’s first line', () => {
    const ed = make('- Item\n  ::: note|\n  Text\n  :::');
    key(ed, 'Enter');
    expect(shown(ed)).toBe('- Item\n  ::: note\n  |\n  Text\n  :::');
  });
  it('Enter in a list inside the block goes on with that list', () => {
    const ed = make('1. Item\n   ::: note\n   - a|\n   :::');
    key(ed, 'Enter');
    expect(ed.state.doc.toString()).toContain('   - a\n   - ');
  });
  it('Tab on the fence of a block that only looks as if it were in the item moves it in', () => {
    const ed = make('10. Where\n::: sl|ide\n    # Title\n    Text\n:::\n11. Next');
    key(ed, 'Tab');
    expect(ed.state.doc.toString()).toBe('10. Where\n    ::: slide\n    # Title\n    Text\n    :::\n11. Next');
  });
});

describe('a `:::` block whose fence is indented past the item’s marker is the item’s', () => {
  const key = (ed: NoteEditor, k: string, alt = false): void => {
    runScopeHandlers(ed.view, new KeyboardEvent('keydown', { key: k, altKey: alt }), 'editor');
  };
  const B = ['    B. Here’s what Cyprian said.', '     ::: slide', '    Does he think that he has Christ', '    —Cyprian', '    +++', '    _', '     :::'];
  const doc = (...parts: string[][]): string => ['IV. Discuss Cyprian’s view.', ...parts.flat()].join('\n');
  const A = ['    A. Background.'];
  const C = ['    C. Cyprian says.'];
  it('Alt+Down moves the item with all of its block, past the separator too', () => {
    const ed = make(doc(A, B, C).replace('B. Here', 'B. |Here'));
    key(ed, 'ArrowDown', true);
    const text = ed.state.doc.toString();
    expect(text.split('\n').slice(1, 3)).toEqual(['    A. Background.', '    B. Cyprian says.']);
    expect(text).toContain(['    C. Here’s what Cyprian said.', ...B.slice(1)].join('\n'));
  });
  it('Alt+Up does too', () => {
    const ed = make(doc(A, B, C).replace('B. Here', 'B. |Here'));
    key(ed, 'ArrowUp', true);
    expect(ed.state.doc.toString().split('\n').slice(1, 8)).toEqual(['    A. Here’s what Cyprian said.', ...B.slice(1)]);
    expect(ed.state.doc.toString().split('\n').slice(8)).toEqual(['    B. Background.', '    C. Cyprian says.']);
  });
  it('Tab takes the whole block in with the item', () => {
    const ed = make(doc(A, B, C).replace('B. Here', 'B. |Here'));
    key(ed, 'Tab');
    const lines = ed.state.doc.toString().split('\n');
    // every line of the block, after the `+++` too, moved in as far as the item did
    const moved = lines.slice(2, 9).map((l) => /^ */.exec(l)![0].length - /^ */.exec(B[lines.slice(2, 9).indexOf(l)]!)![0].length);
    expect(new Set(moved).size).toBe(1);
    expect(moved[0]).toBeGreaterThan(0);
  });
  it('a block whose fence is under the marker breaks the list', () => {
    const ed = make(doc(A, ['    B. Said.', '    ::: slide', '    Text', '    :::'], ['    A. Next|']));
    const tree = ed.state.doc.toString();
    expect(tree).toContain('A. Next');
    // the item after it starts a list of its own: Enter on it makes a `B.`
    key(ed, 'Enter');
    expect(ed.state.doc.toString()).toMatch(/A\. Next\n {4}B\. $/);
  });
});

describe('more backticks on an opening fence', () => {
  it('make the closing fence as long', () => {
    expect(typed('|', '````')).toBe('````|\n````');
    expect(typed('|', '`````')).toBe('`````|\n`````');
    expect(typed('1. |', '````')).toBe('1. ````|\n   ````');
    // around code that is already there, too
    expect(typed('```|\nx = 1\n```', '`')).toBe('````|\nx = 1\n````');
  });
  it('but not a closing fence that is longer already, nor one being typed', () => {
    expect(typed('```|\nx\n`````', '`')).toBe('````|\nx\n`````');
    expect(typed('```\nx\n```|', '`')).toBe('```\nx\n````|');
  });
});
