import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ BrowserWindow: class {}, screen: { getAllDisplays: () => [] } }));
const { refOf, resolveRef } = await import('../src/main/present');

const d = (id: number, x: number, y: number, w: number, h: number, label = ''): Electron.Display => ({ id, label, bounds: { x, y, width: w, height: h } }) as Electron.Display;

describe('finding the same screen in the X11 presentation process', () => {
  // under Wayland: logical pixels; under XWayland the same two screens may be in device pixels, with other ids
  const wayland = [d(11, 0, 0, 1920, 1080, 'Built-in display'), d(12, 1920, 0, 1280, 720, 'Projector')];
  const x11 = [d(901, 2880, 0, 1920, 1080, 'HDMI-1'), d(900, 0, 0, 2880, 1620, 'eDP-1')];

  it('goes by the screen’s place from left to right, whatever the ids, names and pixels', () => {
    const ref = refOf(wayland[1]!, wayland);
    expect(ref).toMatchObject({ index: 1, count: 2, label: 'Projector' });
    expect(resolveRef(ref, x11)!.id).toBe(901);
    expect(resolveRef(refOf(wayland[0]!, wayland), x11)!.id).toBe(900);
  });

  it('goes by the name when the number of screens differs', () => {
    const ref = { index: 2, count: 3, label: 'HDMI-1', bounds: { x: 5000, y: 0, width: 10, height: 10 } };
    expect(resolveRef(ref, x11)!.id).toBe(901);
  });

  it('finds nothing rather than a wrong screen it cannot tell', () => {
    expect(resolveRef({ index: 2, count: 3, label: 'Elsewhere', bounds: { x: 7, y: 7, width: 1, height: 1 } }, x11)).toBeUndefined();
    expect(resolveRef(null, x11)).toBeUndefined();
  });
});
