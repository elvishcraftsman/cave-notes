import { SIDES, type Canvas, type CanvasEdge, type CanvasNode, type FileNode, type LinkNode, type Side, type TextNode } from './model';
import {
  DEFAULT_LINE_WIDTH, lineStyleOf, lineWidthOf,
  MAX_ZOOM, MIN_ZOOM, PRESET_COLORS, PRESET_NAMES, type Point, type Rect, type Viewport,
  DEFAULT_FILE_SIZE, EXPANDED_FILE_SIZE, addEdge, addGroup, addLinkNode, addFileNode, addTextNode, alignNodes, anchor, boundsOf, bringToFront, cssColor, duplicateNodes, edgeGeometry, fitViewport, intersects, isExpanded,
  moveNodes, nodeById, reconnectEdge, removeEdges, removeNodes, resizeNode, sendToBack, toCanvasPoint, updateEdge, updateNode, zoomAt,
  SHAPES, SHAPE_NAMES, SHAPE_PRESETS, addShapeNode, arrowEnds, borderStyleOf, copyFragment, cycleArrows, settleGroups, addFreeEdge, detachEnd, edgeGeometryOf, layoutEdges, separateEnds, moveEdges, FREE_EDGE_LENGTH, distributeNodes, parseFragment, pasteFragment, shapeOf, anchorAt, straightLanding, stepOrder, isFront, resizeKeepingEnds, reorderEnd, BORDER_STYLES, LINE_STYLES, type BorderStyle, type LineStyle,
} from './ops';
import { CANVAS_CSS } from './style';

/**
 * The canvas on the screen. It draws a `Canvas`, lets the person change it, and reports each finished change through
 * `host.onChange` as a whole new `Canvas` (a drag is one change, made when the pointer is let go), so the text editor
 * that holds the file can make it one undoable step. How the inside of a node is drawn is the host's business: the app
 * draws Markdown with the same editor it uses for pages.
 */

/** Something the host mounted inside a node, which the view can update, focus and remove. */
export interface Mounted {
  update(text: string): void;
  focus(): void;
  destroy(): void;
}

export interface CanvasHost {
  /** Draw the Markdown of a text node into `el`. With `edit`, it is an editor and calls `onText` as the text changes. */
  mountText(el: HTMLElement, node: TextNode, opts: { edit: boolean; onText: (text: string) => void; onDone: () => void; view?: () => boolean }): Mounted;
  /** In view mode a click lands on something inside a card (a link of its text): follow it. True when it did. */
  followIn?(target: HTMLElement): boolean;
  /** Remembered choices of the person (`snap`: snapping to the grid; `view`: the view mode), kept by the app. */
  pref?: { get(key: 'snap' | 'view'): boolean; set(key: 'snap' | 'view', value: boolean): void };
  /** Fill a file node: its name and place when it is small, a preview of a page or the picture when `expanded`. */
  fillFile(el: HTMLElement, node: FileNode, expanded: boolean): void;
  /** Fill a link node. */
  fillLink(el: HTMLElement, node: LinkNode): void;
  openFile(node: FileNode): void;
  openUrl(url: string): void;
  /** Ask for a file of the workspace to put on the canvas; null when cancelled. */
  chooseFile(): Promise<string | null>;
  /** Where a picture of the workspace (a path from its top) can be loaded from, or null when there is none. */
  imageUrl?(path: string): string | null;
  /** Ask for a picture of the workspace: its path, or null when none was chosen. */
  chooseImage?(): Promise<string | null>;
  /** Ask for a web address; null when cancelled. */
  askUrl(): Promise<string | null>;
  /** Could what is being dragged over the canvas be dropped on it (by the kinds of data it carries)? */
  canDrop?(types: readonly string[]): boolean;
  /** The workspace paths of the files and pages dropped on the canvas. */
  dropPaths?(data: DataTransfer): string[];
  /** A finished change: the whole canvas as it is now. */
  onChange(canvas: Canvas): void;
}

/** A host that needs no app: text in a `<textarea>` or a `<div>`, files and links as plain cards. */
export function plainHost(onChange: (c: Canvas) => void = () => {}): CanvasHost {
  return {
    mountText(el, node, opts) {
      if (!opts.edit) {
        el.style.whiteSpace = 'pre-wrap'; // every line break of the text is one
        el.textContent = node.text;
        return { update: (t) => void (el.textContent !== t && (el.textContent = t)), focus() {}, destroy: () => void (el.textContent = '') };
      }
      const ta = document.createElement('textarea');
      ta.className = 'cv-plain-edit';
      ta.value = node.text;
      ta.addEventListener('input', () => opts.onText(ta.value));
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') opts.onDone();
      });
      el.replaceChildren(ta);
      return { update: (t) => void (ta.value = t), focus: () => ta.focus(), destroy: () => ta.remove() };
    },
    fillFile: (el, node) => void (el.textContent = node.file),
    fillLink: (el, node) => void (el.textContent = node.url),
    openFile() {},
    openUrl() {},
    chooseFile: async () => null,
    askUrl: async () => null,
    onChange,
  };
}

interface Rec { el: HTMLElement; shape: HTMLElement; body: HTMLElement; sig: string; mounted: Mounted | null; editing: boolean; tab?: HTMLElement }

/** Files a card can show as a picture. */
const IMAGE_FILE = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;

/** One step of the grid: the distance between the dots of the background. */
export const GRID = 25;

type Mode =
  | { kind: 'idle' }
  | { kind: 'pan'; from: Point; vp: Viewport; click?: string }
  | { kind: 'move'; ids: string[]; start: Point; base: Canvas; moved: boolean }
  | { kind: 'resize'; id: string; handle: string; start: Point; rect: Rect; base: Canvas }
  | { kind: 'connect'; from: string; side: Side; at: Point; target: Target | null }
  | { kind: 'reconnect'; edge: string; end: 'from' | 'to'; at: Point; target: Target | null }
  | { kind: 'rubber'; from: Point; to: Point; add: boolean; base: Set<string> };

/** A node and the side of it an arrow would join. */
/**
 * Where an arrow being drawn or moved would join: a card and its side. An arrow drawn to the card itself (not to one of its
 * dots) lands where it runs straightest, given as places along the sides (`fromPos`, `toPos`; null is the middle).
 */
/**
 * Where an arrow being drawn, or an end being moved, would join: card and side, and (for a straight or placed landing) the place
 * along that side (`toPos`) and the place of the other end along its side (`fromPos`). `fromSide`: the other end moves to this
 * side of its card (so the arrow can run straight).
 */
interface Target { id: string; side: Side; fromPos?: number | null; toPos?: number | null; straight?: boolean; fromSide?: Side }

/** A start for a level or upright line: a point (on a side of a card, which it goes out from), and its place along that side. */
interface RayStart { point: Point; side: Side | null; pos: number | null }

