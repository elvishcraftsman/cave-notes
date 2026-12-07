// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { Controller, type PresenterState } from '../src/renderer/controller';

/** A stand-in for everything the controller talks to: every function answers with nothing. */
const quiet = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : quiet()), apply: () => Promise.resolve(undefined) });

const state = (n = 4): PresenterState => ({
  slides: Array.from({ length: n }, (_, i) => `<section class="slide">${i + 1}</section>`),
  presenterSlides: Array.from({ length: n }, (_, i) => `<section class="slide">${i + 1}*</section>`),
  notes: Array.from({ length: n }, (_, i) => (i === 1 ? '<ol class="letters"><li data-l="a">Say it</li></ol>' : '')),
  css: '',
  size: { w: 720, h: 405 },
  index: 0,
  startedAt: 1000,
  title: 'Talk',
});

describe('the presenter pane', () => {
  const make = (): { ctl: Controller; go: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> } => {
    const go = vi.fn(() => Promise.resolve());
    const stop = vi.fn(() => Promise.resolve());
    const deps = quiet() as Record<string, unknown>;
    const ctl = new Controller(new Proxy(deps, { get: (t, k) => (k === 'main' ? new Proxy(quiet() as object, { get: (m, mk) => (mk === 'presentGo' ? go : mk === 'presentStop' ? stop : (m as Record<string | symbol, unknown>)[mk]) }) : (t as Record<string | symbol, unknown>)[k]) }) as never);
    return { ctl, go, stop };
  };
  const open = (ctl: Controller, p = state()): void => (ctl as unknown as { openPresenterPane: (s: PresenterState) => void }).openPresenterPane(p);

  it('follows the slides window', () => {
    const { ctl } = make();
    open(ctl);
    ctl.onPresentSlide(2);
    expect(ctl.presenter.value?.index).toBe(2);
    ctl.onPresentSlide(99); // not a slide of this show
    expect(ctl.presenter.value?.index).toBe(2);
  });

  it('moves the slides window, within the slides there are', () => {
    const { ctl, go } = make();
    open(ctl);
    ctl.presenterGo(3);
    expect(ctl.presenter.value?.index).toBe(3);
    expect(go).toHaveBeenLastCalledWith(3);
    ctl.presenterGo(10);
    expect(go).toHaveBeenLastCalledWith(3);
    ctl.presenterGo(-4);
    expect(ctl.presenter.value?.index).toBe(0);
  });

  it('goes when the show ends, or is ended from it', () => {
    const { ctl, stop } = make();
    open(ctl);
    ctl.onPresentEnded();
    expect(ctl.presenter.value).toBeNull();
    open(ctl);
    ctl.presenterStop();
    expect(stop).toHaveBeenCalled();
    expect(ctl.presenter.value).toBeNull();
  });

  it('opens the right sidebar for itself, and closes it again at the end', () => {
    const { ctl } = make();
    ctl.settings.value = { ...ctl.settings.value, presenterDock: 'right', showRight: false };
    open(ctl);
    expect(ctl.presenterDock()).toBe('right');
    expect(ctl.settings.value.showRight).toBe(true);
    ctl.onPresentEnded();
    expect(ctl.settings.value.showRight).toBe(false);
  });

  it('leaves the right sidebar open when it was open before', () => {
    const { ctl } = make();
    ctl.settings.value = { ...ctl.settings.value, presenterDock: 'right', showRight: true };
    open(ctl);
    ctl.onPresentEnded();
    expect(ctl.settings.value.showRight).toBe(true);
  });

  it('is the chosen tab when it opens, and moves between the bottom and the sidebar', () => {
    const { ctl } = make();
    ctl.presenterTab.value = false;
    open(ctl);
    expect(ctl.presenterTab.value).toBe(true);
    ctl.presenterTab.value = false;
    ctl.setPresenterDock('right');
    expect(ctl.presenterDock()).toBe('right');
    expect(ctl.presenterTab.value).toBe(true);
  });
});
