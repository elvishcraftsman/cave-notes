// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { CanvasView, plainHost } from '../src';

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

  it('lies over the arrows behind (one sent to the back runs beneath it) and under those in front and the cards', () => {
    const parent = document.createElement('div');
    document.body.append(parent);
    view = new CanvasView(parent, plainHost(() => {}), {
      nodes: [
        { id: 'g', type: 'group', x: 0, y: 0, width: 300, height: 200, label: 'Name' },
        { id: 'a', type: 'text', text: 'a', x: 20, y: 20, width: 100, height: 60 },
      ],
      edges: [],
    });
    const z = (sel: string): number => Number(parent.querySelector<HTMLElement>(sel)!.style.zIndex);
    const label = parent.querySelector('.cv-group-tabs .cv-group-label')!;
    expect(label.textContent).toBe('Name');
    expect(z('.cv-group-tabs')).toBeGreaterThan(z('.cv-edges:not(.cv-edges-front):not(.cv-edge-ends)'));
    expect(z('.cv-group-tabs')).toBeGreaterThan(z('[data-node="g"]'));
    expect(z('.cv-group-tabs')).toBeLessThan(z('[data-node="a"]'));
    expect(z('.cv-group-tabs')).toBeLessThan(z('.cv-edges-front'));
  });
});
