import type { JSX } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

/** The room around a slide in the strip: its border (3px a side) and a little air. */
const FRAME = 8;
import type { Controller, PresenterState } from '../controller';
import { WorkspaceIcon } from './icons';

/** A slide drawn at `width` pixels wide (the theme's CSS is in the pane, inside `.deck-scope`). */
function SlideView({ html, size, width, label }: { html: string; size: PresenterState['size']; width: number; label: string }): JSX.Element {
  const scale = width / ((size.w * 4) / 3);
  return (
    <div class="presenter-slide" style={{ width: `${width}px`, height: `${Math.round((width * size.h) / size.w)}px` }} role="img" aria-label={label}>
      {width > 0 && <div class="presenter-slide-inner" style={{ width: `${size.w}pt`, height: `${size.h}pt`, transform: `scale(${scale})` }} dangerouslySetInnerHTML={{ __html: html }} />}
    </div>
  );
}

/** Minutes and seconds since the show started. */
function Clock({ since }: { since: number }): JSX.Element {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - since) / 1000));
  const text = `${Math.floor(s / 3600) > 0 ? `${Math.floor(s / 3600)}:` : ''}${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  return (
    <span class="presenter-clock" title="Time since the presentation started" role="timer">
      <WorkspaceIcon name="timer" size={14} />
      {text}
    </span>
  );
}

/** The controls: the slide's number, back and on, the clock, ending the show, and moving the pane. */
export function PresenterControls({ ctl, p }: { ctl: Controller; p: PresenterState }): JSX.Element {
  const dock = ctl.presenterDock();
  const count = p.slides.length;
  return (
    <div class="presenter-controls">
      <button class="icon-button small" title="Previous slide" aria-label="Previous slide" disabled={p.index <= 0} onClick={() => ctl.presenterGo(p.index - 1)}>
        <WorkspaceIcon name="chevron-left" size={16} />
      </button>
      <span class="presenter-count" aria-live="polite">
        {p.index + 1} / {count}
      </span>
      <button class="icon-button small" title="Next slide" aria-label="Next slide" disabled={p.index >= count - 1} onClick={() => ctl.presenterGo(p.index + 1)}>
        <WorkspaceIcon name="chevron-right" size={16} />
      </button>
      <Clock since={p.startedAt} />
      <span class="presenter-spacer" />
      <button
        class="icon-button small"
        title={dock === 'bottom' ? 'Move the presenter pane to the right-hand sidebar' : 'Move the presenter pane to the bottom of the page'}
        aria-label={dock === 'bottom' ? 'Move to the sidebar' : 'Move to the bottom'}
        onClick={() => ctl.setPresenterDock(dock === 'bottom' ? 'right' : 'bottom')}
      >
        <WorkspaceIcon name={dock === 'bottom' ? 'panel-right' : 'panel-bottom'} size={16} />
      </button>
      <button class="pill-button destructive small" title="End the presentation (Esc in the slides)" onClick={() => ctl.presenterStop()}>
        <WorkspaceIcon name="square" size={12} /> End
      </button>
    </div>
  );
}

/**
 * The presenter's pane: every slide in one strip, each as large as the pane allows, the one on the screen highlighted
 * (with the letters of its notes) and the next ones after it; beside the strip, the notes of the slide on the screen. At
 * the bottom of the page the strip runs across and the notes are at its right; in the sidebar it runs down and the notes
 * are below it. Picking a slide, or going back and on, shows it on the screen too; a slide changed there is followed here,
 * and the strip brings it to the front.
 */
export function PresenterPane({ ctl, withControls = true }: { ctl: Controller; withControls?: boolean }): JSX.Element | null {
  const p = ctl.presenter.value;
  const strip = useRef<HTMLDivElement>(null);
  const dock = ctl.presenterDock();
  // each slide is as tall as the strip (at the bottom) or as wide as it (in the sidebar)
  const [room, setRoom] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = strip.current;
    if (!el) return;
    const measure = (): void => setRoom({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [dock, !!p]);
  const slideW = p ? Math.max(0, Math.floor(dock === 'bottom' ? ((room.h - FRAME) * p.size.w) / p.size.h : room.w - FRAME)) : 0;
  // the slide on the screen comes to the start of the strip, so the ones after it follow (scrolling the strip only, never
  // the page); again when the slides change size, which moves it
  useEffect(() => {
    const el = strip.current;
    const slide = el?.querySelector<HTMLElement>(`[data-i="${p?.index ?? 0}"]`);
    if (!el || !slide) return;
    const gap = 8;
    if (dock === 'bottom') el.scrollTo({ left: Math.max(0, slide.offsetLeft - gap), behavior: 'smooth' });
    else el.scrollTo({ top: Math.max(0, slide.offsetTop - gap), behavior: 'smooth' });
  }, [p?.index, dock, slideW]);
  if (!p) return null;
  const notes = p.notes[p.index] ?? '';
  const onKey = (e: KeyboardEvent): void => {
    if ((e.target as HTMLElement).closest('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown') ctl.presenterGo(p.index + 1);
    else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp') ctl.presenterGo(p.index - 1);
    else if (k === 'Home') ctl.presenterGo(0);
    else if (k === 'End') ctl.presenterGo(p.slides.length - 1);
    else return;
    e.preventDefault();
  };
  return (
    <div class={`presenter-pane deck-scope dock-${dock}`} tabIndex={-1} onKeyDown={onKey} aria-label={`Presenter: ${p.title}`}>
      <style>{p.css}</style>
      {withControls && <PresenterControls ctl={ctl} p={p} />}
      <div class="presenter-body">
        <div
          class="presenter-strip"
          ref={strip}
          role="listbox"
          aria-label="The slides"
          onWheel={(e) => {
            // at the bottom a mouse wheel scrolls the strip along, as it is laid out
            const el = strip.current;
            if (!el || dock !== 'bottom' || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
            el.scrollLeft += e.deltaY;
            e.preventDefault();
          }}
        >
          {p.presenterSlides.map((html, i) => (
            <button
              key={i}
              data-i={i}
              role="option"
              aria-selected={i === p.index}
              class={`presenter-thumb ${i === p.index ? 'on' : ''} ${i === p.index + 1 ? 'next' : ''}`}
              title={i === p.index ? `Slide ${i + 1}, on the screen` : `Show slide ${i + 1}`}
              onClick={() => ctl.presenterGo(i)}
            >
              <SlideView html={html} size={p.size} width={slideW} label={`Slide ${i + 1}${i === p.index ? ', on the screen' : ''}`} />
              <span class="presenter-thumb-n">{i === p.index ? `${i + 1} · on the screen` : i === p.index + 1 ? `${i + 1} · next` : i + 1}</span>
            </button>
          ))}
        </div>
        <div class="presenter-notes" aria-label={`Notes for slide ${p.index + 1}`}>
          {notes ? <div dangerouslySetInnerHTML={{ __html: notes }} /> : <p class="presenter-none">No notes for this slide.</p>}
        </div>
      </div>
    </div>
  );
}
