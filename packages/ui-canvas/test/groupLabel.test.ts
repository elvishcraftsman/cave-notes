// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { CanvasView } from '../src/view';

describe('naming a group', () => {
  let view: CanvasView;
  afterEach(() => view.destroy());
  it('the name field shows (it is not hidden as an empty label)', () => {
    const parent = document.createElement('div');
    document.body.append(parent);
    const changes: unknown[] = [];
    const host = { onChange: (c: unknown) => changes.push(c), fillFile: () => {}, fillLink: () => {}, openFile: () => {}, openLink: () => {} };
    view = new CanvasView(parent, host as never, { nodes: [{ id: 'g', type: 'group', x: 0, y: 0, width: 300, height: 200, label: 'Old' }], edges: [] });
    view.select(['g']);
    const aa = [...parent.querySelectorAll('button')].find((b) => b.textContent === 'Aa')!;
    aa.click();
    const input = parent.querySelector<HTMLInputElement>('input.cv-group-label-input')!;
    expect(input).not.toBeNull();
    expect(getComputedStyle(input).display).not.toBe('none');
    expect(input.value).toBe('Old');
  });
});
