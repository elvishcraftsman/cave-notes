import { CompletionContext } from '@codemirror/autocomplete';
import { describe, expect, it } from 'vitest';
import { NoteEditor, slashCompletionSource } from '../src/index';

const source = slashCompletionSource();
function at(text: string): { ed: NoteEditor; res: ReturnType<typeof source> } {
  const pos = text.indexOf('|');
  const el = document.createElement('div');
  document.body.appendChild(el);
  const ed = new NoteEditor({ parent: el });
  ed.load(text.replace('|', ''));
  return { ed, res: source(new CompletionContext(ed.state, pos, false)) };
}

describe('the slash menu', () => {
  it('lists the selection menu\u2019s items for a slash at the start of a line', () => {
    const { res } = at('/|');
    const labels = res!.options.map((o) => o.label);
    expect(labels).toEqual(expect.arrayContaining(['Bold', 'Heading 1', 'Quote', 'Code block', 'Task list', 'Table', 'Database view', 'Bulleted list']));
  });
  it('is there after indentation and while typing, and nowhere else', () => {
    expect(at('  /hea|').res).not.toBeNull();
    expect(at('text /|').res).toBeNull();
    expect(at('1/2|').res).toBeNull();
    expect(at('```js\n/|\n```').res).toBeNull();
    expect(at('---\n/|\n---\n').res).toBeNull();
  });
  it('takes the slash away and does the thing', () => {
    const { ed, res } = at('/h2|');
    const opt = res!.options.find((o) => o.label === 'Heading 2')!;
    (opt.apply as (v: unknown, c: unknown, f: number, t: number) => void)(ed.view, opt, 1, 3);
    expect(ed.text()).toBe('## ');
  });
  const run = (text: string, label: string): NoteEditor => {
    const { ed, res } = at(text);
    const slash = text.indexOf('/');
    const opt = res!.options.find((o) => o.label === label)!;
    expect(opt, label).toBeTruthy();
    (opt.apply as (v: unknown, c: unknown, f: number, t: number) => void)(ed.view, opt, slash + 1, text.indexOf('|'));
    return ed;
  };
  it('also offers what is not formatting: links, embeds, a divider, the date, properties', () => {
    const labels = at('/|').res!.options.map((o) => o.label);
    expect(labels).toEqual(expect.arrayContaining(['Link to a page', 'Embed a page or file', 'Divider', 'Today’s date', 'Properties']));
  });
  it('writes a link or an embed with the cursor inside it', () => {
    expect(run('/|', 'Link to a page').text()).toBe('[[]]');
    expect(run('/|', 'Embed a page or file').text()).toBe('![[]]');
  });
  it('puts a blank line before a divider that follows text, so the text does not become a heading', () => {
    expect(run('Some text\n/|', 'Divider').text()).toBe('Some text\n\n---\n\n');
    expect(run('Some text\n\n/|', 'Divider').text()).toBe('Some text\n\n---\n\n');
  });
  it('writes today’s date, and offers properties only on a page without them', () => {
    expect(run('/|', 'Today’s date').text()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(run('/|', 'Properties').text()).toBe('---\n\n---\n');
    expect(at('---\ntitle: x\n---\n/|').res!.options.map((o) => o.label)).not.toContain('Properties');
  });
});
