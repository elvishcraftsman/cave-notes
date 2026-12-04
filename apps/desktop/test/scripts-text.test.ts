import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { codeBlocks, codeText, markdownSupport } from '@cave-notes/editor';
import { shellBlocks } from '../src/renderer/scripts';

// The window tells the main process which script blocks the person wrote (scripts.ts), by their text. That text must be
// exactly what the Run button hands over (the editor's codeText), or a block the person wrote would ask again.
const editorScripts = (doc: string): string[] => {
  const state = EditorState.create({ doc, extensions: [markdownSupport()] });
  return codeBlocks(state).filter((b) => b.shell).map((b) => codeText(state, b));
};

const DOCS = [
  '# Page\n\n```bash\necho hi\nls -la\n```\n',
  '```sh\n\n  indented\n\n```\n\n~~~zsh no-terminal\nprint $HOME\n~~~\n',
  '- a list\n  ```bash\n  echo in a list\n  ```\n- next\n',
  '```python\nprint(1)\n```\n\n```shell terminal\nmake\n```',
  '```bash\nempty below\n````\nstill code?\n```\n```\n',
  '```bash\n```\n',
  'text\n\n````sh\n```\ninner fence\n````\n',
];

describe('the script blocks of a page, as Run sees them', () => {
  it.each(DOCS.map((d) => [JSON.stringify(d).slice(0, 40), d]))('%s', (_n, doc) => {
    expect(shellBlocks(doc)).toEqual(editorScripts(doc));
  });
});

describe('html blocks of a page', () => {
  it('are found like shell blocks', async () => {
    const { htmlBlocks } = await import('../src/renderer/scripts');
    expect(htmlBlocks('# T\n\n```html\n<p>a</p>\n```\n\n```sh\nls\n```\n\n~~~HTML\n<b>b</b>\n~~~\n')).toEqual(['<p>a</p>', '<b>b</b>']);
  });
});
