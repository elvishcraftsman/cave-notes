import { describe, expect, it } from 'vitest';
import { NoteEditor } from '../src/index';

const page = 'Notes.\n\n::: slide\n# One\n:::\n\nMore.\n\n::: slide\n# Two\n::: notes\nnot a slide of its own\n:::\n:::\n';

function make(onPreviewSlide?: (line: number) => void): { ed: NoteEditor; el: HTMLElement } {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const ed = new NoteEditor({ parent: el, ...(onPreviewSlide ? { onPreviewSlide } : {}) });
  ed.load(page);
  return { ed, el };
}

describe('the preview button of a slide block', () => {
  it('is on the opening fence of each slide block, with its line', () => {
    const { el } = make(() => undefined);
    const buttons = [...el.querySelectorAll<HTMLElement>('.cm-slide-preview')];
    expect(buttons.map((b) => b.dataset.slidePreview)).toEqual(['3', '9']);
    expect(buttons[0]!.closest('.cm-line')!.textContent).toContain('::: slide');
  });

  it('tells the app which block was clicked', () => {
    const seen: number[] = [];
    const { el } = make((line) => seen.push(line));
    const b = el.querySelectorAll<HTMLElement>('.cm-slide-preview')[1]!;
    b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    expect(seen).toEqual([9]);
  });

  it('is not there when the app cannot preview', () => {
    const { el } = make();
    expect(el.querySelectorAll('.cm-slide-preview')).toHaveLength(0);
  });
});