const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
/** The band along a card's edge that picks the card up, in pixels of the screen: this far outside it and inside its border. */
const EDGE_OUT = 4;
const EDGE_IN = 6;
/** How far outside a card (pixels of the screen) the pointer shows its dots for arrows: as far as the dots reach. */
const PORT_REACH = 28;
/** How far (pixels of the screen) from the middle of a dot for arrows a press still takes the dot, whatever the zoom. */
const PORT_HIT = 12;
/** How far out from its side the middle of a dot is, in units of the canvas (see `.cv-port` in the style). */
const PORT_OUT = 12;
const OUTWARD: Record<Side, Point> = { top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
/** Shapes drawn by cutting out a polygon (the others are boxes with rounded corners). */
const POLY_SHAPES = new Set(['diamond', 'triangle', 'hexagon', 'parallelogram', 'star']);
/** The kind of data a copy of canvas cards is put on the clipboard as (with plain text beside it for other programs). */
const CLIP_TYPE = 'application/x-cave-canvas';
/** The last cards copied, for a clipboard that cannot carry our own kind of data. */
let lastCopy: { text: string; json: string } | null = null;
const MARGIN = 200; // how far outside the window nodes keep their content

export class CanvasView {
  readonly root: HTMLElement;
  private readonly world: HTMLElement;
  private readonly svg: SVGSVGElement;
  private readonly edgeLayer: SVGGElement;
  /** The ends of the selected arrow, drawn above every card so that a press on one picks up the end, not a card under it. */
  private readonly endSvg: SVGSVGElement;
  /** the arrows brought to the front: over every card */
  private readonly frontSvg: SVGSVGElement;
  /** the layer of the groups' name tabs */
  private readonly tabs: HTMLElement;
  private readonly frontLayer: SVGGElement;
  private readonly overlay: HTMLElement;
  private readonly toolbar: HTMLElement;
  private readonly rubberEl: HTMLElement;
  private canvas: Canvas;
  private vp: Viewport = { x: 0, y: 0, zoom: 1 };
  private selection = new Set<string>(); // node and edge ids
  private mode: Mode = { kind: 'idle' };
  private editing: string | null = null;
  /** The group whose name, or the arrow whose label, is being typed in place (its own label is hidden meanwhile). */
  private labeling: string | null = null;
  private readonly els = new Map<string, Rec>();
  /** snapping to the grid while moving and resizing (the dots of the background are one grid step apart) */
  private snapOn = false;
  private step = GRID;
  private fitted = false;
  /** what is true now: no changes can be made (either the app says so, or the person chose view mode) */
  private readOnly = false;
  private locked = false;
  private viewMode = false;
  private embedded = false;
  private listeners = new Set<() => void>();
  private notifyQueued = false;
  private menu: HTMLElement | null = null;
  private btnSnap: HTMLButtonElement | null = null;
  private btnMode: HTMLButtonElement | null = null;
  private destroyed = false;
  private pointers = new Map<number, Point>();
  private pinch: { dist: number; vp: Viewport; center: Point } | null = null;
  private toolbarSig = '';
  /** the text of the card being written in fitted it after the last change: then text that no longer fits makes it taller */
  private editFits = true;
  /** the card the pointer is near: its dots for drawing arrows show */
  private hoverNode: string | null = null;
  /** where every arrow runs (arrows that meet a card side by side moved apart), for the canvas it was worked out for */
  private layout: { canvas: Canvas; geo: Map<string, ReturnType<typeof edgeGeometry>> } | null = null;
  private growQueued = false;
  /** where the pointer last was over the canvas (window coordinates), for pasting there */
  private hover: Point | null = null;
  /** how many times in a row the same copy was pasted without a place, so each paste lands further along */
  private pasteRun = { json: '', n: 0 };
  private sizeObserver: ResizeObserver | null = null;

  /**
   * `zoomBar: false` leaves out the canvas's own zoom bar (zoom in and out, show everything, view mode), for an app that puts
   * those in its own controls (see `zoomBy`, `zoomTo`, `fit`, `setViewMode`).
   */
  constructor(parent: HTMLElement, private host: CanvasHost, canvas: Canvas, opts: { readOnly?: boolean; grid?: number; embedded?: boolean; zoomBar?: boolean } = {}) {
    this.canvas = canvas;
    this.locked = opts.readOnly === true;
    this.embedded = opts.embedded === true;
    this.viewMode = this.embedded || (host.pref?.get('view') ?? false);
    if ((opts.grid ?? 0) > 0) this.step = opts.grid as number;
    this.snapOn = (opts.grid ?? 0) > 0 || (host.pref?.get('snap') ?? false);
    this.readOnly = this.locked || this.viewMode;
    ensureStyle(parent.ownerDocument);
    const d = parent.ownerDocument;
    this.root = d.createElement('div');
    this.root.className = 'cv-root';
    this.root.tabIndex = 0;
    this.root.setAttribute('role', 'application');
    this.root.setAttribute('aria-label', 'Canvas');
    this.world = d.createElement('div');
    this.world.className = 'cv-world';
    this.svg = d.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('class', 'cv-edges');
    this.svg.innerHTML = '<defs><marker id="cv-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke"/></marker></defs>';
    this.edgeLayer = d.createElementNS('http://www.w3.org/2000/svg', 'g');
    this.svg.append(this.edgeLayer);
    this.frontSvg = d.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.frontSvg.setAttribute('class', 'cv-edges cv-edges-front');
    this.frontLayer = d.createElementNS('http://www.w3.org/2000/svg', 'g');
    this.frontSvg.append(this.frontLayer);
    this.endSvg = d.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.endSvg.setAttribute('class', 'cv-edges cv-edge-ends');
    this.overlay = d.createElement('div');
    this.overlay.className = 'cv-overlay';
    this.toolbar = d.createElement('div');
    this.toolbar.className = 'cv-toolbar';
    this.toolbar.hidden = true;
    this.rubberEl = d.createElement('div');
    this.rubberEl.className = 'cv-rubber';
    this.rubberEl.hidden = true;
    // the name tabs of the groups: over the arrows (that may run through them) and beneath the cards
    this.tabs = d.createElement('div');
    this.tabs.className = 'cv-group-tabs';
    this.world.append(this.svg, this.tabs, this.frontSvg, this.endSvg);
    this.root.append(this.world, this.rubberEl, this.toolbar, this.overlay, this.palette());
    if (opts.zoomBar !== false) this.root.append(this.zoomControls());
    parent.append(this.root);
    this.bind();
    this.render();
    const r = this.size();
    if (r.width > 0) this.fit();
    // a canvas made while its window has no size yet (a page opening) shows everything as soon as it has one
    if (typeof ResizeObserver !== 'undefined') {
      this.sizeObserver = new ResizeObserver(() => {
        if (!this.fitted && this.size().width > 0) this.fit();
        else this.render();
      });
      this.sizeObserver.observe(this.root);
    }
  }

  // ---------------------------------------------------------------- the outside

  get current(): Canvas {
    return this.canvas;
  }
  get viewport(): Viewport {
    return { ...this.vp };
  }
  get selected(): string[] {
    return [...this.selection];
  }

  /** The text editor changed the file (undo, a sync): show the new canvas, keeping the view and what is still there selected. */
  setCanvas(canvas: Canvas): void {
    if (canvas === this.canvas) return;
    this.canvas = canvas;
    const ids = new Set([...canvas.nodes.map((n) => n.id), ...canvas.edges.map((e) => e.id)]);
    for (const id of [...this.selection]) if (!ids.has(id)) this.selection.delete(id);
    if (this.editing && !ids.has(this.editing)) this.editing = null;
    this.render();
  }

  /** The app forbids changes (a read-only page): the person cannot switch to editing. */
  setReadOnly(on: boolean): void {
    this.locked = on;
    this.readOnly = this.locked || this.viewMode;
    this.render();
  }

  get isViewMode(): boolean {
    return this.readOnly;
  }
  get isLocked(): boolean {
    return this.locked;
  }
  get snapping(): boolean {
    return this.snapOn;
  }
  /** The grid step while moving or resizing: nothing when snapping is off. */
  /** What a drag or a resize snaps to: the grid points and the points halfway between them. */
  private get dragGrid(): number {
    return this.snapOn ? this.step / 2 : 0;
  }
  private get grid(): number {
    return this.snapOn ? this.step : 0;
  }

  /** View mode: nothing can be changed, and a click on a card goes straight to what it shows. */
  setViewMode(on: boolean): void {
    if (this.locked && !on) return;
    this.viewMode = on;
    this.readOnly = this.locked || on;
    if (this.readOnly) {
      this.closeMenu();
      this.stopEdit();
      this.mode = { kind: 'idle' };
    }
    this.host.pref?.set('view', on);
    this.render();
  }

  setSnap(on: boolean): void {
    this.snapOn = on;
    this.host.pref?.set('snap', on);
    this.render();
  }

  /** Be told when what the canvas shows changes (the canvas, the selection, view mode): for panes beside it. */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  private notify(): void {
    if (this.notifyQueued || this.listeners.size === 0) return;
    this.notifyQueued = true;
    queueMicrotask(() => {
      this.notifyQueued = false;
      if (!this.destroyed) for (const f of [...this.listeners]) f();
    });
  }

  /** The box that holds every node: for sizing a canvas shown small. */
  get contentBounds(): Rect | null {
    return boundsOf(this.canvas.nodes);
  }

  /** Scroll the view just enough to bring a node (or the middle of an arrow) into sight. */
  reveal(id: string): void {
    const n = nodeById(this.canvas, id);
    const e = n ? null : this.canvas.edges.find((x) => x.id === id);
    const ends = e ? this.edgeEnds(e) : null;
    const r: Rect | null = n ?? (ends ? { x: ends.geo.mid.x - 1, y: ends.geo.mid.y - 1, width: 2, height: 2 } : null);
    if (!r) return;
    const s = this.size();
    const pad = 40;
    const x0 = r.x * this.vp.zoom + this.vp.x, y0 = r.y * this.vp.zoom + this.vp.y;
    const x1 = x0 + r.width * this.vp.zoom, y1 = y0 + r.height * this.vp.zoom;
    let { x, y } = this.vp;
    if (x0 < pad) x += pad - x0; else if (x1 > s.width - pad) x -= Math.min(x1 - (s.width - pad), x0 - pad);
    if (y0 < pad) y += pad - y0; else if (y1 > s.height - pad) y -= Math.min(y1 - (s.height - pad), y0 - pad);
    if (x !== this.vp.x || y !== this.vp.y) {
      this.vp = { ...this.vp, x, y };
      this.fitted = true;
      this.render();
    }
  }

  // ---- what the properties pane does to the selection

  /** Set the text of a note card (from the sidebar): the card shows it at once, also while it is being written in. */
  setText(id: string, text: string): void {
    const n = nodeById(this.canvas, id);
    if (this.readOnly || !n || n.type !== 'text' || n.text === text) return;
    this.commit(updateNode(this.canvas, id, { text }));
  }

  /** Change fields of the selected nodes (colour, shape, border, a group's label ...). A field set to `undefined` is taken out. */
  patchSelectedNodes(patch: Record<string, unknown>): void {
    if (this.readOnly) return;
    let next = this.canvas;
    for (const n of this.canvas.nodes) if (this.selection.has(n.id)) next = updateNode(next, n.id, patch);
    this.commit(next);
  }

  patchSelectedEdges(patch: Record<string, unknown>): void {
    if (this.readOnly) return;
    let next = this.canvas;
    for (const e of this.canvas.edges) if (this.selection.has(e.id)) next = updateEdge(next, e.id, patch);
    this.commit(next);
  }

  /** The style the selected arrows' lines share (solid, dashed or dotted), or null when they differ or none is selected. */
  get selectedLineStyle(): LineStyle | null {
    const styles = new Set(this.canvas.edges.filter((e) => this.selection.has(e.id)).map((e) => lineStyleOf(e)));
    return styles.size === 1 ? [...styles][0]! : null;
  }

  /** The border style the selected cards share ('solid' for the usual one), or null when they differ or none is selected. */
  get selectedBorderStyle(): BorderStyle | null {
    const styles = new Set(this.canvas.nodes.filter((n) => this.selection.has(n.id)).map((n) => borderStyleOf(n) ?? 'solid'));
    return styles.size === 1 ? [...styles][0]! : null;
  }

  /** Draw the selected arrows solid, dashed or dotted. */
  setLineStyle(style: LineStyle): void {
    this.patchSelectedEdges({ lineStyle: style === 'solid' ? undefined : style });
  }

  /** Give the selected cards a solid, dashed, dotted or no border; selected arrows with them get that line (all but none). */
  setBorderStyle(style: BorderStyle): void {
    this.patchSelected({ borderStyle: style === 'solid' ? undefined : style }, style === 'none' ? null : { lineStyle: style === 'solid' ? undefined : style });
  }

  /**
   * Change fields of everything selected: `nodes` on the cards and groups, `edges` on the arrows (null: the arrows are left
   * alone). One change. The border colour of cards and the colour of arrows are the same field (`color`).
   */
  patchSelected(nodes: Record<string, unknown>, edges: Record<string, unknown> | null = nodes): void {
    if (this.readOnly) return;
    let next = this.canvas;
    for (const n of this.canvas.nodes) if (this.selection.has(n.id)) next = updateNode(next, n.id, nodes);
    if (edges) for (const e of this.canvas.edges) if (this.selection.has(e.id)) next = updateEdge(next, e.id, edges);
    this.commit(next);
  }

  /** The next style along, for the button of the toolbar: solid, dashed, dotted (and for borders, none), then solid again. */
  private cycleStyle(): void {
    const edgesOnly = !this.canvas.nodes.some((n) => this.selection.has(n.id));
    if (edgesOnly) {
      const at = LINE_STYLES.indexOf(this.selectedLineStyle ?? 'dotted');
      this.setLineStyle(LINE_STYLES[(at + 1) % LINE_STYLES.length]!);
    } else {
      const at = BORDER_STYLES.indexOf(this.selectedBorderStyle ?? 'none');
      this.setBorderStyle(BORDER_STYLES[(at + 1) % BORDER_STYLES.length]!);
    }
  }

  /** Put the selected node at a place and size (a group takes what is inside it along when it moves). */
  setBox(id: string, box: Partial<Rect>): void {
    const n = nodeById(this.canvas, id);
    if (this.readOnly || !n) return;
    let next = this.canvas;
    const x = box.x ?? n.x, y = box.y ?? n.y;
    if (x !== n.x || y !== n.y) next = moveNodes(next, [id], x - n.x, y - n.y);
    const cur = nodeById(next, id) as CanvasNode;
    if (box.width !== undefined || box.height !== undefined) next = resizeNode(next, id, { x: cur.x, y: cur.y, width: box.width ?? cur.width, height: box.height ?? cur.height });
    this.commit(next);
  }

  /** Put a picture of the workspace behind the selected cards (null takes it away). `how`: cover (fills the card), ratio (all of it shows), repeat (tiled). */
  setBackgroundImage(path: string | null, how?: 'cover' | 'ratio' | 'repeat'): void {
    this.patchSelectedNodes({ background: path ?? undefined, backgroundStyle: path === null || how === undefined || how === 'cover' ? undefined : how });
  }

  /** Ask for a picture, and make sure it can be shown. */
  private async pickImage(): Promise<string | null> {
    const raw = await (this.host.chooseImage ?? this.host.chooseFile)();
    if (!raw) return null;
    const path = raw.replace(/^\/+/, '');
    if (!IMAGE_FILE.test(path)) return null;
    return path;
  }

  /** Ask for a picture and put it behind the selected cards. */
  async chooseBackgroundImage(): Promise<void> {
    if (this.readOnly) return;
    const path = await this.pickImage();
    if (path !== null) this.setBackgroundImage(path, this.selectedStyle());
  }

  private selectedStyle(): 'cover' | 'ratio' | 'repeat' | undefined {
    const n = this.canvas.nodes.find((x) => this.selection.has(x.id));
    return n?.backgroundStyle === 'ratio' || n?.backgroundStyle === 'repeat' ? n.backgroundStyle : undefined;
  }

  /** Ask for a picture and write it into a note card, at the end of its text, as a picture in the page's own way. */
  async insertImage(id: string): Promise<void> {
    const n = nodeById(this.canvas, id);
    if (this.readOnly || !n || n.type !== 'text') return;
    const path = await this.pickImage();
    if (path === null) return;
    const name = (path.split('/').pop() ?? path).replace(/\.[^.]+$/, '');
    const dest = /[\s()]/.test(path) ? `</${path}>` : `/${path}`;
    const cur = nodeById(this.canvas, id);
    if (!cur || cur.type !== 'text') return;
    const text = cur.text === '' ? '' : cur.text.endsWith('\n\n') ? cur.text : `${cur.text}${cur.text.endsWith('\n') ? '\n' : '\n\n'}`;
    this.stopEdit();
    this.commit(updateNode(this.canvas, id, { text: `${text}![${name}](${dest})` }));
  }

  cycleArrowheads(): void {
    if (this.readOnly) return;
    this.commit(cycleArrows(this.canvas, [...this.selection]));
  }

  align(how: 'left' | 'right' | 'top' | 'bottom' | 'hcenter' | 'vcenter'): void {
    if (this.readOnly) return;
    this.commit(alignNodes(this.canvas, [...this.selection].filter((id) => nodeById(this.canvas, id)), how));
  }

  distribute(axis: 'horizontal' | 'vertical'): void {
    if (this.readOnly) return;
    this.commit(distributeNodes(this.canvas, [...this.selection].filter((id) => nodeById(this.canvas, id)), axis));
  }

  /** Show everything. */
  fit(): void {
    const s = this.size();
    this.vp = fitViewport(boundsOf(this.canvas.nodes), s.width > 0 ? s : { width: 800, height: 600 });
    this.fitted = true;
    this.render();
  }

  setViewport(v: Viewport): void {
    this.vp = { ...v };
    this.fitted = true;
    this.render();
  }

  select(ids: readonly string[]): void {
    this.selection = new Set(ids);
    this.render();
  }

  destroy(): void {
    this.destroyed = true;
    this.sizeObserver?.disconnect();
    this.closeMenu();
    this.listeners.clear();
    for (const e of this.els.values()) e.mounted?.destroy();
    this.els.clear();
    this.root.remove();
  }

  private size(): { width: number; height: number } {
    const r = this.root.getBoundingClientRect();
    return { width: r.width || this.root.clientWidth, height: r.height || this.root.clientHeight };
  }

  private commit(next: Canvas): void {
    if (next === this.canvas) return;
    // a group moved or resized takes what it now covers; a card moved or resized is held by the group it now lies in
    this.canvas = settleGroups(this.canvas, next);
    next = this.canvas;
    this.render();
    this.host.onChange(next);
  }

  // ---------------------------------------------------------------- drawing

  private nodeSig(n: CanvasNode): string {
    return JSON.stringify([n.type, n.type === 'text' ? '' : n.type === 'file' ? [n.file, n.subpath] : n.type === 'link' ? n.url : [n.label, n.background, n.backgroundStyle]]);
  }

  private visible(n: Rect): boolean {
    const s = this.size();
    if (s.width === 0) return true;
    const a = { x: (-this.vp.x - MARGIN) / this.vp.zoom, y: (-this.vp.y - MARGIN) / this.vp.zoom, width: (s.width + 2 * MARGIN) / this.vp.zoom, height: (s.height + 2 * MARGIN) / this.vp.zoom };
    return intersects(a, n);
  }

  /** Bring the screen up to date with the canvas, the selection and the viewport. Only what changed is touched. */
  render(): void {
    if (this.destroyed) return;
    this.world.style.transform = `translate(${this.vp.x}px, ${this.vp.y}px) scale(${this.vp.zoom})`;
    // the dots of the background move and scale with the canvas
    this.root.style.setProperty('--cv-zoom', String(this.vp.zoom));
    // a dot is drawn in the middle of its tile: shift the tiles by half a step so the dots sit on the grid points things snap to
    const half = (this.step * this.vp.zoom) / 2;
    this.root.style.setProperty('--cv-step', `${this.step}px`);
    this.root.style.setProperty('--cv-x', `${this.vp.x - half}px`);
    this.root.style.setProperty('--cv-y', `${this.vp.y - half}px`);
    this.root.classList.toggle('cv-readonly', this.readOnly);
    const seen = new Set<string>();
    // groups are drawn beneath every card (a bigger group beneath a smaller one), so what is in them can always be clicked;
    // the cards keep the order of the file
    const zOf = new Map<string, number>();
    const groups = this.canvas.nodes.filter((n) => n.type === 'group');
    [...groups].sort((a, b) => b.width * b.height - a.width * a.height).forEach((g, i) => zOf.set(g.id, i + 1));
    // the arrows lie above every group and beneath every card: an arrow inside a group (whenever either was made) can be picked
    this.svg.style.zIndex = String(groups.length + 1);
    // the groups' names lie above those arrows: an arrow sent to the back runs beneath them (one in front, over them)
    this.tabs.style.zIndex = String(groups.length + 2);
    let order = groups.length + 2;
    for (const n of this.canvas.nodes) if (n.type !== 'group') zOf.set(n.id, ++order);
    this.frontSvg.style.zIndex = String(order + 1);
    this.endSvg.style.zIndex = String(order + 2);
    for (const n of this.canvas.nodes) {
      seen.add(n.id);
      let rec = this.els.get(n.id);
      if (!rec) {
        const el = this.world.ownerDocument.createElement('div');
        el.dataset.node = n.id;
        const shape = this.world.ownerDocument.createElement('div');
        const body = this.world.ownerDocument.createElement('div');
        body.className = 'cv-body';
        el.append(shape, body);
        this.world.append(el);
        rec = { el, shape, body, sig: '', mounted: null, editing: false };
        this.els.set(n.id, rec);
      }
      const { el } = rec;
      el.className = `cv-node cv-${n.type}${this.selection.has(n.id) ? ' cv-selected' : ''}${this.editing === n.id ? ' cv-editing' : ''}${this.labeling === n.id ? ' cv-labeling' : ''}`;
      el.style.left = `${n.x}px`;
      el.style.top = `${n.y}px`;
      el.style.width = `${n.width}px`;
      el.style.height = `${n.height}px`;
      el.style.zIndex = String(zOf.get(n.id) ?? 0);
      const color = cssColor(n.color);
      if (color) el.style.setProperty('--cv-color', color);
      else el.style.removeProperty('--cv-color');
      // the fill: a preset colour tints the card, any other colour fills it (with text that can be read on it)
      const fillCss = typeof n.fill === 'string' ? cssColor(n.fill) : null;
      if (fillCss) {
        const preset = /^[1-6]$/.test(String(n.fill));
        el.style.setProperty('--cv-bg', preset ? `color-mix(in srgb, ${fillCss} 24%, var(--cv-card, var(--card-bg, var(--editor-bg, #fff))))` : fillCss);
        const ink = preset ? null : inkOn(fillCss);
        if (ink) el.style.setProperty('--cv-ink', ink);
        else el.style.removeProperty('--cv-ink');
      } else {
        el.style.removeProperty('--cv-bg');
        el.style.removeProperty('--cv-ink');
      }
      // a picture behind the card's content (`background`, and `backgroundStyle`: cover, ratio or repeat, as JSON Canvas names them)
      const bgUrl = typeof n.background === 'string' && n.background !== '' ? (this.host.imageUrl?.(n.background) ?? null) : null;
      if (bgUrl) {
        const how = n.backgroundStyle === 'ratio' ? ['contain', 'no-repeat'] : n.backgroundStyle === 'repeat' ? ['auto', 'repeat'] : ['cover', 'no-repeat'];
        el.style.setProperty('--cv-img', `url(${JSON.stringify(bgUrl)})`);
        el.style.setProperty('--cv-img-size', how[0]!);
        el.style.setProperty('--cv-img-repeat', how[1]!);
        el.dataset.image = '1';
      } else {
        el.style.removeProperty('--cv-img');
        el.style.removeProperty('--cv-img-size');
        el.style.removeProperty('--cv-img-repeat');
        delete el.dataset.image;
      }
      // the look of the card: its shape, and the style and width of its border (fields other programs leave alone)
      const shape = n.type === 'group' && !['rounded', 'rectangle'].includes(shapeOf(n)) ? 'rounded' : shapeOf(n);
      el.dataset.shape = shape;
      rec.shape.className = `cv-shape cv-shape-${shape}${POLY_SHAPES.has(shape) ? ' cv-shape-poly' : ''}`;
      const bs = borderStyleOf(n);
      if (bs) el.style.setProperty('--cv-bs', bs);
      else el.style.removeProperty('--cv-bs');
      const bw = typeof n.borderWidth === 'number' && n.borderWidth >= 0 && n.borderWidth <= 12 ? n.borderWidth : null;
      if (bw !== null) el.style.setProperty('--cv-bw', `${bw}px`);
      else el.style.removeProperty('--cv-bw');
      this.fill(n, rec);
      this.handles(n, rec.el);
      this.expander(n, rec.el);
    }
    for (const [id, rec] of [...this.els]) {
      if (seen.has(id)) continue;
      rec.mounted?.destroy();
      rec.el.remove();
      rec.tab?.remove();
      this.els.delete(id);
    }
    this.drawEdges();
    this.drawToolbar();
    this.syncButtons();
    this.notify();
  }

  private fill(n: CanvasNode, rec: Rec): void {
    const live = this.visible(n);
    const editing = this.editing === n.id && n.type === 'text';
    if (n.type === 'text') {
      if (!live && !editing) {
        if (rec.mounted) { rec.mounted.destroy(); rec.mounted = null; rec.body.replaceChildren(); }
        return;
      }
      if (rec.mounted && rec.editing === editing) {
        rec.mounted.update(n.text);
        return;
      }
      rec.mounted?.destroy();
      rec.body.replaceChildren();
      rec.editing = editing;
      rec.mounted = this.host.mountText(rec.body, n, {
        edit: editing,
        onText: (text) => this.commitText(n.id, text),
        onDone: () => this.stopEdit(),
        view: () => this.readOnly,
      });
      if (editing) rec.mounted.focus();
      return;
    }
    const sig = this.nodeSig(n) + (n.type === 'file' ? `/${isExpanded(n)}` : '');
    if (sig === rec.sig) {
      if (n.type === 'group') this.groupLabel(n, rec);
      return;
    }
    rec.sig = sig;
    rec.body.replaceChildren();
    if (n.type === 'file') this.host.fillFile(rec.body, n, isExpanded(n));
    else if (n.type === 'link') this.host.fillLink(rec.body, n);
    else this.groupLabel(n, rec);
  }

  /**
   * The name of a group, in its tab on top of the group: drawn in the layer of the tabs (over the arrows), at the group's
   * place and width, with its colour, and picked like the group itself.
   */
  private groupLabel(n: CanvasNode, rec: Rec): void {
    if (n.type !== 'group') return;
    const label = typeof n.label === 'string' ? n.label : '';
    let tab = rec.tab;
    if (!tab) {
      tab = this.world.ownerDocument.createElement('div');
      tab.dataset.tab = n.id;
      const el = this.world.ownerDocument.createElement('div');
      el.className = 'cv-group-label';
      tab.append(el);
      this.tabs.append(tab);
      rec.tab = tab;
    }
    tab.className = `cv-group-tab${this.selection.has(n.id) ? ' cv-selected' : ''}${this.labeling === n.id ? ' cv-labeling' : ''}`;
    tab.style.left = `${n.x}px`;
    tab.style.top = `${n.y}px`;
    tab.style.width = `${n.width}px`;
    const color = rec.el.style.getPropertyValue('--cv-color');
    if (color) tab.style.setProperty('--cv-color', color);
    else tab.style.removeProperty('--cv-color');
    const el = tab.querySelector<HTMLElement>('.cv-group-label')!;
    if (el.textContent !== label) el.textContent = label;
  }

  /** A page card has a button to open it out (to show the page) and to fold it up again (to show only its name). */
  private expander(n: CanvasNode, el: HTMLElement): void {
    const have = el.querySelector<HTMLElement>(':scope > .cv-expand');
    if (n.type !== 'file' || this.readOnly) {
      have?.remove();
      return;
    }
    const open = isExpanded(n);
    if (have) {
      have.textContent = open ? '▾' : '▸';
      have.title = open ? 'Fold up' : 'Show more';
      have.setAttribute('aria-label', have.title);
      have.setAttribute('aria-expanded', String(open));
      return;
    }
    const b = el.ownerDocument.createElement('button');
    b.type = 'button';
    b.className = 'cv-expand';
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    b.addEventListener('dblclick', (e) => e.stopPropagation());
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const cur = nodeById(this.canvas, n.id);
      if (!cur) return;
      const size = isExpanded(cur) ? DEFAULT_FILE_SIZE : EXPANDED_FILE_SIZE;
      this.commit(resizeNode(this.canvas, cur.id, { x: cur.x, y: cur.y, width: size.width, height: size.height }));
    });
    el.append(b);
    this.expander(n, el);
  }

  private handles(n: CanvasNode, el: HTMLElement): void {
    const wanted = this.selection.has(n.id) && this.selection.size === 1 && !this.readOnly && this.editing !== n.id;
    const have = el.querySelectorAll('[data-handle]').length > 0;
    if (wanted !== have) {
      if (!wanted) el.querySelectorAll('[data-handle]').forEach((x) => x.remove());
      else {
        for (const h of HANDLES) {
          const x = el.ownerDocument.createElement('div');
          x.className = `cv-handle cv-h-${h}`;
          x.dataset.handle = h;
          el.append(x);
        }
      }
    }
    this.ports(n, el);
  }

  /** The dots to draw an arrow from: on the selected card, on the card the pointer is near, and on the card an arrow is being drawn from. */
  private ports(n: CanvasNode, el: HTMLElement): void {
    const m = this.mode;
    const wanted = !this.readOnly && this.editing !== n.id && ((this.selection.has(n.id) && this.selection.size === 1) || (this.hoverNode === n.id && (m.kind === 'idle' || m.kind === 'connect')) || (m.kind === 'connect' && m.from === n.id));
    const have = el.querySelectorAll('[data-port]').length > 0;
    if (wanted === have) return;
    if (!wanted) {
      el.querySelectorAll('[data-port]').forEach((x) => x.remove());
      return;
    }
    for (const sd of SIDES) {
      const x = el.ownerDocument.createElement('div');
      x.className = `cv-port cv-p-${sd}`;
      x.dataset.port = sd;
      el.append(x);
    }
  }

  /** The pointer is near another card (or none): show its dots for arrows, and take them off the card it left. */
  private setHoverNode(id: string | null): void {
    if (id === this.hoverNode) return;
    const was = this.hoverNode;
    this.hoverNode = id;
    for (const x of [was, id]) {
      const n = x ? nodeById(this.canvas, x) : undefined;
      const rec = x ? this.els.get(x) : undefined;
      if (n && rec) this.ports(n, rec.el);
    }
  }

  private edgeEnds(e: CanvasEdge): { geo: ReturnType<typeof edgeGeometry> } | null {
    if (this.layout?.canvas !== this.canvas) this.layout = { canvas: this.canvas, geo: layoutEdges(this.canvas) };
    const geo = this.layout.geo.get(e.id) ?? edgeGeometryOf(this.canvas, e);
    return geo ? { geo } : null;
  }

  /** Set the selected arrows to meet their cards at points of their own (side by side), or at the points they share with other arrows. */
  setSeparateEnds(on: boolean): void {
    this.patchSelectedEdges({ separateEnds: on ? true : undefined });
  }

  /** The node under a point (a little beyond its edge counts, so the dots on its sides can be hit) and its side nearest the point. */
  /**
   * Where an arrow drawn from a dot of `from` would join, the pointer being at `p`: one of the dots of the card there (when the
   * pointer is on or near it: that side's middle), or else the card itself, where the arrow runs straightest.
   */
  private connectTarget(p: Point, from: string, side: Side): Target | null {
    const a = nodeById(this.canvas, from);
    const t = this.targetAt(p, [from]);
    // nothing there: a card that a level or upright line from the dot, out its way, reaches (with the pointer on that line)
    if (!t) return a ? this.rayTarget([{ point: anchor(a, side), side, pos: null }], p, [from], side) : null;
    const b = nodeById(this.canvas, t.id);
    if (!a || !b) return t;
    const dot = this.dotNear(b, p);
    if (dot) return { id: b.id, side: dot };
    const land = straightLanding(a, side, b);
    return { id: b.id, side: land.toSide, fromPos: land.fromPos, toPos: land.toPos, straight: land.straight };
  }

  /**
   * Where the end of an arrow being moved would join. The other end stays where it is (its card, side and place). On a card the
   * end takes whichever is nearest the pointer of the middles of the card's sides and the spot on the card nearest the end that
   * stays (straight across from it, when it is level with or right above or below the card). Over nothing: a card that a level
   * or upright line out from the end that stays reaches, with the pointer on that line.
   */
  private reconnectTarget(p: Point, edgeId: string, end: 'from' | 'to'): Target | null {
    const e = this.canvas.edges.find((x) => x.id === edgeId);
    if (!e) return null;
    const other = end === 'from' ? 'to' : 'from';
    const fixedNode = e[`${other}Node`] as string | undefined;
    const geo = this.edgeEnds(e)?.geo;
    const fixed = geo ? (other === 'from' ? geo.from : geo.to) : null;
    const a = fixedNode ? nodeById(this.canvas, fixedNode) : undefined;
    // an arrow saved without its sides is drawn from the side that faces the other card: the side its end is drawn on
    let fixedSide = e[`${other}Side`] as Side | undefined;
    if (!fixedSide && a && fixed) {
      const dist: Record<Side, number> = { top: Math.abs(fixed.y - a.y), bottom: Math.abs(fixed.y - a.y - a.height), left: Math.abs(fixed.x - a.x), right: Math.abs(fixed.x - a.x - a.width) };
      fixedSide = SIDES.reduce((x, y) => (dist[y] < dist[x] ? y : x));
    }
    const exclude = fixedNode ? [fixedNode] : [];
    const t = this.targetAt(p, exclude);
    if (!t) {
      if (!fixed) return null;
      return this.rayTarget([{ point: fixed, side: a ? fixedSide ?? null : null, pos: null }], p, exclude, null);
    }
    const b = nodeById(this.canvas, t.id);
    if (!b) return t;
    const choices: Target[] = SIDES.map((sd) => ({ id: b.id, side: sd }));
    const near = fixed ? this.nearestSpot(b, fixed) : null;
    if (near && near.toPos !== null) choices.push(near);
    else if (near) choices.find((c) => c.side === near.side)!.straight = near.straight;
    const at = (c: Target) => anchorAt(b, c.side, c.toPos ?? null);
    const best = choices.reduce((x, y) => (Math.hypot(at(y).x - p.x, at(y).y - p.y) < Math.hypot(at(x).x - p.x, at(x).y - p.y) ? y : x));
    return best.straight ? best : { id: best.id, side: best.side, ...(best.toPos !== undefined ? { toPos: best.toPos } : {}) };
  }

  /**
   * The spot on card `b` nearest point `q` (kept a little in from the corners), as a landing: straight when `q` is level with
   * the card or right above or below it, out past the side it lands on.
   */
  private nearestSpot(b: CanvasNode, q: Point): Target | null {
    const gx = q.x < b.x ? b.x - q.x : q.x > b.x + b.width ? q.x - b.x - b.width : 0;
    const gy = q.y < b.y ? b.y - q.y : q.y > b.y + b.height ? q.y - b.y - b.height : 0;
    if (gx === 0 && gy === 0) return null; // inside the card
    const side: Side = gx > gy ? (q.x < b.x ? 'left' : 'right') : q.y < b.y ? 'top' : 'bottom';
    const toPos = this.placeOn(b, side, q);
    const land = anchorAt(b, side, toPos);
    const straight = side === 'top' || side === 'bottom' ? Math.abs(land.x - q.x) < 1e-6 : Math.abs(land.y - q.y) < 1e-6;
    return { id: b.id, side, toPos, ...(straight ? { straight: true } : {}) };
  }

  /** The place along a side of a card nearest a point, kept a little in from the corners (null: the middle). */
  private placeOn(n: Rect, side: Side, p: Point): number | null {
    const flat = side === 'top' || side === 'bottom';
    const len = flat ? n.width : n.height;
    const inset = Math.min(12, len / 4);
    const lo = (flat ? n.x : n.y) + inset;
    const v = Math.max(lo, Math.min(lo + len - 2 * inset, flat ? p.x : p.y));
    const pos = Math.round(((v - (flat ? n.x : n.y)) / len) * 10000) / 10000;
    return Math.abs(pos - 0.5) < 1e-6 ? null : pos;
  }

  /**
   * The card that a level or upright line from one of the starts reaches, when the pointer is on that line (within a few
   * pixels), out past the start: it is joined there, straight. The card may still be ahead of the pointer (the line is aimed at
   * it), up to a little way. Of several lines the pointer is on, the nearest. A start on a side of a card goes out that side's
   * way only; `fs` is the side the end is on now (a start on another side moves the end there).
   */
  private rayTarget(starts: RayStart[], p: Point, exclude: readonly string[], fs: Side | null): Target | null {
    const tol = 10 / this.vp.zoom;
    const ahead = 160 / this.vp.zoom;
    let best: { t: Target; off: number } | null = null;
    for (const st of starts) {
      const o = st.point;
      const dirs: Array<{ dx: number; dy: number }> = st.side
        ? [{ dx: OUTWARD[st.side].x, dy: OUTWARD[st.side].y }]
        : [{ dx: Math.sign(p.x - o.x) || 1, dy: 0 }, { dx: 0, dy: Math.sign(p.y - o.y) || 1 }];
      for (const { dx, dy } of dirs) {
        const level = dy === 0;
        const off = level ? Math.abs(p.y - o.y) : Math.abs(p.x - o.x);
        const reach = level ? (p.x - o.x) * dx : (p.y - o.y) * dy; // how far along the line the pointer is
        if (off > tol || reach <= tol || (best && off >= best.off)) continue;
        let hit: { n: CanvasNode; d: number } | null = null;
        for (const n of this.canvas.nodes) {
          if (n.type === 'group' || exclude.includes(n.id)) continue;
          const span = level ? [n.y, n.height] : [n.x, n.width];
          const inset = Math.min(12, span[1]! / 4);
          const c = level ? o.y : o.x;
          if (c < span[0]! + inset || c > span[0]! + span[1]! - inset) continue; // the line misses it (or only grazes a corner)
          const near = level ? (dx > 0 ? n.x - o.x : o.x - (n.x + n.width)) : dy > 0 ? n.y - o.y : o.y - (n.y + n.height);
          if (near < 0 || near > reach + ahead) continue; // behind the start, or too far on ahead of the pointer
          if (!hit || near < hit.d) hit = { n, d: near };
        }
        if (!hit) continue;
        const n = hit.n;
        const side: Side = level ? (dx > 0 ? 'left' : 'right') : dy > 0 ? 'top' : 'bottom';
        const pos = Math.round((level ? (o.y - n.y) / n.height : (o.x - n.x) / n.width) * 10000) / 10000;
        const t: Target = { id: n.id, side, toPos: pos, straight: true };
        if (st.side && fs) {
          t.fromPos = st.pos;
          if (st.side !== fs) t.fromSide = st.side;
        }
        best = { t, off };
      }
    }
    return best?.t ?? null;
  }

  /** The side whose dot for arrows (or the middle of that side) is near the point, if any. */
  private dotNear(n: Rect, p: Point): Side | null {
    const reach = PORT_HIT / this.vp.zoom;
    let best: Side | null = null;
    let bestD = Infinity;
    for (const sd of SIDES) {
      const a = anchor(n, sd);
      const dot = { x: a.x + OUTWARD[sd].x * PORT_OUT, y: a.y + OUTWARD[sd].y * PORT_OUT };
      const d = Math.min(Math.hypot(dot.x - p.x, dot.y - p.y), Math.hypot(a.x - p.x, a.y - p.y));
      if (d <= reach && d < bestD) { bestD = d; best = sd; }
    }
    return best;
  }

  /** A press near a dot for arrows that is showing (on screen, however far out it is drawn at this zoom): its card and side. */
  private portAt(p: Point): { node: string; port: Side } | null {
    const reach = PORT_HIT / this.vp.zoom;
    let best: { node: string; port: Side } | null = null;
    let bestD = Infinity;
    for (const el of this.world.querySelectorAll<HTMLElement>('[data-port]')) {
      const id = el.closest<HTMLElement>('[data-node]')?.dataset.node;
      const n = id ? nodeById(this.canvas, id) : undefined;
      const sd = el.dataset.port as Side;
      if (!n) continue;
      // the band along the card's edge picks the card up: a press there is never taken for the dot
      const band = EDGE_OUT / this.vp.zoom;
      if (p.x >= n.x - band && p.x <= n.x + n.width + band && p.y >= n.y - band && p.y <= n.y + n.height + band) continue;
      const a = anchor(n, sd);
      const dot = { x: a.x + OUTWARD[sd].x * PORT_OUT, y: a.y + OUTWARD[sd].y * PORT_OUT };
      const d = Math.hypot(dot.x - p.x, dot.y - p.y);
      if (d <= reach && d < bestD) { bestD = d; best = { node: n.id, port: sd }; }
    }
    return best;
  }

  private targetAt(p: Point, exclude: readonly string[]): Target | null {
    const slack = 28 / this.vp.zoom;
    const hit = (n: CanvasNode): boolean => p.x >= n.x - slack && p.x <= n.x + n.width + slack && p.y >= n.y - slack && p.y <= n.y + n.height + slack;
    const nodes = this.canvas.nodes.filter((n) => !exclude.includes(n.id) && hit(n));
    const n = [...nodes].reverse().find((x) => x.type !== 'group') ?? nodes[nodes.length - 1];
    if (!n) return null;
    // the side nearest the point (the side itself, not its middle: along a wide card's bottom it stays the bottom)
    const dist: Record<Side, number> = {
      top: Math.abs(p.y - n.y),
      bottom: Math.abs(p.y - (n.y + n.height)),
      left: Math.abs(p.x - n.x),
      right: Math.abs(p.x - (n.x + n.width)),
    };
    let side: Side = 'left';
    for (const sd of SIDES) if (dist[sd] < dist[side]) side = sd;
    return { id: n.id, side };
  }

  private drawEdges(): void {
    const d = this.svg.ownerDocument;
    const ns = 'http://www.w3.org/2000/svg';
    const r = 7 / this.vp.zoom;
    const frag: SVGElement[] = [];
    const front: SVGElement[] = [];
    const top: SVGElement[] = [];
    const moving = this.mode.kind === 'reconnect' ? this.mode.edge : null;
    for (const e of this.canvas.edges) {
      const ends = this.edgeEnds(e);
      if (!ends) continue;
      const color = cssColor(e.color) ?? 'var(--cv-edge, #8a8a8a)';
      const selected = this.selection.has(e.id);
      const g = d.createElementNS(ns, 'g');
      g.setAttribute('class', `cv-edge${selected ? ' cv-selected' : ''}${moving === e.id ? ' cv-edge-moving' : ''}`);
      g.dataset.edge = e.id;
      const hit = d.createElementNS(ns, 'path');
      hit.setAttribute('d', ends.geo.d);
      hit.setAttribute('class', 'cv-edge-hit');
      const path = d.createElementNS(ns, 'path');
      path.setAttribute('d', ends.geo.d);
      path.setAttribute('class', 'cv-edge-line');
      path.setAttribute('stroke', color);
      const lw = lineWidthOf(e);
      if (lw !== DEFAULT_LINE_WIDTH) path.style.setProperty('--cv-lw', `${lw}px`);
      const line = lineStyleOf(e);
      if (line !== 'solid') {
        path.setAttribute('stroke-dasharray', line === 'dashed' ? `${4 * lw} ${3 * lw}` : `0 ${2.5 * lw}`);
        if (line === 'dotted') path.setAttribute('stroke-linecap', 'round');
      }
      const heads = arrowEnds(e);
      if (heads.to) path.setAttribute('marker-end', 'url(#cv-arrow)');
      if (heads.from) path.setAttribute('marker-start', 'url(#cv-arrow)');
      if (selected) {
        // the band behind a selected arrow: 3px wider than the line on each side, and as much around each arrowhead
        const halo = d.createElementNS(ns, 'path');
        halo.setAttribute('d', ends.geo.d);
        halo.setAttribute('class', 'cv-edge-halo');
        halo.setAttribute('stroke-width', String(lw + 6));
        if (heads.to || heads.from) {
          // an arrowhead is 8 line widths long (its marker is drawn in line widths); this one is drawn in pixels of the canvas
          // at the same size, as an outline 6px wide so 3px of it shows outside
          const mk = d.createElementNS(ns, 'marker');
          const id = `cv-halo-${e.id}`;
          mk.setAttribute('id', id);
          mk.setAttribute('viewBox', '0 0 10 10');
          mk.setAttribute('refX', '9');
          mk.setAttribute('refY', '5');
          mk.setAttribute('markerUnits', 'userSpaceOnUse');
          mk.setAttribute('markerWidth', String(8 * lw));
          mk.setAttribute('markerHeight', String(8 * lw));
          mk.setAttribute('orient', 'auto-start-reverse');
          mk.setAttribute('overflow', 'visible');
          const head = d.createElementNS(ns, 'path');
          head.setAttribute('d', 'M 0 0 L 10 5 L 0 10 z');
          head.setAttribute('class', 'cv-edge-halo-head');
          head.setAttribute('stroke-width', String(6 / (0.8 * lw)));
          mk.append(head);
          g.append(mk);
          if (heads.to) halo.setAttribute('marker-end', `url(#${id})`);
          if (heads.from) halo.setAttribute('marker-start', `url(#${id})`);
        }
        g.append(halo);
      }
      g.append(hit, path);
      if (typeof e.label === 'string' && e.label !== '' && this.labeling !== e.id) {
        const t = d.createElementNS(ns, 'text');
        t.setAttribute('class', 'cv-edge-label');
        t.setAttribute('x', String(ends.geo.mid.x));
        t.setAttribute('y', String(ends.geo.mid.y));
        t.textContent = e.label;
        g.append(t);
      }
      // the ends of a selected arrow can be picked up and put on another card or another side; they lie above the cards (in a
      // layer of their own, in a group that names the arrow), so a card or its dots beside an end never take the press
      if (selected && this.selection.size === 1 && !this.readOnly) {
        const eg = d.createElementNS(ns, 'g');
        eg.setAttribute('class', 'cv-edge-end-group');
        eg.dataset.edge = e.id;
        top.push(eg);
        for (const end of ['from', 'to'] as const) {
          const at = end === 'from' ? ends.geo.from : ends.geo.to;
          const c = d.createElementNS(ns, 'circle');
          c.setAttribute('class', 'cv-edge-end');
          c.setAttribute('cx', String(at.x));
          c.setAttribute('cy', String(at.y));
          c.setAttribute('r', String(r));
          c.dataset.end = end;
          eg.append(c);
        }
      }
      (isFront(e) ? front : frag).push(g);
    }
    // while an arrow is being drawn or moved: where it would join, and the sides to choose from
    const m = this.mode;
    if (m.kind === 'connect' || m.kind === 'reconnect') {
      let fixed: Point | null = null;
      if (m.kind === 'connect') {
        const from = nodeById(this.canvas, m.from);
        if (from) fixed = anchorAt(from, m.side, m.target?.fromPos ?? null);
      } else {
        const e = this.canvas.edges.find((x) => x.id === m.edge);
        const ends = e ? this.edgeEnds(e) : null;
        if (ends) fixed = m.end === 'from' ? ends.geo.to : ends.geo.from;
        // a straight landing may move the end that stays along its side too: draw it from there
        const other = m.end === 'from' ? 'to' : 'from';
        const fn = e ? nodeById(this.canvas, e[`${other}Node`] as string) : undefined;
        const fs = m.target?.fromSide ?? (e?.[`${other}Side`] as Side | undefined);
        if (fn && fs && (m.target?.fromPos !== undefined || m.target?.fromSide)) fixed = anchorAt(fn, fs, m.target?.fromPos ?? null);
      }
      const tgt = m.target ? nodeById(this.canvas, m.target.id) : undefined;
      if (tgt && m.target) {
        // the middles of the sides (a press there joins at the middle), and where the arrow would land if it is elsewhere
        const toPos = m.target.toPos ?? null;
        const straight = m.target.fromPos !== undefined || m.target.toPos !== undefined;
        for (const sd of SIDES) {
          const a = anchor(tgt, sd);
          const on = sd === m.target.side && (!straight || toPos === null);
          const c = d.createElementNS(ns, 'circle');
          c.setAttribute('class', `cv-hint${on ? ' cv-hint-on' : ''}`);
          c.setAttribute('cx', String(a.x));
          c.setAttribute('cy', String(a.y));
          c.setAttribute('r', String(on ? r * 1.3 : r));
          frag.push(c);
        }
        if (straight && toPos !== null) {
          const a = anchorAt(tgt, m.target.side, toPos);
          const c = d.createElementNS(ns, 'circle');
          c.setAttribute('class', 'cv-hint cv-hint-on');
          c.setAttribute('cx', String(a.x));
          c.setAttribute('cy', String(a.y));
          c.setAttribute('r', String(r * 1.1));
          frag.push(c);
        }
      }
      if (fixed) {
        // to the pointer; snapped to where it lands once that is straight, or on a dot
        const snapped = !!m.target && (m.target.straight || (m.target.toPos === undefined && m.target.fromPos === undefined));
        const end = tgt && m.target && snapped ? anchorAt(tgt, m.target.side, m.target.toPos ?? null) : m.at;
        const line = d.createElementNS(ns, 'path');
        line.setAttribute('class', 'cv-edge-line cv-edge-draft');
        line.setAttribute('d', `M ${fixed.x} ${fixed.y} L ${end.x} ${end.y}`);
        frag.push(line);
      }
    }
    this.edgeLayer.replaceChildren(...frag);
    this.frontLayer.replaceChildren(...front);
    this.endSvg.replaceChildren(...top);
  }

  private selectionRect(): Rect | null {
    const nodes = this.canvas.nodes.filter((n) => this.selection.has(n.id));
    return boundsOf(nodes);
  }

  private drawToolbar(): void {
    const tb = this.toolbar;
    const nodes = this.canvas.nodes.filter((n) => this.selection.has(n.id));
    const edges = this.canvas.edges.filter((e) => this.selection.has(e.id));
    const idle = this.mode.kind === 'idle';
    if (this.readOnly || this.editing || !idle || (nodes.length === 0 && edges.length === 0)) {
      tb.hidden = true;
      this.toolbarSig = '';
      return;
    }
    tb.hidden = false;
    // The buttons are only made again when what they offer changes. A page that rebuilds a button between the press and the
    // release of a click never receives the click.
    const heads = edges[0] ? arrowEnds(edges[0]) : null;
    const edgesOnly = edges.length > 0 && nodes.length === 0;
    const style = edgesOnly ? this.selectedLineStyle : this.selectedBorderStyle;
    const oneGroup = nodes.length === 1 && edges.length === 0 && nodes[0]!.type === 'group' ? nodes[0]! : null;
    const sig = `${nodes.length > 0}/${nodes.length > 1}/${edges.length > 0}/${edgesOnly ? edges[0]?.id : ''}/${heads ? `${heads.from}${heads.to}` : ''}/${style}/${oneGroup?.id ?? ''}`;
    if (sig === this.toolbarSig) {
      this.placeToolbar(nodes, edges);
      return;
    }
    this.toolbarSig = sig;
    tb.replaceChildren();
    const d = tb.ownerDocument;
    const btn = (label: string, title: string, run: () => void, cls = ''): HTMLButtonElement => {
      const b = d.createElement('button');
      b.type = 'button';
      b.className = `cv-btn ${cls}`.trim();
      b.title = title;
      b.setAttribute('aria-label', title);
      b.textContent = label;
      b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        run();
      });
      b.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      return b;
    };
    const setColor = (c: string | undefined): void => {
      let next = this.canvas;
      for (const n of nodes) next = updateNode(next, n.id, { color: c });
      for (const e of edges) next = updateEdge(next, e.id, { color: c });
      this.commit(next);
    };
    for (const [k, css] of Object.entries(PRESET_COLORS)) {
      const b = btn('', `${PRESET_NAMES[k]}`, () => setColor(k), 'cv-swatch');
      b.style.background = css;
      tb.append(b);
    }
    tb.append(btn('∅', 'No colour', () => setColor(undefined)));
    tb.append(btn('⧉', 'Duplicate (Ctrl+D)', () => this.duplicate()));
    if (oneGroup) tb.append(btn('Aa', 'Name the group (or double-click it)', () => this.editGroupLabel(oneGroup.id)));
    if (nodes.length > 0) tb.append(btn('▣', 'Group the selection (Ctrl+G)', () => this.groupSelection()));
    if (edges.length > 0 && nodes.length === 0) {
      tb.append(btn('Aa', 'Label', () => this.editEdgeLabel(edges[0] as CanvasEdge)));
      tb.append(btn(arrowGlyph(edges[0] as CanvasEdge), 'Arrowheads: click to change (one end, the other, both, none)', () => this.cycleArrowheads()));
    }
    // the line of the arrows, or the border of the cards: solid, dashed, dotted (borders: none too); a click goes to the next
    const glyph: Record<string, string> = { solid: '━', dashed: '╍', dotted: '┅', none: '⬚' };
    const what = edgesOnly ? 'Line' : 'Border';
    const now = style ?? 'mixed';
    tb.append(btn(style ? glyph[style]! : '≋', `${what}: ${now} (click for the next style: ${edgesOnly ? 'solid, dashed, dotted' : 'solid, dashed, dotted, none'})`, () => this.cycleStyle(), 'cv-style'));
    tb.append(btn('🗑', 'Delete', () => this.deleteSelection(), 'cv-danger'));
    this.placeToolbar(nodes, edges);
  }

  /**
   * Put the toolbar clear of what is selected, with its handles, its dots for arrows and the ends of a selected arrow: above
   * it when there is room in the window, else below it, else on the side with more room.
   */
  private placeToolbar(nodes: CanvasNode[], edges: CanvasEdge[]): void {
    const tb = this.toolbar;
    const z = this.vp.zoom;
    // the box of the selection on the screen
    const boxes: Rect[] = nodes.map((n) => ({ x: n.x * z + this.vp.x, y: n.y * z + this.vp.y, width: n.width * z, height: n.height * z }));
    for (const e of edges) {
      const ends = this.edgeEnds(e);
      if (!ends) continue;
      // a curve lies within the box of its four points (the ends and the two control points of the path)
      const nums = (ends.geo.d.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/gi) ?? []).map(Number);
      const pts: Rect[] = [];
      for (let i = 0; i + 1 < nums.length; i += 2) pts.push({ x: nums[i]! * z + this.vp.x, y: nums[i + 1]! * z + this.vp.y, width: 0, height: 0 });
      const b = boundsOf(pts);
      if (b) boxes.push(b);
    }
    const box = boundsOf(boxes) ?? { x: 0, y: 0, width: 0, height: 0 };
    // what stands out of a card (the dots for arrows, 18px out) or of an arrow (its ends): a gap that keeps them free
    const gap = nodes.length === 1 && edges.length === 0 ? 22 : 12;
    const s = this.size();
    const h = tb.offsetHeight || 38;
    const w = tb.offsetWidth || 0;
    const above = box.y - gap - h;
    const below = box.y + box.height + gap;
    let top: number;
    if (above >= 8) top = above;
    else if (below + h <= s.height - 8 || s.height === 0) top = below;
    else top = box.y > s.height - (box.y + box.height) ? Math.max(8, above) : Math.min(s.height - 8 - h, below);
    let left = box.x + box.width / 2;
    if (w > 0 && s.width > 0) left = Math.min(Math.max(left, w / 2 + 8), s.width - w / 2 - 8);
    tb.style.left = `${left}px`;
    tb.style.top = `${top}px`;
  }

  // ---------------------------------------------------------------- the pieces around the canvas

  private palette(): HTMLElement {
    const d = this.root.ownerDocument;
    const bar = d.createElement('div');
    bar.className = 'cv-palette';
    const add = (label: string, title: string, run: () => void): HTMLButtonElement => {
      const b = d.createElement('button');
      b.type = 'button';
      b.className = 'cv-btn cv-add';
      b.title = title;
      b.setAttribute('aria-label', title);
      b.textContent = label;
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      b.addEventListener('click', run);
      bar.append(b);
      return b;
    };
    add('📝', 'Add a note card', () => this.addText(this.centre()));
    add('📄', 'Add a page or file', () => void this.addFile(this.centre()));
    add('🔗', 'Add a web link', () => void this.addLink(this.centre()));
    add('↗', 'Add an arrow', () => void this.addArrow(this.centre()));
    const shapes = add('◇', 'Add a shape', () => this.shapeMenu(shapes));
    shapes.setAttribute('aria-haspopup', 'menu');
    add('▣', 'Add a group', () => this.addEmptyGroup(this.centre()));
    const snap = add('⊞', 'Snap to the grid while moving and resizing', () => this.setSnap(!this.snapOn));
    this.btnSnap = snap;
    return bar;
  }

  private zoomControls(): HTMLElement {
    const d = this.root.ownerDocument;
    const bar = d.createElement('div');
    bar.className = 'cv-zoom';
    const add = (label: string, title: string, run: () => void): void => {
      const b = d.createElement('button');
      b.type = 'button';
      b.className = 'cv-btn';
      b.title = title;
      b.setAttribute('aria-label', title);
      b.textContent = label;
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      b.addEventListener('click', run);
      bar.append(b);
    };
    add('+', 'Zoom in', () => this.zoomBy(1.25));
    add('−', 'Zoom out', () => this.zoomBy(0.8));
    add('⤢', 'Show everything', () => this.fit());
    if (!this.embedded) {
      const mode = d.createElement('button');
      mode.type = 'button';
      mode.className = 'cv-btn cv-mode';
      mode.addEventListener('pointerdown', (e) => e.stopPropagation());
      mode.addEventListener('click', () => this.setViewMode(!this.readOnly));
      bar.append(mode);
      this.btnMode = mode;
    }
    return bar;
  }

  /** The buttons that are switches show whether they are on. */
  private syncButtons(): void {
    const sn = this.btnSnap;
    if (sn) {
      sn.setAttribute('aria-pressed', String(this.snapOn));
      sn.classList.toggle('cv-on', this.snapOn);
      sn.title = this.snapOn ? 'Snapping to the grid: on (click to turn off)' : 'Snapping to the grid: off (click to turn on)';
      sn.setAttribute('aria-label', sn.title);
    }
    const m = this.btnMode;
    if (m) {
      m.textContent = this.readOnly ? '✎' : '👁';
      m.disabled = this.locked;
      m.title = this.locked ? 'This page cannot be changed' : this.readOnly ? 'View mode is on: click to edit the canvas' : 'Switch to view mode: no changes, and a click on a card goes there';
      m.setAttribute('aria-label', m.title);
    }
  }

  /** The part of the canvas in view. */
  private inView(): Rect {
    const s = this.size();
    const a = toCanvasPoint(this.vp, { x: 0, y: 0 });
    const b = toCanvasPoint(this.vp, { x: s.width || 800, y: s.height || 600 });
    return { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y };
  }

  private centre(): Point {
    const s = this.size();
    return toCanvasPoint(this.vp, { x: s.width / 2 || 400, y: s.height / 2 || 300 });
  }

  /** Zoom by a factor, about the middle of the canvas on screen. */
  zoomBy(f: number): void {
    const s = this.size();
    this.vp = zoomAt(this.vp, f, { x: s.width / 2, y: s.height / 2 });
    this.fitted = true;
    this.render();
  }

  /** Zoom to a level (1 is 100%), about the middle of the canvas on screen. */
  zoomTo(z: number): void {
    if (this.vp.zoom > 0) this.zoomBy(z / this.vp.zoom);
  }

  // ---------------------------------------------------------------- doing things

  addText(at: Point, text = ''): string | null {
    if (this.readOnly) return null;
    const r = addTextNode(this.canvas, at, text, { grid: this.grid });
    this.selection = new Set([r.id]);
    this.commit(r.canvas);
    this.startEdit(r.id);
    return r.id;
  }

  /** Put a shape on the canvas (a note card of that shape, which can hold text too) and select it. */
  addShape(at: Point, preset: (typeof SHAPE_PRESETS)[number]): string | null {
    if (this.readOnly) return null;
    const r = addShapeNode(this.canvas, at, preset.shape, preset, { grid: this.grid });
    this.selection = new Set([r.id]);
    this.commit(r.canvas);
    return r.id;
  }

  /** The menu of shapes, opened from the shape button of the palette. */
  private shapeMenu(anchorEl: HTMLElement): void {
    if (this.readOnly) return;
    const r = this.root.getBoundingClientRect();
    const b = anchorEl.getBoundingClientRect();
    const at = this.centre();
    this.openMenu(
      SHAPE_PRESETS.map((p) => ({ label: `${p.glyph}  ${p.label}`, run: () => void this.addShape(at, p) })),
      { x: b.right - r.left + 6, y: b.top - r.top },
    );
  }

  // ---- the clipboard

  /** Put the selected cards (and the arrows between them) on the clipboard. True when there was something to copy. */
  copySelection(data?: DataTransfer | null): boolean {
    const ids = [...this.selection].filter((id) => nodeById(this.canvas, id) || this.canvas.edges.some((e) => e.id === id));
    if (ids.length === 0) return false;
    const frag = copyFragment(this.canvas, ids);
    if (frag.nodes.length === 0 && frag.edges.length === 0) return false;
    const json = JSON.stringify(frag);
    const text = [
      ...frag.nodes.map((n) => (n.type === 'text' ? n.text : n.type === 'file' ? n.file : n.type === 'link' ? n.url : typeof n.label === 'string' ? n.label : '')),
      ...(frag.nodes.length === 0 ? frag.edges.map((e) => (typeof e.label === 'string' ? e.label : '')) : []),
    ].filter((t) => t !== '').join('\n\n');
    lastCopy = { text, json };
    this.pasteRun = { json: '', n: 0 };
    if (data) {
      data.setData(CLIP_TYPE, json);
      data.setData('text/plain', text);
    }
    return true;
  }

  /** Paste what a paste event carries. True when something was pasted. */
  paste(data?: DataTransfer | null): boolean {
    if (!data) return this.pasteFrom('', null);
    return this.pasteFrom(data.getData(CLIP_TYPE), data.getData('text/plain'));
  }

  /** Ctrl+V: read the clipboard (the canvas's last copy when it cannot be read) and paste. */
  private async pasteFromClipboard(): Promise<void> {
    let plain: string | null = null;
    try {
      plain = (await navigator.clipboard?.readText()) ?? null;
    } catch {
      plain = null;
    }
    if (!this.destroyed) this.pasteFrom('', plain);
  }

  /**
   * Paste cards copied from a canvas; plain text becomes a new note card. At the pointer when it is over the canvas, else a
   * step along from the originals. `plain` null: the clipboard could not be read, so the canvas's own last copy is pasted.
   */
  private pasteFrom(own: string, plain: string | null): boolean {
    if (this.readOnly) return false;
    // our own copy, or the last one made when what is on the clipboard is still its text (or the clipboard cannot be read)
    const json = own !== '' ? own : lastCopy && (plain === null || plain === lastCopy.text) ? lastCopy.json : '';
    const frag = json ? parseFragment(json) : null;
    const at = this.hover ? toCanvasPoint(this.vp, this.hover) : undefined;
    if (frag) {
      // pasting again and again without a place: each copy a step further along
      this.pasteRun = this.pasteRun.json === json ? { json, n: this.pasteRun.n + 1 } : { json, n: 1 };
      const step = this.grid > 0 ? this.grid : 30;
      const r = pasteFragment(this.canvas, frag, at ? { at, grid: this.grid } : { offset: step * this.pasteRun.n, grid: this.grid, view: this.inView() });
      if (r.ids.length === 0) return false;
      this.selection = new Set(r.ids);
      this.commit(r.canvas);
      return true;
    }
    if (plain === null || plain.trim() === '') return false;
    const r = addTextNode(this.canvas, at ?? this.centre(), plain, { grid: this.grid });
    this.selection = new Set([r.id]);
    this.commit(r.canvas);
    return true;
  }

  async addFile(at: Point): Promise<void> {
    if (this.readOnly) return;
    const file = await this.host.chooseFile();
    if (!file) return;
    const r = addFileNode(this.canvas, at, file, { grid: this.grid });
    this.selection = new Set([r.id]);
    this.commit(r.canvas);
  }

  async addLink(at: Point): Promise<void> {
    if (this.readOnly) return;
    const url = await this.host.askUrl();
    if (!url) return;
    const r = addLinkNode(this.canvas, at, url, { grid: this.grid });
    this.selection = new Set([r.id]);
    this.commit(r.canvas);
  }

  /** Put page cards for several files on the canvas, side by side, starting at a point. */
  addFiles(paths: readonly string[], at: Point): void {
    if (this.readOnly || paths.length === 0) return;
    let next = this.canvas;
    const ids: string[] = [];
    paths.forEach((file, i) => {
      const r = addFileNode(next, { x: at.x + (i % 3) * (DEFAULT_FILE_SIZE.width + 20), y: at.y + Math.floor(i / 3) * (DEFAULT_FILE_SIZE.height + 20) }, file, { grid: this.grid });
      next = r.canvas;
      ids.push(r.id);
    });
    this.selection = new Set(ids);
    this.commit(next);
  }

  addEmptyGroup(at: Point): void {
    if (this.readOnly) return;
    const r = addGroup(this.canvas, at, { grid: this.grid });
    this.selection = new Set([r.id]);
    this.commit(r.canvas);
  }

  groupSelection(): void {
    const ids = this.canvas.nodes.filter((n) => this.selection.has(n.id)).map((n) => n.id);
    if (this.readOnly || ids.length === 0) return;
    const r = addGroup(this.canvas, { x: 0, y: 0 }, { around: ids });
    this.selection = new Set([r.id]);
    this.commit(r.canvas);
  }

  duplicate(): void {
    if (this.readOnly || this.selection.size === 0) return;
    const r = pasteFragment(this.canvas, copyFragment(this.canvas, [...this.selection]), { offset: 30 });
    if (r.ids.length === 0) return;
    this.selection = new Set(r.ids);
    this.commit(r.canvas);
  }

  /** Put an arrow on its own on the canvas, centred on a point, and select it. */
  addArrow(at: Point): string | null {
    if (this.readOnly) return null;
    const half = FREE_EDGE_LENGTH / 2;
    const g = this.grid;
    const sn = (v: number): number => (g > 0 ? Math.round(v / g) * g : v);
    const r = addFreeEdge(this.canvas, { x: sn(at.x - half), y: sn(at.y) }, { x: sn(at.x + half), y: sn(at.y) });
    this.selection = new Set([r.id]);
    this.commit(r.canvas);
    return r.id;
  }

  deleteSelection(): void {
    if (this.readOnly) return;
    let next = removeNodes(this.canvas, [...this.selection]);
    next = removeEdges(next, [...this.selection]);
    this.selection.clear();
    this.commit(next);
  }

  startEdit(id: string): void {
    const n = nodeById(this.canvas, id);
    if (this.readOnly || !n || n.type !== 'text') return;
    this.editing = id;
    this.render();
    // a card whose text is already too big for it stays as it is (and scrolls); one that fits grows as the text does
    this.editFits = this.overflowOf(id) <= 1;
  }

  /** How much taller the text of a card is than the room it has, in pixels of the canvas (0 or less: it fits). */
  private overflowOf(id: string): number {
    const body = this.els.get(id)?.body;
    if (!body || body.clientHeight === 0) return 0;
    return (body.scrollHeight - body.clientHeight);
  }

  /** After the text of the card being written in changed: once the browser has laid it out, make the card fit it. */
  private queueGrow(id: string): void {
    if (this.growQueued) return;
    this.growQueued = true;
    const later = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (f: () => void) => setTimeout(f, 16);
    later(() => {
      this.growQueued = false;
      this.growToFit(id);
    });
  }

  /** Make a card that is being written in taller, downward, by as much as its text no longer fits (rounded up to the grid). */
  growToFit(id: string): void {
    if (this.destroyed || this.editing !== id) return;
    const over = this.overflowOf(id);
    if (over <= 1) {
      this.editFits = true;
      return;
    }
    const n = nodeById(this.canvas, id);
    if (!this.editFits || !n || n.type !== 'text') return;
    // the body is drawn at the canvas's own size inside the zoomed world, so its pixels are canvas units
    const g = this.dragGrid;
    let height = n.height + Math.ceil(over);
    if (g > 0) height = Math.ceil((n.y + height) / g) * g - n.y;
    this.commit(updateNode(this.canvas, id, { height }));
  }

  stopEdit(): void {
    if (this.editing === null) return;
    this.editing = null;
    this.render();
    this.root.focus({ preventScroll: true });
  }

  /** Text typed into a node: kept on the canvas at once, so that an undo of the file takes it back a step at a time. */
  private commitText(id: string, text: string): void {
    const n = nodeById(this.canvas, id);
    if (!n || n.type !== 'text' || n.text === text) return;
    this.canvas = updateNode(this.canvas, id, { text });
    this.host.onChange(this.canvas);
    this.drawToolbar();
    this.queueGrow(id);
  }

  private editEdgeLabel(e: CanvasEdge): void {
    const ends = this.edgeEnds(e);
    if (!ends || this.readOnly) return;
    // typed where the label is drawn, in the same letters (inside the zoomed canvas, so at its size too)
    const input = this.labelInput('cv-edge-input', typeof e.label === 'string' ? e.label : '', 'Label of the arrow');
    input.style.left = `${ends.geo.mid.x}px`;
    input.style.top = `${ends.geo.mid.y}px`;
    this.editLabel(e.id, input, this.world, (v) => this.commit(updateEdge(this.canvas, e.id, { label: v === '' ? undefined : v })));
  }

  /** A field to type a label in, that grows with its text. */
  private labelInput(cls: string, value: string, name: string): HTMLInputElement {
    const input = this.root.ownerDocument.createElement('input');
    input.className = cls;
    input.value = value;
    input.placeholder = name.startsWith('Name') ? 'Name' : 'Label';
    input.setAttribute('aria-label', name);
    input.spellcheck = true;
    const fit = (): void => { input.size = Math.max(4, input.value.length + 1); };
    input.addEventListener('input', fit);
    fit();
    return input;
  }

  /** Type a label in place: Enter or a click elsewhere keeps it, Escape leaves it as it was. */
  private editLabel(id: string, input: HTMLInputElement, into: HTMLElement, save: (v: string) => void): void {
    this.labeling = id;
    this.render();
    let done = false;
    const finish = (keep: boolean): void => {
      if (done) return;
      done = true;
      const v = input.value.trim();
      input.remove();
      this.labeling = null;
      if (keep) save(v);
      this.render();
      this.root.focus({ preventScroll: true });
    };
    input.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') finish(true);
      else if (ev.key === 'Escape') finish(false);
    });
    input.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    input.addEventListener('blur', () => finish(true));
    into.append(input);
    input.focus();
    input.select();
  }

  // ---------------------------------------------------------------- the pointer and the keyboard

  private pointOf(ev: { clientX: number; clientY: number }): Point {
    const r = this.root.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  }

  private bind(): void {
    const r = this.root;
    r.addEventListener('pointerdown', (e) => this.down(e));
    r.addEventListener('pointermove', (e) => this.move(e));
    r.addEventListener('pointerup', (e) => this.up(e));
    r.addEventListener('pointercancel', (e) => this.up(e));
    r.addEventListener('dblclick', (e) => this.dbl(e));
    r.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    // pressing a button of the canvas must not move the focus or start a text selection
    r.addEventListener('mousedown', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('.cv-toolbar, .cv-palette, .cv-zoom, .cv-expand, .cv-menu') && !t.closest('input, textarea')) e.preventDefault();
    });
    // pages dragged from the tree (or files from the folder bar) become page cards where they are dropped
    r.addEventListener('dragover', (e) => {
      if (this.readOnly || !e.dataTransfer || !this.host.canDrop?.([...e.dataTransfer.types])) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'link';
    });
    r.addEventListener('drop', (e) => {
      if (this.readOnly || !e.dataTransfer) return;
      const paths = this.host.dropPaths?.(e.dataTransfer) ?? [];
      if (paths.length === 0) return;
      e.preventDefault();
      this.addFiles(paths, toCanvasPoint(this.vp, this.pointOf(e)));
    });
    r.addEventListener('keydown', (e) => this.key(e));
    r.addEventListener('pointermove', (e) => {
      this.hover = this.pointOf(e);
      // over the edge of a card: it can be picked up there, so the pointer says so
      let edge = false;
      if (!this.readOnly && this.mode.kind === 'idle' && !this.inControl(e.target) && !(e.target as HTMLElement).closest?.('[data-handle], [data-port], [data-end]')) {
        const cp = toCanvasPoint(this.vp, this.hover);
        const n = this.nodeAt(cp, EDGE_OUT);
        edge = !!n && this.onEdge(n, cp);
      }
      // near a dot for arrows (a press there draws one): the pointer says so
      const port = !this.readOnly && this.mode.kind === 'idle' && !this.inControl(e.target) && !(e.target as HTMLElement).closest?.('[data-handle], [data-end]') && !!this.portAt(toCanvasPoint(this.vp, this.hover));
      r.classList.toggle('cv-on-port', port && !edge);
      r.classList.toggle('cv-on-edge', edge);
      // near a card (as far out as its dots for arrows reach): show them
      if (!this.readOnly && (this.mode.kind === 'idle' || this.mode.kind === 'connect')) {
        const near = this.nodeAt(toCanvasPoint(this.vp, this.hover), PORT_REACH);
        this.setHoverNode(near && near.id !== this.editing ? near.id : null);
      }
    });
    r.addEventListener('pointerleave', () => {
      this.hover = null;
      r.classList.remove('cv-on-edge', 'cv-on-port');
      this.setHoverNode(null);
    });
    // copy, cut and paste of cards (Ctrl+C, Ctrl+X, Ctrl+V and the Edit menu): text being typed in a card is left to its editor
    r.addEventListener('copy', (e) => {
      if (this.editing || this.inField(e.target)) return;
      if (this.copySelection(e.clipboardData)) { e.preventDefault(); e.stopPropagation(); }
    });
    r.addEventListener('cut', (e) => {
      if (this.editing || this.inField(e.target) || this.readOnly) return;
      if (this.copySelection(e.clipboardData)) { e.preventDefault(); e.stopPropagation(); this.deleteSelection(); }
    });
    r.addEventListener('paste', (e) => {
      if (this.editing || this.inField(e.target)) return;
      if (this.paste(e.clipboardData)) { e.preventDefault(); e.stopPropagation(); }
    });
    r.addEventListener('contextmenu', (e) => {
      if (this.inControl(e.target)) return;
      e.preventDefault();
      this.contextMenu(e);
    });
    r.addEventListener('pointerdown', (e) => {
      if (this.menu && !(e.target as HTMLElement).closest?.('.cv-menu')) this.closeMenu();
    }, true);
  }

  /** Is the target a text field or an editor *inside* the canvas (the canvas itself may sit inside the page editor)? */
  private inField(target: EventTarget | null): boolean {
    const x = (target as HTMLElement | null)?.closest?.('input, textarea, .cm-editor');
    return !!x && x !== this.root && this.root.contains(x);
  }

  /** Is the target one of the canvas's own controls, or a field? Those handle their own events. */
  private inControl(target: EventTarget | null): boolean {
    const x = (target as HTMLElement | null)?.closest?.('.cv-toolbar, .cv-palette, .cv-zoom, .cv-menu');
    return (!!x && this.root.contains(x)) || this.inField(target);
  }

  private hit(ev: Event): { node?: string; edge?: string; handle?: string; port?: Side; end?: 'from' | 'to' } {
    return this.hitEl(ev.target as HTMLElement | null);
  }

  private hitEl(t: HTMLElement | null): { node?: string; edge?: string; handle?: string; port?: Side; end?: 'from' | 'to' } {
    if (!t || !t.closest) return {};
    const handle = t.closest<HTMLElement>('[data-handle]')?.dataset.handle;
    const port = t.closest<HTMLElement>('[data-port]')?.dataset.port as Side | undefined;
    // a group's name tab (in a layer of its own) picks up its group
    const node = t.closest<HTMLElement>('[data-node]')?.dataset.node ?? t.closest<HTMLElement>('[data-tab]')?.dataset.tab;
    const edge = t.closest<SVGElement>('[data-edge]')?.dataset.edge;
    const end = t.closest<SVGElement>('[data-end]')?.dataset.end as 'from' | 'to' | undefined;
    return { node, edge, handle, port, end };
  }

  /** A point of the canvas, on the grid (or halfway between its points) when snapping is on. */
  private snapPoint(p: Point): Point {
    const g = this.dragGrid;
    return g > 0 ? { x: Math.round(p.x / g) * g, y: Math.round(p.y / g) * g } : p;
  }

  /** The card at a point of the canvas (a little outside its box counts, `outPx` pixels of the screen): cards before groups, the one in front first. */
  private nodeAt(cp: Point, outPx = 0): CanvasNode | null {
    const s = outPx / this.vp.zoom;
    const inBox = (n: CanvasNode): boolean => cp.x >= n.x - s && cp.x <= n.x + n.width + s && cp.y >= n.y - s && cp.y <= n.y + n.height + s;
    const cards = this.canvas.nodes.filter((n) => n.type !== 'group');
    for (let i = cards.length - 1; i >= 0; i--) if (inBox(cards[i]!)) return cards[i]!;
    const groups = this.canvas.nodes.filter((n) => n.type === 'group' && inBox(n)).sort((a, b) => a.width * a.height - b.width * b.height);
    return groups[0] ?? null;
  }

  /** Is the point on the band along the card's edge (its border, and a little either side) that picks it up? */
  private onEdge(n: CanvasNode, cp: Point): boolean {
    const z = this.vp.zoom;
    const bw = typeof n.borderWidth === 'number' && n.borderWidth >= 0 ? n.borderWidth : 2;
    const out = EDGE_OUT / z;
    // never more than a third of the card, so a small card still has a middle
    const inn = Math.min(EDGE_IN / z + bw, n.width / 3, n.height / 3);
    const outer = cp.x >= n.x - out && cp.x <= n.x + n.width + out && cp.y >= n.y - out && cp.y <= n.y + n.height + out;
    const inner = cp.x > n.x + inn && cp.x < n.x + n.width - inn && cp.y > n.y + inn && cp.y < n.y + n.height - inn;
    return outer && !inner;
  }

  /** Is the pointer on the edge of the card being written in (which picks it up, even over its editor)? */
  private onEditingEdge(ev: PointerEvent): boolean {
    const n = this.editing ? nodeById(this.canvas, this.editing) : undefined;
    return !!n && ev.button === 0 && this.hit(ev).node === n.id && this.onEdge(n, toCanvasPoint(this.vp, this.pointOf(ev)));
  }

  private down(ev: PointerEvent): void {
    if (this.inControl(ev.target) && !this.onEditingEdge(ev)) return;
    this.pointers.set(ev.pointerId, this.pointOf(ev));
    if (this.pointers.size === 2) {
      // two fingers: pinch to zoom, drag to pan
      const [a, b] = [...this.pointers.values()] as [Point, Point];
      this.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), vp: { ...this.vp }, center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
      this.mode = { kind: 'idle' };
      return;
    }
    if (this.editing) {
      const h = this.hit(ev);
      const n = nodeById(this.canvas, this.editing);
      // a card being written in can still be picked up by its edge; anywhere else in it the pointer is the editor's
      if (h.node !== this.editing || (n && this.onEdge(n, toCanvasPoint(this.vp, this.pointOf(ev))))) this.stopEdit();
      else return;
    }
    this.root.focus({ preventScroll: true });
    // (only the buttons that drag: holding the pointer on a right-click would aim its menu at the canvas)
    if (ev.button === 0 || ev.button === 1) this.root.setPointerCapture?.(ev.pointerId);
    const p = this.pointOf(ev);
    const cp = toCanvasPoint(this.vp, p);
    const h = this.hit(ev);
    const additive = ev.shiftKey || ev.ctrlKey || ev.metaKey;
    if (ev.button === 1 || (ev.button === 0 && ev.altKey && !h.node)) {
      this.mode = { kind: 'pan', from: p, vp: { ...this.vp } };
      return;
    }
    if (ev.button !== 0) return;
    if (this.readOnly) {
      // a click on a card goes there; dragging, even from a card, moves the view
      if (!h.node && this.selection.size > 0) this.selection.clear();
      this.mode = { kind: 'pan', from: p, vp: { ...this.vp }, ...(h.node ? { click: h.node } : {}) };
      this.render();
      return;
    }
    // a dot for arrows is small (and smaller still zoomed out): a press near one takes it, unless it is on something of its own
    if (!h.port && !h.handle && !h.end) {
      const near = this.portAt(cp);
      if (near) { h.node = near.node; h.port = near.port; }
    }
    if (h.port && h.node) {
      this.mode = { kind: 'connect', from: h.node, side: h.port, at: cp, target: null };
      return;
    }
    if (h.end && h.edge) {
      this.selection = new Set([h.edge]);
      this.mode = { kind: 'reconnect', edge: h.edge, end: h.end, at: cp, target: null };
      this.render();
      return;
    }
    if (h.handle && h.node) {
      const n = nodeById(this.canvas, h.node) as CanvasNode;
      this.mode = { kind: 'resize', id: n.id, handle: h.handle, start: cp, rect: { x: n.x, y: n.y, width: n.width, height: n.height }, base: this.canvas };
      return;
    }
    // just outside a card's edge still picks it up
    if (!h.node && !h.edge) {
      const near = this.nodeAt(cp, EDGE_OUT);
      if (near && this.onEdge(near, cp)) h.node = near.id;
    }
    if (h.node) {
      const n = nodeById(this.canvas, h.node);
      if (additive) {
        if (this.selection.has(h.node)) this.selection.delete(h.node);
        else this.selection.add(h.node);
      } else if (!this.selection.has(h.node)) this.selection = new Set([h.node]);
      // a group can only be picked up by its label strip, so what is inside it can still be clicked
      if (n && n.type === 'group' && !(ev.target as HTMLElement).closest('.cv-group-label, .cv-selected') && !additive) {
        const inside = this.canvas.nodes.some((m) => m.id !== n.id && m.x < cp.x && cp.x < m.x + m.width && m.y < cp.y && cp.y < m.y + m.height);
        if (inside) { this.mode = { kind: 'pan', from: p, vp: { ...this.vp } }; this.selection.clear(); this.render(); return; }
      }
      this.mode = { kind: 'move', ids: [...this.selection], start: cp, base: this.canvas, moved: false };
      this.render();
      return;
    }
    if (h.edge) {
      if (additive) {
        if (this.selection.has(h.edge)) this.selection.delete(h.edge);
        else this.selection.add(h.edge);
      } else if (!this.selection.has(h.edge)) this.selection = new Set([h.edge]);
      // an arrow can be dragged: its free ends move (an end on a card stays on it)
      this.mode = { kind: 'move', ids: [...this.selection], start: cp, base: this.canvas, moved: false };
      this.render();
      return;
    }
    // empty canvas
    if (ev.shiftKey) {
      this.mode = { kind: 'rubber', from: p, to: p, add: ev.ctrlKey || ev.metaKey, base: new Set(this.selection) };
      return;
    }
    if (this.selection.size > 0) {
      this.selection.clear();
      this.render();
    }
    this.mode = { kind: 'pan', from: p, vp: { ...this.vp } };
  }

  private move(ev: PointerEvent): void {
    const p = this.pointOf(ev);
    if (this.pointers.has(ev.pointerId)) this.pointers.set(ev.pointerId, p);
    if (this.pinch && this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()] as [Point, Point];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      let v = zoomAt(this.pinch.vp, dist / Math.max(1, this.pinch.dist), this.pinch.center);
      v = { ...v, x: v.x + center.x - this.pinch.center.x, y: v.y + center.y - this.pinch.center.y };
      this.vp = v;
      this.render();
      return;
    }
    const m = this.mode;
    const cp = toCanvasPoint(this.vp, p);
    if (m.kind === 'pan') {
      this.vp = { ...m.vp, x: m.vp.x + p.x - m.from.x, y: m.vp.y + p.y - m.from.y };
      this.fitted = true;
      this.render();
    } else if (m.kind === 'move') {
      const dx = cp.x - m.start.x;
      const dy = cp.y - m.start.y;
      if (!m.moved && Math.hypot(dx, dy) * this.vp.zoom < 3) return;
      m.moved = true;
      const ids = m.ids.filter((id) => nodeById(m.base, id));
      const edgeIds = m.ids.filter((id) => m.base.edges.some((e) => e.id === id));
      let sdx = dx, sdy = dy;
      // what snaps: the first card's corner, or else the first free end of an arrow
      const first = nodeById(m.base, ids[0] ?? '');
      const e0 = first ? undefined : m.base.edges.find((e) => edgeIds.includes(e.id) && (typeof e.fromX === 'number' || typeof e.toX === 'number'));
      const ref = first ?? (e0 ? (typeof e0.fromX === 'number' && !e0.fromNode ? { x: e0.fromX, y: e0.fromY as number } : { x: e0.toX as number, y: e0.toY as number }) : null);
      const snapTo = this.dragGrid;
      if (snapTo > 0 && ref) {
        sdx = Math.round((ref.x + dx) / snapTo) * snapTo - ref.x;
        sdy = Math.round((ref.y + dy) / snapTo) * snapTo - ref.y;
      }
      this.canvas = moveEdges(moveNodes(m.base, ids, sdx, sdy), edgeIds, sdx, sdy);
      this.render();
    } else if (m.kind === 'resize') {
      this.canvas = resizeKeepingEnds(m.base, m.id, resized(m.rect, m.handle, cp.x - m.start.x, cp.y - m.start.y, this.dragGrid));
      this.render();
    } else if (m.kind === 'connect') {
      m.at = cp;
      m.target = this.connectTarget(cp, m.from, m.side);
      this.drawEdges();
    } else if (m.kind === 'reconnect') {
      m.at = cp;
      m.target = this.reconnectTarget(cp, m.edge, m.end);
      this.drawEdges();
    } else if (m.kind === 'rubber') {
      m.to = p;
      const box = { x: Math.min(m.from.x, p.x), y: Math.min(m.from.y, p.y), width: Math.abs(p.x - m.from.x), height: Math.abs(p.y - m.from.y) };
      this.rubberEl.hidden = false;
      Object.assign(this.rubberEl.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.width}px`, height: `${box.height}px` });
      const a = toCanvasPoint(this.vp, { x: box.x, y: box.y });
      const world = { x: a.x, y: a.y, width: box.width / this.vp.zoom, height: box.height / this.vp.zoom };
      const hits = this.canvas.nodes.filter((n) => intersects(world, n)).map((n) => n.id);
      // an arrow whose two ends are in the box
      const inBox = (p: Point): boolean => p.x >= world.x && p.x <= world.x + world.width && p.y >= world.y && p.y <= world.y + world.height;
      for (const e of this.canvas.edges) {
        const geo = edgeGeometryOf(this.canvas, e);
        if (geo && inBox(geo.from) && inBox(geo.to)) hits.push(e.id);
      }
      this.selection = new Set([...(m.add ? m.base : []), ...hits]);
      this.render();
    }
  }

  private up(ev: PointerEvent): void {
    this.pointers.delete(ev.pointerId);
    // letting go on a button of the canvas is the end of a click on it: nothing here may redraw the page before the click arrives
    if (this.mode.kind === 'idle' && this.inControl(ev.target)) return;
    if (this.pinch) {
      if (this.pointers.size < 2) this.pinch = null;
      return;
    }
    const m = this.mode;
    this.mode = { kind: 'idle' };
    this.rubberEl.hidden = true;
    if (m.kind === 'pan' && m.click) {
      const q = this.pointOf(ev);
      if (Math.hypot(q.x - m.from.x, q.y - m.from.y) < 4) this.activate(m.click, ev);
    } else if (m.kind === 'move' && m.moved) {
      // the drag changed the canvas as it went; now it is one change
      const done = this.canvas;
      this.canvas = m.base;
      this.commit(done);
    } else if (m.kind === 'resize') {
      const done = this.canvas;
      this.canvas = m.base;
      this.commit(done);
    } else if (m.kind === 'connect') {
      const target = m.target ?? this.connectTarget(toCanvasPoint(this.vp, this.pointOf(ev)), m.from, m.side);
      if (target) {
        const r = addEdge(this.canvas, m.from, target.id, { fromSide: m.side, toSide: target.side });
        if (r.id) {
          const placed = updateEdge(r.canvas, r.id, { fromPos: target.fromPos ?? undefined, toPos: target.toPos ?? undefined, straight: target.straight ? true : undefined });
          this.selection = new Set([r.id]);
          this.commit(placed);
          return;
        }
      } else {
        // let go on empty canvas, some way from the card: an arrow from the card to that point
        const from = nodeById(this.canvas, m.from);
        const at = this.snapPoint(toCanvasPoint(this.vp, this.pointOf(ev)));
        if (from) {
          const start = anchor(from, m.side);
          if (Math.hypot(at.x - start.x, at.y - start.y) * this.vp.zoom >= 20) {
            const made = addFreeEdge(this.canvas, start, at);
            const next = updateEdge(made.canvas, made.id, { fromNode: m.from, fromSide: m.side, fromX: undefined, fromY: undefined });
            this.selection = new Set([made.id]);
            this.commit(next);
            return;
          }
        }
      }
      this.render();
    } else if (m.kind === 'reconnect') {
      const target = m.target ?? this.reconnectTarget(toCanvasPoint(this.vp, this.pointOf(ev)), m.edge, m.end);
      if (target) {
        const e = this.canvas.edges.find((x) => x.id === m.edge);
        const same = !!e && (m.end === 'from' ? e.fromNode === target.id && e.fromSide === target.side : e.toNode === target.id && e.toSide === target.side);
        // let go on the side it is already on: it takes the place it was dropped at among the arrows there (past a neighbour)
        const at = toCanvasPoint(this.vp, this.pointOf(ev));
        // past a neighbour in the row of arrows at that side: it takes that place in the row
        const reordered = same ? reorderEnd(this.canvas, m.edge, m.end, target.side === 'top' || target.side === 'bottom' ? at.x : at.y) : this.canvas;
        let next = same ? reordered : reconnectEdge(this.canvas, m.edge, m.end, target.id, target.side);
        // otherwise it goes where it was let go (straight from the other end, which may move along or to another side for that)
        if (reordered === this.canvas) {
          const other = m.end === 'from' ? 'to' : 'from';
          const patch: Record<string, unknown> = { [`${m.end}Pos`]: target.toPos ?? undefined, straight: target.straight ? true : undefined };
          if (target.fromSide) patch[`${other}Side`] = target.fromSide;
          if (target.fromPos !== undefined) patch[`${other}Pos`] = target.fromPos ?? undefined;
          next = updateEdge(next, m.edge, patch);
        }
        if (next !== this.canvas) {
          this.commit(next);
          return;
        }
      } else {
        // let go away from every card: the end comes off and stays where it was put
        this.commit(detachEnd(this.canvas, m.edge, m.end, this.snapPoint(toCanvasPoint(this.vp, this.pointOf(ev)))));
        return;
      }
      this.render();
    } else {
      this.render();
    }
    this.root.releasePointerCapture?.(ev.pointerId);
  }

  /** View mode: a click on a card. A page opens, an address opens, a link inside the text of a card is followed. */
  private activate(id: string, ev: PointerEvent): void {
    const n = nodeById(this.canvas, id);
    if (!n) return;
    this.selection = new Set([id]);
    this.render();
    if (n.type === 'file') this.host.openFile(n);
    else if (n.type === 'link') this.host.openUrl(n.url);
    else if (n.type === 'text') {
      const under = this.root.ownerDocument.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
      if (under) this.host.followIn?.(under);
    }
  }

  private dbl(ev: MouseEvent): void {
    if (this.readOnly) return;
    if (this.inControl(ev.target)) return;
    // what is under the pointer, not the target of the event: the canvas holds on to the pointer while a button is down, so
    // a double click on a card can be aimed at the canvas itself
    const under = this.root.ownerDocument.elementFromPoint?.(ev.clientX, ev.clientY) as HTMLElement | null | undefined;
    const h = this.hitEl(under && this.root.contains(under) ? under : (ev.target as HTMLElement | null));
    if (this.inControl(under ?? null)) return;
    if (!h.node && !h.edge) h.node = this.nodeAt(toCanvasPoint(this.vp, this.pointOf(ev)), EDGE_OUT)?.id;
    if (h.node) {
      const n = nodeById(this.canvas, h.node);
      if (n?.type === 'text') this.startEdit(n.id);
      else if (n?.type === 'file') this.host.openFile(n);
      else if (n?.type === 'link') this.host.openUrl(n.url);
      else if (n?.type === 'group') this.editGroupLabel(n.id);
      return;
    }
    if (h.edge) {
      const e = this.canvas.edges.find((x) => x.id === h.edge);
      if (e) this.editEdgeLabel(e);
      return;
    }
    this.addText(toCanvasPoint(this.vp, this.pointOf(ev)));
  }

  private editGroupLabel(id: string): void {
    const n = nodeById(this.canvas, id);
    if (!n || n.type !== 'group' || this.readOnly) return;
    const rec = this.els.get(id);
    if (!rec) return;
    this.groupLabel(n, rec);
    const el = rec.tab!;
    // typed in the group's own name tab, where the name shows
    const input = this.labelInput('cv-group-label cv-group-label-input', typeof n.label === 'string' ? n.label : '', 'Name of the group');
    this.editLabel(id, input, el, (v) => this.commit(updateNode(this.canvas, id, { label: v === '' ? undefined : v })));
  }

  // ---------------------------------------------------------------- the right-click menu

  closeMenu(): void {
    this.menu?.remove();
    this.menu = null;
  }

  private contextMenu(ev: MouseEvent): void {
    this.closeMenu();
    if (this.readOnly) return;
    // what is under the pointer, not the target of the event: the canvas holds on to the pointer while a button is down, and the
    // right-click is then aimed at the canvas itself (it would always get the menu of the empty canvas)
    const under = this.root.ownerDocument.elementFromPoint?.(ev.clientX, ev.clientY) as HTMLElement | null | undefined;
    const h = this.hitEl(under && this.root.contains(under) ? under : (ev.target as HTMLElement | null));
    if (!h.node && !h.edge) h.node = this.nodeAt(toCanvasPoint(this.vp, this.pointOf(ev)), EDGE_OUT)?.id;
    const at = toCanvasPoint(this.vp, this.pointOf(ev));
    if (h.node && !this.selection.has(h.node)) this.selection = new Set([h.node]);
    else if (h.edge && !h.node && !this.selection.has(h.edge)) this.selection = new Set([h.edge]);
    else if (!h.node && !h.edge) this.selection.clear();
    this.render();
    const nodes = this.canvas.nodes.filter((n) => this.selection.has(n.id));
    const edges = this.canvas.edges.filter((e) => this.selection.has(e.id));
    type Item = { label: string; run?: () => void; danger?: boolean; head?: boolean; sep?: boolean };
    const items: Item[] = [];
    const sep = (): void => void (items.length > 0 && !items[items.length - 1]?.sep && items.push({ label: '', sep: true }));
    if (nodes.length === 1) {
      const n = nodes[0] as CanvasNode;
      if (n.type === 'text') items.push({ label: 'Edit', run: () => this.startEdit(n.id) });
      else if (n.type === 'file') items.push({ label: 'Open Page', run: () => this.host.openFile(n) });
      else if (n.type === 'link') items.push({ label: 'Open Link', run: () => this.host.openUrl(n.url) });
      else if (n.type === 'group') items.push({ label: 'Rename Group', run: () => this.editGroupLabel(n.id) });
    }
    if (nodes.length > 1) {
      items.push({ label: 'Align', head: true });
      for (const [label, how] of [['Align Left', 'left'], ['Align Horizontal Center', 'hcenter'], ['Align Right', 'right'], ['Align Top', 'top'], ['Align Vertical Center', 'vcenter'], ['Align Bottom', 'bottom']] as const) items.push({ label, run: () => this.align(how) });
      if (nodes.length > 2) {
        items.push({ label: 'Space Evenly Across', run: () => this.distribute('horizontal') });
        items.push({ label: 'Space Evenly Down', run: () => this.distribute('vertical') });
      }
    }
    if (nodes.length > 0) {
      sep();
      items.push({ label: 'Duplicate', run: () => this.duplicate() }, { label: 'Group', run: () => this.groupSelection() });
      if (nodes.length === 1 && nodes[0]!.type === 'text') items.push({ label: 'Insert Image…', run: () => void this.insertImage(nodes[0]!.id) });
      items.push({ label: 'Set Background Image…', run: () => void this.chooseBackgroundImage() });
      if (nodes.some((n) => typeof n.background === 'string' && n.background !== '')) items.push({ label: 'Remove Background Image', run: () => this.setBackgroundImage(null) });
    }
    if (nodes.length > 0 || edges.length > 0) {
      // arrows too: among the arrows, and over the cards (Bring to Front) or beneath them (Send to Back)
      sep();
      const ids = [...nodes.map((n) => n.id), ...edges.map((e) => e.id)];
      items.push(
        { label: 'Bring to Front', run: () => this.commit(bringToFront(this.canvas, ids)) },
        { label: 'Bring Forward', run: () => this.commit(stepOrder(this.canvas, ids, 1)) },
        { label: 'Send Backward', run: () => this.commit(stepOrder(this.canvas, ids, -1)) },
        { label: 'Send to Back', run: () => this.commit(sendToBack(this.canvas, ids)) },
      );
    }
    const mark = (on: boolean, label: string): string => `${on ? '✓' : '\u2003'} ${label}`;
    if (nodes.length > 0) {
      sep();
      items.push({ label: 'Border', head: true });
      const cur = this.selectedBorderStyle;
      for (const b of BORDER_STYLES) items.push({ label: mark(cur === b, b[0]!.toUpperCase() + b.slice(1)), run: () => this.setBorderStyle(b) });
    }
    if (edges.length > 0 && nodes.length === 0) {
      const e = edges[0] as CanvasEdge;
      items.push({ label: 'Edit Label', run: () => this.editEdgeLabel(e) }, { label: `Arrowheads (${arrowGlyph(e)}): Next`, run: () => this.cycleArrowheads() });
      sep();
      items.push({ label: 'Line', head: true });
      const cur = this.selectedLineStyle;
      for (const l of LINE_STYLES) items.push({ label: mark(cur === l, l[0]!.toUpperCase() + l.slice(1)), run: () => this.setLineStyle(l) });
      sep();
      const apart = edges.every((x) => separateEnds(x));
      items.push({ label: apart ? 'Ends: Share Points with Other Arrows' : 'Ends: Side by Side with Other Arrows', run: () => this.setSeparateEnds(!apart) });
    }
    if (nodes.length > 0 || edges.length > 0) {
      sep();
      const copy = (cut: boolean): void => {
        if (!this.copySelection(null)) return;
        void navigator.clipboard?.writeText(lastCopy?.text ?? '').catch(() => {});
        if (cut) this.deleteSelection();
      };
      items.push({ label: 'Cut', run: () => copy(true) }, { label: 'Copy', run: () => copy(false) });
      items.push({ label: 'Delete', danger: true, run: () => this.deleteSelection() });
    }
    if (!h.node && !h.edge) {
      items.push({ label: 'Add Note Card Here', run: () => this.addText(at) }, { label: 'Add Page…', run: () => void this.addFile(at) }, { label: 'Add Web Link…', run: () => void this.addLink(at) }, { label: 'Add Group Here', run: () => this.addEmptyGroup(at) });
      sep();
      items.push({ label: 'Select All', run: () => this.select(this.canvas.nodes.map((n) => n.id)) }, { label: 'Show Everything', run: () => this.fit() });
    }
    if (!h.node && !h.edge) {
      sep();
      items.push({ label: '↗  Add Arrow Here', run: () => void this.addArrow(at) });
      items.push({ label: 'Add Shape', head: true });
      for (const p of SHAPE_PRESETS) items.push({ label: `${p.glyph}  ${p.label}`, run: () => void this.addShape(at, p) });
    }
    if (!h.node && !h.edge && lastCopy) {
      sep();
      items.push({ label: 'Paste Here', run: () => { this.hover = this.pointOf(ev); this.paste(null); } });
    }
    const d = this.root.ownerDocument;
    // developer mode (the app sets data-developer-mode on <html>): a last item that opens the developer tools on what was right-clicked
    if (d.documentElement.dataset.developerMode === 'true') {
      sep();
      const where = { x: ev.clientX, y: ev.clientY };
      items.push({ label: 'Inspect', run: () => void setTimeout(() => d.dispatchEvent(new CustomEvent('cave:inspect', { detail: where })), 60) });
    }
    this.openMenu(items, this.pointOf(ev));
  }

  /** Show a menu at a point of the window. */
  private openMenu(items: Array<{ label: string; run?: () => void; danger?: boolean; head?: boolean; sep?: boolean }>, p: Point): void {
    this.closeMenu();
    const d = this.root.ownerDocument;
    const menu = d.createElement('div');
    menu.className = 'cv-menu';
    menu.setAttribute('role', 'menu');
    for (const it of items) {
      if (it.sep) {
        const l = d.createElement('div');
        l.className = 'cv-menu-sep';
        menu.append(l);
      } else if (it.head) {
        const l = d.createElement('div');
        l.className = 'cv-menu-head';
        l.textContent = it.label;
        menu.append(l);
      } else {
        const b = d.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'menuitem');
        b.className = `cv-menu-item${it.danger ? ' cv-danger' : ''}`;
        b.textContent = it.label;
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          this.closeMenu();
          it.run?.();
        });
        menu.append(b);
      }
    }
    menu.style.left = `${p.x}px`;
    menu.style.top = `${p.y}px`;
    this.root.append(menu);
    this.menu = menu;
    const box = this.root.getBoundingClientRect();
    const mb = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(p.x, box.width - mb.width - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(p.y, box.height - mb.height - 4))}px`;
    (menu.querySelector('.cv-menu-item') as HTMLElement | null)?.focus();
    menu.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        this.closeMenu();
        this.root.focus({ preventScroll: true });
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const all = [...menu.querySelectorAll<HTMLElement>('.cv-menu-item')];
        const i = all.indexOf(d.activeElement as HTMLElement);
        all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
      }
    });
  }

  private wheel(ev: WheelEvent): void {
    // a canvas inside a page lets the wheel scroll the page; Ctrl+wheel zooms it
    if (this.embedded && !(ev.ctrlKey || ev.metaKey)) return;
    ev.preventDefault();
    const p = this.pointOf(ev);
    if (ev.ctrlKey || ev.metaKey) {
      // a mouse wheel's notch (a whole line, or 100 or so pixels at once) is one step of 1.15; a pinch, which comes in small
      // amounts, zooms smoothly (each notch used to be a step of e, nearly three times)
      const dy = ev.deltaMode === 1 ? ev.deltaY * 40 : ev.deltaY;
      const notch = Math.abs(dy) >= 40 && Number.isInteger(dy);
      const f = notch ? (dy < 0 ? 1.15 : 1 / 1.15) : Math.exp(-Math.max(-40, Math.min(40, dy)) * 0.01);
      this.vp = zoomAt(this.vp, f, p);
    } else {
      this.vp = { ...this.vp, x: this.vp.x - ev.deltaX, y: this.vp.y - ev.deltaY };
    }
    this.fitted = true;
    this.render();
  }

  private key(ev: KeyboardEvent): void {
    if (this.editing || this.inField(ev.target)) return;
    const mod = ev.ctrlKey || ev.metaKey;
    const sel = this.canvas.nodes.filter((n) => this.selection.has(n.id));
    const handled = (): void => {
      ev.preventDefault();
      ev.stopPropagation();
    };
    if (mod && ev.key.toLowerCase() === 'a') {
      this.selection = new Set(this.canvas.nodes.map((n) => n.id));
      this.render();
      return handled();
    }
    if (ev.key === 'Escape') {
      if (this.selection.size > 0) { this.selection.clear(); this.render(); handled(); }
      return;
    }
    if (mod && !ev.shiftKey && !ev.altKey && (ev.key.toLowerCase() === 'c' || ev.key.toLowerCase() === 'x')) {
      const cut = ev.key.toLowerCase() === 'x';
      if (cut && this.readOnly) return;
      if (!this.copySelection(null)) return;
      void navigator.clipboard?.writeText(lastCopy?.text ?? '').catch(() => {});
      if (cut) this.deleteSelection();
      return handled();
    }
    if (mod && !ev.shiftKey && !ev.altKey && ev.key.toLowerCase() === 'v') {
      if (this.readOnly) return;
      void this.pasteFromClipboard();
      return handled();
    }
    if (ev.key === '+' || ev.key === '=') { this.zoomBy(1.25); return handled(); }
    if (ev.key === '-' || ev.key === '_') { this.zoomBy(0.8); return handled(); }
    if (ev.key === 'Home' || (ev.key === '0' && !mod)) { this.fit(); return handled(); }
    if (this.readOnly) return;
    if (ev.key === 'Delete' || ev.key === 'Backspace') {
      if (this.selection.size > 0) { this.deleteSelection(); handled(); }
      return;
    }
    if (mod && ev.key.toLowerCase() === 'd') { this.duplicate(); return handled(); }
    if (mod && ev.key.toLowerCase() === 'g') { this.groupSelection(); return handled(); }
    // Ctrl+] and Ctrl+[: to the front or back; with Shift (Ctrl+} and Ctrl+{ on most keyboards), one step
    if (mod && (ev.key === ']' || ev.key === '}') && ev.shiftKey) { this.commit(stepOrder(this.canvas, [...this.selection], 1)); return handled(); }
    if (mod && (ev.key === '[' || ev.key === '{') && ev.shiftKey) { this.commit(stepOrder(this.canvas, [...this.selection], -1)); return handled(); }
    if (mod && ev.key === ']') { this.commit(bringToFront(this.canvas, [...this.selection])); return handled(); }
    if (mod && ev.key === '[') { this.commit(sendToBack(this.canvas, [...this.selection])); return handled(); }
    if (ev.key === 'Enter' && sel.length === 1 && sel[0]?.type === 'text') { this.startEdit(sel[0].id); return handled(); }
    if (ev.key === 'Enter' && sel.length === 1 && sel[0]?.type === 'file') { this.host.openFile(sel[0]); return handled(); }
    const step = ev.shiftKey ? 50 : this.grid > 0 ? this.grid : 10;
    const dir: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const d = dir[ev.key];
    const selEdges = this.canvas.edges.filter((e) => this.selection.has(e.id)).map((e) => e.id);
    if (d && (sel.length > 0 || selEdges.length > 0)) {
      this.commit(moveEdges(moveNodes(this.canvas, sel.map((n) => n.id), d[0], d[1]), selEdges, d[0], d[1]));
      return handled();
    }
  }
}

