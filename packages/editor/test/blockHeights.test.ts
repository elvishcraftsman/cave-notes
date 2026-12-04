import { describe, expect, it, vi } from 'vitest';
import { knownHeight, rememberHeight } from '../src/blockHeights';

describe('remembered block heights', () => {
  it('falls back to the estimate until a height is measured, then gives the measured height', async () => {
    expect(knownHeight('t:never', 42)).toBe(42);
    const observers: Array<() => void> = [];
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { observers.push(cb); } observe() {} disconnect() {} });
    const el = document.createElement('div');
    document.body.append(el);
    el.getBoundingClientRect = () => ({ height: 44.3 }) as DOMRect;
    rememberHeight(el, 't:card');
    observers[0]!();
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(knownHeight('t:card', -1)).toBeCloseTo(44.3);
    // a hidden window measures 0: the known height is kept
    el.getBoundingClientRect = () => ({ height: 0 }) as DOMRect;
    observers[0]!();
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(knownHeight('t:card', -1)).toBeCloseTo(44.3);
    vi.unstubAllGlobals();
  });
});
