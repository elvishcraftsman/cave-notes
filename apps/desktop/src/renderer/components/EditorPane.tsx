import { NoteEditor } from '@cave-notes/editor';
import { frameObserver } from '@cave-notes/editor';
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { AttributeSource } from '../../shared/api';
import type { Controller } from '../controller';
import { createViewHost } from '../views/ViewBlock';
import { createCanvasHost } from '../canvas/host';
import { createViewFileHost } from '../views/ViewBlock';
import { createEmbedHost } from '../views/embedHost';
import { ChildrenBar } from './ChildrenBar';
import { FloatingMenu, MenuItem, StatusPage } from './Overlays';
import { parseViewSet, savedViewTemplate } from '@cave-notes/ui-views';
import { MAX_ZOOM, MIN_ZOOM } from '@cave-notes/ui-canvas';
import { stripExt } from '../paths';
import { PagePropsButton } from './PageProps';
import { ALL_ICON_NAMES, Icon, WorkspaceIcon } from './icons';
import { narrow } from '../layout';

/**
 * On a canvas page, the zoom controls zoom the canvas (the canvas has no zoom bar of its own in a page): out, the level (a
 * click goes back to 100%), in, show everything, and the switch between editing and view mode.
 */
function CanvasZoom({ ctl }: { ctl: Controller }): JSX.Element | null {
  ctl.canvasTick.value; // redraw as the canvas zooms and changes mode
  const cv = ctl.canvasView.value;
  if (!cv) return null;
  const z = cv.viewport.zoom;
  const viewing = cv.isViewMode;
  const modeLabel = cv.isLocked ? 'This page cannot be changed' : viewing ? 'View mode is on: click to edit the canvas' : 'Switch to view mode: no changes, and a click on a card goes there';
  return (
    <div class="zoom-controls" role="group" aria-label="Zoom the canvas">
      <button class="corner-button" title="Zoom out (Ctrl+wheel or a pinch too; − on the canvas)" aria-label="Zoom out" disabled={z <= MIN_ZOOM + 0.001} onClick={() => cv.zoomBy(1 / 1.25)}>
        <WorkspaceIcon name="minus" size={16} />
      </button>
      <button class={`corner-button zoom-level ${Math.abs(z - 1) > 0.005 ? 'zoomed' : ''}`} title="Back to 100%" aria-label={`Zoom ${Math.round(z * 100)}%, back to 100%`} onClick={() => cv.zoomTo(1)}>
        {Math.round(z * 100)}%
      </button>
      <button class="corner-button" title="Zoom in (Ctrl+wheel or a pinch too; + on the canvas)" aria-label="Zoom in" disabled={z >= MAX_ZOOM - 0.001} onClick={() => cv.zoomBy(1.25)}>
        <WorkspaceIcon name="plus" size={16} />
      </button>
      <button class="corner-button" title="Show everything (Home on the canvas)" aria-label="Show everything" onClick={() => cv.fit()}>
        <Icon name="scan" />
      </button>
      <button class={`corner-button ${viewing ? 'active' : ''}`} title={modeLabel} aria-label={modeLabel} aria-pressed={viewing} disabled={cv.isLocked} onClick={() => cv.setViewMode(!viewing)}>
        <Icon name={viewing ? 'eye' : 'pencil'} />
      </button>
    </div>
  );
}

/**
 * The two buttons beside the zoom controls: to the very top of the page and to the very bottom. Just after a jump, the button
 * that made it takes you back to where you were; scrolling away from where the jump landed makes it a jump again.
 */