// ---------------------------------------------------------------- helpers

function sideChoice(a: Rect, b: Rect): { from: Side; to: Side } {
  const dx = b.x + b.width / 2 - (a.x + a.width / 2);
  const dy = b.y + b.height / 2 - (a.y + a.height / 2);
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? { from: 'right', to: 'left' } : { from: 'left', to: 'right' };
  return dy >= 0 ? { from: 'bottom', to: 'top' } : { from: 'top', to: 'bottom' };
}

/** The side of a node nearest a point. */
export function nearestSide(n: Rect, p: Point): Side {
  const d: Record<Side, number> = { left: Math.abs(p.x - n.x), right: Math.abs(p.x - (n.x + n.width)), top: Math.abs(p.y - n.y), bottom: Math.abs(p.y - (n.y + n.height)) };
  return (Object.keys(d) as Side[]).reduce((best, s) => (d[s] < d[best] ? s : best), 'left' as Side);
}

/** The box a node has after one of its handles is dragged by (dx, dy). */
export function resized(r: Rect, handle: string, dx: number, dy: number, grid = 0): Rect {
  let { x, y, width, height } = r;
  if (handle.includes('e')) width += dx;
  if (handle.includes('s')) height += dy;
  if (handle.includes('w')) { x += dx; width -= dx; }
  if (handle.includes('n')) { y += dy; height -= dy; }
  if (grid > 0) {
    const sx = Math.round(x / grid) * grid, sy = Math.round(y / grid) * grid;
    width += x - sx; height += y - sy; x = sx; y = sy;
    // never less than one grid step: a box rounded down to nothing could not be picked up again
    width = Math.max(grid, Math.round(width / grid) * grid); height = Math.max(grid, Math.round(height / grid) * grid);
  }
  return { x, y, width, height };
}

/** Black or white, whichever reads better on a `#rrggbb` colour (null when it is not one). */
export function inkOn(css: string): string | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(css);
  if (!m) return null;
  const [r, g, b] = [m[1]!, m[2]!, m[3]!].map((x) => parseInt(x, 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.4 ? '#1e1e1e' : '#ffffff';
}

/** The look of an arrow's ends as a glyph: → ← ↔ or a bare line. */
export function arrowGlyph(e: CanvasEdge): string {
  const a = arrowEnds(e);
  return a.from && a.to ? '↔' : a.to ? '→' : a.from ? '←' : '—';
}

let styled = new WeakSet<Document>();
function ensureStyle(doc: Document): void {
  if (styled.has(doc)) return;
  styled.add(doc);
  const s = doc.createElement('style');
  s.dataset.canvas = '';
  s.textContent = CANVAS_CSS;
  doc.head.append(s);
}

export { MAX_ZOOM, MIN_ZOOM };
