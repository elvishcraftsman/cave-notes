// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderMini } from '../src/renderer/views/embedHost';

const html = (text: string, breaks: boolean): string => {
  const box = document.createElement('div');
  box.append(renderMini(text, undefined, undefined, undefined, undefined, undefined, { breaks }));
  return box.innerHTML;
};

describe('line breaks in the text of a canvas card', () => {
  it('every line break is one, and a blank line is an empty line', () => {
    expect(html('one\ntwo', true)).toBe('<p>one<br>two</p>');
    expect(html('one\n\ntwo', true)).toBe('<p>one<br><br>two</p>');
    expect(html('one\n', true)).toBe('<p>one<br><br></p>');
  });

  it('headings and lists are still drawn as such', () => {
    expect(html('# Title\nbody', true)).toBe('<h1>Title</h1><p>body</p>');
    expect(html('- a\n- b\nafter', true)).toBe('<ul><li>a</li><li>b</li></ul><p>after</p>');
  });

  it('elsewhere the lines of a paragraph run together, as Markdown has it', () => {
    expect(html('one\ntwo', false)).toBe('<p>one two</p>');
    expect(html('one\n\ntwo', false)).toBe('<p>one</p><p>two</p>');
  });
});