function JumpButtons({ ctl, path, source }: { ctl: Controller; path: string; source: boolean }): JSX.Element | null {
  const ed = ctl.editor;
  const [place, setPlace] = useState({ top: true, bottom: false, scrolls: false });
  type Back = { dir: 'top' | 'bottom'; snapshot: ReturnType<NonNullable<typeof ed>['scrollSnapshot']>; landed: number | null };
  const back = useRef<Back | null>(null);
  const jumping = useRef(false);
  const [, setTick] = useState(0);
  const redraw = (): void => setTick((t) => t + 1);
  useEffect(() => {
    if (!ed) return;
    const el = ed.view.scrollDOM;
    back.current = null;
    redraw();
    const look = (): void => {
      const max = el.scrollHeight - el.clientHeight;
      setPlace({ top: el.scrollTop <= 2, bottom: el.scrollTop >= max - 2, scrolls: max > 40 });
      // moving well away from where a jump landed forgets the way back (not while the jump is still settling)
      const b = back.current;
      if (b && !jumping.current && b.landed !== null && Math.abs(el.scrollTop - b.landed) > 48) { back.current = null; redraw(); }
    };
    look();
    el.addEventListener('scroll', look, { passive: true });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(look);
    ro?.observe(el);
    ro?.observe(ed.view.contentDOM);
    return () => {
      el.removeEventListener('scroll', look);
      ro?.disconnect();
    };
  }, [ed, path, source]);
  if (!ed || !place.scrolls) return null;
  const go = (dir: 'top' | 'bottom'): void => {
    const el = ed.view.scrollDOM;
    const b = back.current;
    if (b && b.dir === dir) {
      back.current = null;
      ed.restoreScroll(b.snapshot);
      redraw();
      return;
    }
    const snapshot = ed.scrollSnapshot();
    const before = el.scrollTop;
    back.current = { dir, snapshot, landed: null };
    jumping.current = true;
    redraw();
    void ed.jumpTo(dir).then(() => {
      jumping.current = false;
      const now = back.current;
      if (now?.dir === dir && now.landed === null) {
        if (Math.abs(el.scrollTop - before) <= 2) back.current = null; // it was there already
        else now.landed = el.scrollTop;
      }
      redraw();
    });
  };
  const button = (dir: 'top' | 'bottom'): JSX.Element => {
    const isBack = back.current?.dir === dir;
    const there = dir === 'top' ? place.top : place.bottom;
    const label = isBack ? 'Back to where you were' : dir === 'top' ? 'Jump to the top of the page' : 'Jump to the bottom of the page';
    return (
      <button class={`corner-button jump-button ${isBack ? 'active' : ''}`} title={label} aria-label={label} disabled={!isBack && there} onClick={() => go(dir)}>
        <Icon name={isBack ? 'back' : dir === 'top' ? 'chevron-up' : 'chevron-down'} />
      </button>
    );
  };
  return (
    <div class="jump-buttons" role="group" aria-label="Jump">
      {button('top')}
      {button('bottom')}
    </div>
  );
}

/** Where an attribute comes from, in words. */
function originLabel(o: AttributeSource['source']): string {
  switch (o.kind) {
    case 'page':
      return 'set on this page';
    case 'children':
      return `from the children: block of ${stripExt(o.page)}`;
    case 'inherited':
      return `handed down by ${stripExt(o.page)}`;
    case 'workspace':
      return 'a workspace-wide property';
    default:
      return 'a default (schema or template)';
  }
}

