import { describe, expect, it } from 'vitest';
import { normalizeSettings } from '../src/settings';

describe('the windows of the last session', () => {
  it('each keep their own size, place and whether maximized or full screen', () => {
    const s = normalizeSettings({
      windows: [
        { tabs: [{ root: '/a', path: null }], activeTab: 0, frame: { width: 1200, height: 800, x: 10, y: 20, full: true } },
        { tabs: [{ root: '/b', path: null }], activeTab: 0, frame: { width: 900, height: 600, maximized: true } },
        { tabs: [{ root: '/c', path: null }], activeTab: 0 },
      ],
    } as never);
    expect(s.windows[0]!.frame).toEqual({ width: 1200, height: 800, x: 10, y: 20, full: true });
    expect(s.windows[1]!.frame).toEqual({ width: 900, height: 600, maximized: true });
    expect(s.windows[2]!.frame).toBeUndefined();
  });

  it('a frame that makes no sense is left out', () => {
    const s = normalizeSettings({ windows: [{ tabs: [{ root: '/a', path: null }], activeTab: 0, frame: { width: 'big', height: 0 } }] } as never);
    expect(s.windows[0]!.frame).toBeUndefined();
  });
});
