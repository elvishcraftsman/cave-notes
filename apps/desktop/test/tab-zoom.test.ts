// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Controller } from '../src/renderer/controller';

/** A stand-in for everything the controller talks to: every function answers with nothing. */
const quiet = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : quiet()), apply: () => Promise.resolve(undefined) });

describe('zooming a tab', () => {
  const make = (): Controller => {
    const ctl = new Controller(quiet() as never);
    ctl.activeTabId.value = 'a';
    return ctl;
  };

  it('starts at 100% and zooms only the open tab', () => {
    const ctl = make();
    expect(ctl.zoom).toBe(1);
    ctl.zoomStep(1);
    expect(ctl.zoom).toBe(1.1);
    ctl.activeTabId.value = 'b';
    expect(ctl.zoom).toBe(1);
    ctl.zoomStep(-1);
    expect(ctl.zoom).toBe(0.9);
    ctl.activeTabId.value = 'a';
    expect(ctl.zoom).toBe(1.1);
  });

  it('goes through the steps and stops at 50% and 300%', () => {
    const ctl = make();
    for (let i = 0; i < 20; i++) ctl.zoomStep(1);
    expect(ctl.zoom).toBe(3);
    for (let i = 0; i < 20; i++) ctl.zoomStep(-1);
    expect(ctl.zoom).toBe(0.5);
    ctl.setZoom(1.13); // a pinch can stop between the steps
    ctl.zoomStep(1);
    expect(ctl.zoom).toBe(1.25);
    ctl.setZoom(9);
    expect(ctl.zoom).toBe(3);
  });

  it('keeps nothing for a tab at 100%', () => {
    const ctl = make();
    ctl.setZoom(1.5);
    ctl.setZoom(1);
    expect(ctl.tabZoom.value).toEqual({});
  });

  it('sizes the page text by the zoom', () => {
    const ctl = make();
    ctl.tabs.value = [{ id: 'a', root: null } as never];
    const apply = (): number => {
      (ctl as unknown as { applyTypography: () => void }).applyTypography();
      return parseFloat(document.documentElement.style.getPropertyValue('--editor-font-size'));
    };
    const base = apply();
    expect(base).toBeGreaterThan(0);
    ctl.setZoom(2);
    expect(apply()).toBeCloseTo(base * 2, 1);
    ctl.setZoom(1);
    expect(apply()).toBeCloseTo(base, 1);
  });
});