/** The corner mark that lists every attribute of the page and where each one is set. Sits right of the automations mark. */
function AttributeIndicator({ ctl }: { ctl: Controller }): JSX.Element | null {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<AttributeSource[] | null>(null);
  const cur = ctl.current.value;
  useEffect(() => {
    setOpen(false);
    setList(null);
  }, [cur?.path]);
  useEffect(() => {
    if (!open || !cur?.exists) return;
    let live = true;
    void ctl.ws.attributeSources(cur.path).then((l) => live && setList(l), () => live && setList([]));
    return () => {
      live = false;
    };
  }, [open, cur?.path]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onDown = (e: MouseEvent): void => {
      if (!(e.target as HTMLElement).closest?.('.attribute-indicator')) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);
  if (!cur?.exists) return null;
  return (
    <div class="attribute-indicator">
      <button class={`corner-button ${open ? 'open' : ''}`} title="Properties of this page" aria-label="Properties of this page" aria-expanded={open} onClick={() => setOpen(!open)}>
        <WorkspaceIcon name="list" size={16} />
      </button>
      {open && (
        <div class="automation-popover attribute-popover" role="dialog" aria-label="Properties of this page">
          {list === null ? (
            <p class="attribute-none">Loading…</p>
          ) : list.length === 0 ? (
            <p class="attribute-none">This page has no properties.</p>
          ) : (
            <table class="attribute-table">
              <tbody>
                {list.map((a) => (
                  <tr key={a.key}>
                    <th scope="row">{a.key}</th>
                    <td class="attribute-value">{a.value === '' ? <em>blank</em> : a.value}</td>
                    <td class="attribute-origin">{originLabel(a.source)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

/** The corner mark of a page that meets the criteria of automation rules; a click shows the rules as they are written. */
function AutomationIndicator({ ctl }: { ctl: Controller }): JSX.Element | null {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const cur = ctl.current.value;
  const { path, hits } = ctl.automationHits.value;
  useEffect(() => {
    setOpen(false);
    setShown(null);
  }, [cur?.path]);
  useEffect(() => {
    if (!open) setShown(null);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onDown = (e: MouseEvent): void => {
      if (!(e.target as HTMLElement).closest?.('.automation-indicator')) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);
  if (!cur?.exists || path !== cur.path || hits.length === 0) return null;
  const label = hits.length === 1 ? `Automation rule “${hits[0]!.name}” applies to this page` : `${hits.length} automation rules apply to this page`;
  return (
    <div class="automation-indicator">
      <button class={`corner-button ${open ? 'open' : ''}`} title={label} aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>
        <WorkspaceIcon name="zap" size={16} />
        {hits.length > 1 && <span class="automation-count">{hits.length}</span>}
      </button>
      {open && (
        <div class="automation-popover" role="dialog" aria-label="Automation rules for this page">
          <ul class="automation-list">
            {hits.map((h) => {
              const isOpen = hits.length === 1 || shown === h.id;
              return (
                <li key={h.id} class={isOpen ? 'open' : ''}>
                  <button class="automation-row" aria-expanded={isOpen} onClick={() => setShown(isOpen && hits.length > 1 ? null : h.id)}>
                    <span class="automation-name">{h.name === h.id ? h.id : `${h.name} (${h.id})`}</span>
                    <span class="automation-triggers"> · runs on {h.triggers.join(', ')}</span>
                  </button>
                  {isOpen && <pre>{h.definition}</pre>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

export function EditorPane({ ctl }: { ctl: Controller }): JSX.Element {
  const host = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLDivElement>(null);

  // Pinching a touchpad reaches a page as the wheel with Ctrl held, as Ctrl and a mouse wheel do: both zoom this tab
  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey || e.defaultPrevented) return;
      e.preventDefault();
      const dy = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 40 : e.deltaY;
      // a mouse wheel's notch is a step; a pinch comes in small amounts, and zooms smoothly
      if (Math.abs(dy) >= 40 && Number.isInteger(dy)) ctl.zoomStep(dy < 0 ? 1 : -1);
      else ctl.setZoom(ctl.zoom * Math.exp(-dy / 100));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [ctl]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ed = new NoteEditor({
      parent: el,
      onChange: () => ctl.onEditorChange(),
      onOutline: (items) => ctl.setOutline(items),
      onOpenLink: (link, e) => void ctl.followLink(link, e.shiftKey),
      onRunAutomation: (ruleId) => void ctl.runAutomationButton(ruleId),
      onPreviewSlide: (line) => ctl.previewSlideAt(line),
      ...(ctl.caps.shell ? { codeRun: { run: (req: Parameters<typeof ctl.runCodeBlock>[0]) => ctl.runCodeBlock(req), stop: () => ctl.stopCodeBlock() } } : {}),
      onLinkMenu: (link, e) => ctl.openLinkMenu(link, e),
      onDropFiles: (files, pos) => void ctl.dropFiles(files, pos),
      onPasteImages: (images, from, to) => void ctl.pasteImages(images, from, to),
      onDropPage: (path, pos, root) => void ctl.dropPageInEditor(path, pos, root),
      onDropFile: (path, pos, root) => void ctl.dropWorkspaceFileInEditor(path, pos, root),
      ...(ctl.caps.exportDocuments ? { onExportTable: (format: 'csv' | 'xlsx' | 'ods', table: { head: string[]; rows: string[][] }) => void ctl.exportTable(format, table) } : {}),
      onSave: () => void ctl.flush(),
      onLineChange: () => ctl.onEditorLineChange(),
      onSelection: (t) => ctl.onEditorSelection(t),
      schemaAttributes: () => ctl.facetKeys.value,
      dataFiles: () => ctl.dataFileNames(),
      savedQueryNames: () => ctl.saved.value.queries.map((q) => q.name),
      knownNames: {
        presentationThemes: () => ctl.presentationThemes().map((t) => t.name),
        exportStyles: () => ctl.exportStyleSets().map((x) => x.set.name),
        iconNames: () => ALL_ICON_NAMES,
      },
      onFootnoteOrphan: (o) => void ctl.askOrphanFootnote(o),
      slashMenu: !ctl.caps.softKeyboard,
      slashItems: ctl.slashMenuItems(),
      viewProblem: (src: string) => {
        const r = parseViewSet(src);
        return r.ok ? (r.set.warnings[0] ?? null) : r.error;
      },
      onBlur: () => ctl.onEditorBlur(),
      spell: ctl.spellHost,
      thesaurus: ctl.thesaurusHost,
      onMakeSnippet: (view) => ctl.makeSnippetFrom(view),
      savedViews: () => ctl.saved.value.queries.map((x) => ({ label: x.title ?? x.name, template: savedViewTemplate(x.name) })),
      // `[[@…` names a snippet or template block (`![[@name]]`); anything else, a page
      wikilinkCompletions: async (q) => (q.startsWith('@') ? ctl.templateSuggestions(q.slice(1)) : (await ctl.suggest(q)).map((s) => ({ label: s.label, detail: stripExt(s.path) }))),
      fixCapitals: ctl.settings.value.fixCapitals,
      createLinkedPage: (name) => void ctl.createLinkedPage(name),
      linkStatus: ctl.wikiStatus,
      resolveAsset: ctl.assetUrl,
      viewBlock: createViewHost(ctl),
      embed: createEmbedHost(ctl),
      canvas: createCanvasHost(ctl),
      viewFile: createViewFileHost(ctl),
      onCanvas: (cv, present) => ctl.setCanvasView(cv, present),
    });
    ctl.attachEditor(ed);
    const scroller = ed.view.scrollDOM;
    // Pressing on the scrollbar (or the margin beside the text) must not take the focus from the text: with the focus on the
    // scrolling box, arrow keys only scroll or highlight the box and the cursor is lost.
    const keepFocus = (e: MouseEvent): void => {
      if (e.target === scroller && ed.hasFocus()) e.preventDefault();
    };
    scroller.addEventListener('mousedown', keepFocus);
    // If the focus did end up on the editor's box rather than in the text, an arrow or typing key goes back to the cursor
    const pane0 = el.parentElement;
    const keyBack = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      const a = document.activeElement;
      if (!a || (a !== scroller && a !== ed.view.dom && a !== el && a !== pane0)) return;
      if (ctl.dialog.value || !ctl.current.value?.exists) return;
      const nav = e.key.startsWith('Arrow') || ['Home', 'End', 'PageUp', 'PageDown'].includes(e.key);
      const typing = e.key.length === 1 || ['Enter', 'Backspace', 'Delete'].includes(e.key);
      if (!nav && !typing) return;
      ed.focus();
      ed.revealCursor();
      if (nav) e.preventDefault(); // the first press only brings you back to the cursor
    };
    document.addEventListener('keydown', keyBack, true);
    let raf = 0;
    const onScroll = (): void => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => ctl.updateActiveHeading());
    };
    // "at the bottom" drives the sub-page bar: true when there is nothing further to scroll to
    const measure = (): void => {
      const atEnd = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 4;
      if (ctl.atBottom.value !== atEnd) ctl.atBottom.value = atEnd;
      markIndicatorRoom();
    };
    // The automation mark sits at the far right of the editor, beside the scrollbar, whatever the text margins are. Only
    // when the text itself runs close to that edge (a narrow window) does the attributes' info button make room for it.
    const markIndicatorRoom = (): void => {
      const holder = el.parentElement;
      if (!holder) return;
      const bar = scroller.offsetWidth - scroller.clientWidth;
      holder.style.setProperty('--scrollbar-w', `${Math.max(0, bar)}px`);
      const gap = scroller.getBoundingClientRect().right - bar - ed.view.contentDOM.getBoundingClientRect().right;
      holder.classList.toggle('text-near-edge', gap < 40);
      // The corner groups (sidebar, source and zoom at the left; the page's marks at the right) float over the editor. Where
      // one would lie over the text column (a narrow window), the first line starts below them; once text is scrolled up
      // under a group, that group gets a solid plate (the classes the stylesheet keys on).
      const content = ed.view.contentDOM;
      const cs = getComputedStyle(content);
      const box = content.getBoundingClientRect();
      const textLeft = box.left + (parseFloat(cs.paddingLeft) || 0);
      const textRight = box.right - (parseFloat(cs.paddingRight) || 0);
      const left = holder.querySelector<HTMLElement>('.editor-corner-left')?.getBoundingClientRect();
      const right = holder.querySelector<HTMLElement>('.page-indicators')?.getBoundingClientRect();
      // a canvas or a view file hides the text (it measures as nothing): nothing is under the corners, which then look as on any page
      const shown = box.width > 0 && box.height > 0;
      const overLeft = shown && !!left && left.width > 0 && textLeft < left.right + 6;
      const overRight = shown && !!right && right.width > 0 && textRight > right.left - 6;
      holder.classList.toggle('text-under-corner', overLeft || overRight);
      // where the text's first line is now, after any move down: above a group's bottom edge means text is under it
      const textTop = content.getBoundingClientRect().top + (parseFloat(getComputedStyle(content).paddingTop) || 0);
      holder.classList.toggle('text-scrolled-left', overLeft && textTop < left!.bottom);
      holder.classList.toggle('text-scrolled-right', overRight && textTop < right!.bottom);
    };
    // the children bar lies over the bottom of the editor: tell the editor, so typing scrolls the text above the bar
    const pane = el.parentElement;
    const insetNow = (): void => {
      const bar = pane?.querySelector<HTMLElement>('.children-bar:not(.docked)');
      const inset = pane && bar ? Math.max(0, pane.getBoundingClientRect().bottom - bar.getBoundingClientRect().top) : 0;
      ed.setBottomInset(inset);
    };
    const onScrollAll = (): void => {
      measure();
      onScroll();
      const down = scroller.scrollTop > Math.max(300, scroller.clientHeight * 0.6);
      if (ctl.scrolledDown.value !== down) ctl.scrolledDown.value = down;
    };
    const barWatch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(insetNow);
    const mo = typeof MutationObserver === 'undefined' || !pane ? null : new MutationObserver(() => {
      barWatch?.disconnect();
      const bar = pane.querySelector('.children-bar');
      if (bar) barWatch?.observe(bar);
      barWatch?.observe(pane);
      insetNow();
    });
    mo?.observe(pane!, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    if (pane) barWatch?.observe(pane);
    insetNow();
    scroller.addEventListener('scroll', onScrollAll, { passive: true });
    const ro = typeof ResizeObserver === 'undefined' ? null : frameObserver(measure);
    ro?.observe(scroller);
    ro?.observe(ed.view.contentDOM);
    // the corner groups change width as buttons come and go (a page's marks arrive after it opens; the zoom level's text)
    for (const sel of ['.editor-corner-left', '.page-indicators']) {
      const g = pane?.querySelector(sel);
      if (g) ro?.observe(g);
    }
    measure();
    return () => {
      cancelAnimationFrame(raf);
      mo?.disconnect();
      barWatch?.disconnect();
      ro?.disconnect();
      scroller.removeEventListener('scroll', onScrollAll);
      scroller.removeEventListener('mousedown', keepFocus);
      document.removeEventListener('keydown', keyBack, true);
      ed.destroy();
    };
  }, [ctl]);

  // while a page is shown early (before its workspace is open) the open page is another one: nothing of it is drawn
  const cur = ctl.quick.value ? null : ctl.current.value;
  const conflict = ctl.quick.value ? null : ctl.conflict.value;
  // while a tab switch loads its page, the old page stays up (or the area stays blank): no "Select a Page" flash in between
  const switching = ctl.tabSwitching.value;
  const showEditor = !!cur?.exists || !!ctl.quick.value || switching === 'page';
  const menu = ctl.linkMenu.value;
  const closeMenu = (): void => {
    ctl.linkMenu.value = null;
  };

  return (
    <div ref={pane} class={`editor-pane ${showEditor && cur?.exists ? 'has-attributes' : ''} ${showEditor && ctl.automationHits.value.hits.length > 0 && ctl.automationHits.value.path === cur?.path ? 'has-automation' : ''} ${showEditor && ctl.children.value.length > 0 ? 'has-children' : ''} ${ctl.settings.value.childrenDocked ? 'bar-docked' : ''} ${ctl.presenter.value && ctl.presenterDock() === 'bottom' ? 'presenting-bottom' : ''} ${ctl.typingMode() ? 'typing' : ''} ${cur && !cur.exists ? 'no-page' : ''}`}>
      <div class="editor-corner-left">
        {!narrow.value && !!ctl.workspace.value && !ctl.activeSingle.value && !ctl.settings.value.showLeft && (
          <button class="corner-button editor-menu-button" title="Show the page sidebar (F9)" aria-label="Show the page sidebar" onClick={() => ctl.toggleLeft()}>
            <Icon name="menu" />
          </button>
        )}
        {showEditor && cur?.exists && /\.canvas$/i.test(cur.path) && ctl.canvasView.value ? <CanvasZoom ctl={ctl} /> : showEditor && (
          <div class="zoom-controls" role="group" aria-label="Zoom this tab">
            <button class="corner-button" title="Zoom out (this tab; pinch or Ctrl+wheel too)" aria-label="Zoom out" disabled={ctl.zoom <= 0.5} onClick={() => ctl.zoomStep(-1)}>
              <WorkspaceIcon name="minus" size={16} />
            </button>
            <button class={`corner-button zoom-level ${ctl.zoom !== 1 ? 'zoomed' : ''}`} title="Back to 100%" aria-label={`Zoom ${Math.round(ctl.zoom * 100)}%, back to 100%`} onClick={() => ctl.setZoom(1)}>
              {Math.round(ctl.zoom * 100)}%
            </button>
            <button class="corner-button" title="Zoom in (this tab; pinch or Ctrl+wheel too)" aria-label="Zoom in" disabled={ctl.zoom >= 3} onClick={() => ctl.zoomStep(1)}>
              <WorkspaceIcon name="plus" size={16} />
            </button>
          </div>
        )}
        {showEditor && !!cur?.exists && !ctl.quick.value && <PagePropsButton ctl={ctl} />}
        {showEditor && !!cur?.exists && !ctl.quick.value && !/\.(canvas|view)$/i.test(cur.path) && <JumpButtons ctl={ctl} path={cur.path} source={ctl.sourceView.value} />}
      </div>
      {ctl.pagesLoading.value > 0 && (
        <div class="page-spinner" role="status" aria-label="Opening the page">
          <svg class="busy-ring indeterminate" width="36" height="36" viewBox="0 0 56 56" aria-hidden="true">
            <circle class="busy-track" cx="28" cy="28" r="22" fill="none" stroke-width="5" />
            <circle class="busy-arc" cx="28" cy="28" r="22" fill="none" stroke-width="5" stroke-linecap="round" stroke-dasharray="38.7 138.2" transform="rotate(-90 28 28)" />
          </svg>
        </div>
      )}
      {conflict && (
        <div class="banner" role="alert">
          <span>{conflict.diskHash === null ? 'This page was removed from disk, but you have unsaved changes.' : 'This page changed on disk while you were editing it.'}</span>
          <div class="banner-actions">
            {conflict.diskHash !== null && (
              <button class="pill-button" onClick={() => void ctl.resolveConflict('reload')}>
                Load Their Version
              </button>
            )}
            <button class="pill-button" onClick={() => void ctl.resolveConflict('overwrite')}>
              {conflict.diskHash === null ? 'Save Again' : 'Keep Mine'}
            </button>
          </div>
        </div>
      )}

      <div class={`editor-host ${showEditor ? '' : 'hidden'}`} ref={host} />
      <div class="page-indicators">
        {showEditor && !!cur?.exists && !ctl.quick.value && ctl.canShowSource(cur.path) && (
          <button
            class={`corner-button source-view-button ${ctl.sourceView.value ? 'active' : ''}`}
            title={/\.view$/i.test(cur.path)
              ? (ctl.sourceView.value ? 'Show as a view' : 'Show the view file as text: its settings and properties')
              : /\.canvas$/i.test(cur.path) ? (ctl.sourceView.value ? 'Show as a canvas' : 'Show the canvas file as text: its properties and its JSON')
              : (ctl.sourceView.value ? 'Show the page (Alt+Z wraps the source’s long lines)' : 'Show the page’s Markdown source')}
            aria-label={ctl.sourceView.value ? (/\.view$/i.test(cur.path) ? 'Show as a view' : 'Show the page') : (/\.view$/i.test(cur.path) ? 'Show the view file as text' : /\.canvas$/i.test(cur.path) ? 'Show the canvas file as text' : 'Show the Markdown source')}
            aria-pressed={ctl.sourceView.value}
            onClick={() => ctl.toggleSourceView()}
          >
            <Icon name={ctl.sourceView.value ? 'page' : 'code'} />
          </button>
        )}
        <AutomationIndicator ctl={ctl} />
        <AttributeIndicator ctl={ctl} />
      </div>

      {menu && (
        <FloatingMenu x={menu.x} y={menu.y} onClose={closeMenu}>
          {menu.target.kind === 'broken' ? (
            <MenuItem icon="warning" label="Edit Link" onClick={() => { closeMenu(); ctl.editor?.cursorIntoLink(menu.link); }} />
          ) : (
            (() => {
              const t = menu.target;
              return (
                <>
                  <MenuItem icon="page" label="Open" onClick={() => { closeMenu(); void ctl.followLink(menu.link); }} />
                  {t.kind === 'page' && <MenuItem icon="page" label="Open in New Tab" onClick={() => { closeMenu(); void ctl.followLink(menu.link, true); }} />}
                  {ctl.caps.systemFileActions && <MenuItem icon="folder" label="Reveal in File Explorer" onClick={() => { closeMenu(); void ctl.revealLinkTarget(t); }} />}
                </>
              );
            })()
          )}
        </FloatingMenu>
      )}

      {((cur && !ctl.activeSingle.value) || (ctl.presenter.value && ctl.presenterDock() === 'bottom')) && <ChildrenBar ctl={ctl} />}

      {!cur && !switching && (
        <StatusPage icon="cave" title="Select a Page" description="Choose a page from the sidebar, or create a new one.">
          <button class="pill-button suggested" onClick={() => void ctl.newPageIn(null)}>
            New Page
          </button>
        </StatusPage>
      )}
      {cur && !cur.exists && (
        <StatusPage icon="folder" title={stripExt(cur.path).split('/').pop() ?? ''} description="This is a folder of pages. It does not have a page of its own yet.">
          <button class="pill-button suggested" onClick={() => void ctl.createVirtualPage()}>
            Create Page
          </button>
        </StatusPage>
      )}
    </div>
  );
}
