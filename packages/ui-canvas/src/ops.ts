import { type Canvas, type CanvasEdge, type CanvasNode, type FileNode, type GroupNode, type LinkNode, type Side, type TextNode, isJoined, newId } from './model';

/**
 * Editing a canvas: every function takes a canvas and returns a new one (the old one is never changed), so the editor can
 * hand each result to the text editor as one undoable change. Nothing here knows about the screen.
 */

export interface Rect { x: number; y: number; width: number; height: number }
export interface Point { x: number; y: number }

/** The smallest box a node made from a diagram gets. */
export const MIN_WIDTH = 60;
export const MIN_HEIGHT = 40;
/** The smallest a node can be resized to, by hand or in the properties pane. */
export const MIN_SIZE = 1;
export const DEFAULT_TEXT_SIZE = { width: 250, height: 50 } as const;
/** A page card starts small: its name and where it is. Expanded it shows the page itself. */
export const DEFAULT_FILE_SIZE = { width: 260, height: 72 } as const;
export const EXPANDED_FILE_SIZE = { width: 420, height: 380 } as const;
export const IMAGE_FILE_SIZE = { width: 320, height: 220 } as const;
/** A file card at least this tall shows more than its name. */
export const EXPANDED_FROM = 140;
export const isExpanded = (n: { height: number }): boolean => n.height >= EXPANDED_FROM;
export const DEFAULT_LINK_SIZE = { width: 250, height: 100 } as const;
export const DEFAULT_GROUP_SIZE = { width: 400, height: 300 } as const;

// ---------------------------------------------------------------- looks

/** Shapes of a card (a field `shape` that other programs ignore): the default is `rounded`. */
export const SHAPES = ['rounded', 'rectangle', 'pill', 'ellipse', 'diamond', 'triangle', 'hexagon', 'parallelogram', 'star'] as const;
export type Shape = (typeof SHAPES)[number];
export const SHAPE_NAMES: Readonly<Record<Shape, string>> = { rounded: 'Rounded', rectangle: 'Square corners', pill: 'Pill', ellipse: 'Ellipse', diamond: 'Diamond', triangle: 'Triangle', hexagon: 'Hexagon', parallelogram: 'Parallelogram', star: 'Star' };

/** The shapes that can be put on the canvas from the shape menu: a note card with a `shape`, so it can hold text too. */
export const SHAPE_PRESETS: ReadonlyArray<{ label: string; glyph: string; shape: Shape; width: number; height: number }> = [
  { label: 'Rectangle', glyph: '▭', shape: 'rectangle', width: 175, height: 100 },
  { label: 'Rounded Rectangle', glyph: '▢', shape: 'rounded', width: 175, height: 100 },
  { label: 'Circle', glyph: '○', shape: 'ellipse', width: 125, height: 125 },
  { label: 'Ellipse', glyph: '⬭', shape: 'ellipse', width: 175, height: 100 },
  { label: 'Pill', glyph: '⊂⊃', shape: 'pill', width: 175, height: 75 },
  { label: 'Diamond', glyph: '◇', shape: 'diamond', width: 150, height: 150 },
  { label: 'Triangle', glyph: '△', shape: 'triangle', width: 150, height: 125 },
  { label: 'Hexagon', glyph: '⬡', shape: 'hexagon', width: 175, height: 125 },
  { label: 'Parallelogram', glyph: '▱', shape: 'parallelogram', width: 200, height: 100 },
  { label: 'Star', glyph: '☆', shape: 'star', width: 150, height: 150 },
];
export const BORDER_STYLES = ['solid', 'dashed', 'dotted', 'none'] as const;
export type BorderStyle = (typeof BORDER_STYLES)[number];

export const shapeOf = (n: Record<string, unknown>): Shape => ((SHAPES as readonly string[]).includes(n.shape as string) ? (n.shape as Shape) : 'rounded');
export const borderStyleOf = (n: Record<string, unknown>): BorderStyle | null => ((BORDER_STYLES as readonly string[]).includes(n.borderStyle as string) ? (n.borderStyle as BorderStyle) : null);

/** The line of an arrow (a field `lineStyle` that other programs ignore): the default is `solid`. */
export const LINE_STYLES = ['solid', 'dashed', 'dotted'] as const;
export type LineStyle = (typeof LINE_STYLES)[number];
export const lineStyleOf = (e: Record<string, unknown>): LineStyle => ((LINE_STYLES as readonly string[]).includes(e.lineStyle as string) ? (e.lineStyle as LineStyle) : 'solid');
/** How thick an arrow is drawn, in pixels (a field `lineWidth`): 2 unless it says, and never more than 12. */
export const DEFAULT_LINE_WIDTH = 2;
export const lineWidthOf = (e: Record<string, unknown>): number => (typeof e.lineWidth === 'number' && Number.isFinite(e.lineWidth) ? Math.max(0.5, Math.min(12, e.lineWidth)) : DEFAULT_LINE_WIDTH);

/** What an arrow shows at its two ends. A missing `toEnd` is an arrow and a missing `fromEnd` is none (JSON Canvas's defaults). */
export function arrowEnds(e: { fromEnd?: unknown; toEnd?: unknown }): { from: boolean; to: boolean } {
  return { from: e.fromEnd === 'arrow', to: (e.toEnd ?? 'arrow') === 'arrow' };
}

/** The four looks an arrow cycles through: at the far end, at the near end, at both, at neither. */
const ARROW_CYCLE: ReadonlyArray<{ from: boolean; to: boolean }> = [{ from: false, to: true }, { from: true, to: false }, { from: true, to: true }, { from: false, to: false }];

/** Give the arrows the next arrowhead choice after the one the first of them has; all end up alike. */
export function cycleArrows(canvas: Canvas, ids: readonly string[]): Canvas {
  const first = canvas.edges.find((e) => ids.includes(e.id));
  if (!first) return canvas;
  const cur = arrowEnds(first);
  const at = ARROW_CYCLE.findIndex((a) => a.from === cur.from && a.to === cur.to);
  const next = ARROW_CYCLE[(at + 1) % ARROW_CYCLE.length] as { from: boolean; to: boolean };
  let out = canvas;
  for (const e of canvas.edges) if (ids.includes(e.id)) out = updateEdge(out, e.id, { fromEnd: next.from ? 'arrow' : undefined, toEnd: next.to ? undefined : 'none' });
  return out;
}

// ---------------------------------------------------------------- colours

/** The six preset colours (`"1"` to `"6"`), the ones Obsidian uses. */
export const PRESET_COLORS: Readonly<Record<string, string>> = { '1': '#fb464c', '2': '#e9973f', '3': '#e0de71', '4': '#44cf6e', '5': '#53dfdd', '6': '#a882ff' };
export const PRESET_NAMES: Readonly<Record<string, string>> = { '1': 'Red', '2': 'Orange', '3': 'Yellow', '4': 'Green', '5': 'Cyan', '6': 'Purple' };

/** A colour value of a node or edge as CSS, or null when there is none or it is not a colour. */
export function cssColor(color: unknown): string | null {
  if (typeof color !== 'string') return null;
  if (color in PRESET_COLORS) return PRESET_COLORS[color] ?? null;
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color) ? color : null;
}

// ---------------------------------------------------------------- geometry

const rectOf = (n: Rect): Rect => ({ x: n.x, y: n.y, width: n.width, height: n.height });

/** The box that holds all of the nodes, or null when there are none. */
export function boundsOf(nodes: readonly Rect[]): Rect | null {
  if (nodes.length === 0) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of nodes) {
    x0 = Math.min(x0, n.x);
    y0 = Math.min(y0, n.y);
    x1 = Math.max(x1, n.x + n.width);
    y1 = Math.max(y1, n.y + n.height);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** The middle of one side of a node: where an edge joins it. */
export function anchor(n: Rect, side: Side): Point {
  switch (side) {
    case 'top': return { x: n.x + n.width / 2, y: n.y };
    case 'bottom': return { x: n.x + n.width / 2, y: n.y + n.height };
    case 'left': return { x: n.x, y: n.y + n.height / 2 };
    default: return { x: n.x + n.width, y: n.y + n.height / 2 };
  }
}

/**
 * Where along its side an end of an arrow meets its card (a field `fromPos` or `toPos`): 0 is the top or left end of the side,
 * 1 the bottom or right end; without it, the middle. An arrow drawn to a card (not to one of its dots) lands where it runs
 * straightest, which is seldom the middle.
 */
export const posOf = (e: Record<string, unknown>, end: 'from' | 'to'): number | null => {
  const v = e[`${end}Pos`];
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null;
};

/** A point along one side of a node, `pos` of the way from its top or left end (the middle without one). */
export function anchorAt(n: Rect, side: Side, pos: number | null): Point {
  if (pos === null) return anchor(n, side);
  if (side === 'top' || side === 'bottom') return { x: n.x + n.width * pos, y: side === 'top' ? n.y : n.y + n.height };
  return { x: side === 'left' ? n.x : n.x + n.width, y: n.y + n.height * pos };
}

const OUT: Record<Side, Point> = { top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

/** The sides two nodes are best joined at: facing each other along the longer way between their centres. */
export function sidesBetween(a: Rect, b: Rect): { from: Side; to: Side } {
  const dx = b.x + b.width / 2 - (a.x + a.width / 2);
  const dy = b.y + b.height / 2 - (a.y + a.height / 2);
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? { from: 'right', to: 'left' } : { from: 'left', to: 'right' };
  return dy >= 0 ? { from: 'bottom', to: 'top' } : { from: 'top', to: 'bottom' };
}

export interface EdgeGeometry {
  /** where each end is, and the side of its node it leaves from (null: a free end, at a point of the canvas) */
  from: Point & { side: Side | null };
  to: Point & { side: Side | null };
  /** the SVG path of the curve */
  d: string;
  /** where the label sits: the middle of the curve */
  mid: Point;
}

/** Where an edge runs: the two anchor points and a smooth curve leaving each side at right angles. */
export function edgeGeometry(a: Rect, fromSide: Side, b: Rect, toSide: Side): EdgeGeometry {
  return curveBetween({ ...anchor(a, fromSide), side: fromSide }, { ...anchor(b, toSide), side: toSide });
}

/** The curve between two ends: one joined to a side leaves it at a right angle; a free end (no side) heads straight for the other. */
export function curveBetween(p: Point & { side: Side | null }, q: Point & { side: Side | null }): EdgeGeometry {
  const dist = Math.hypot(q.x - p.x, q.y - p.y);
  const reach = Math.min(200, Math.max(40, dist / 2));
  const c1 = p.side ? { x: p.x + OUT[p.side].x * reach, y: p.y + OUT[p.side].y * reach } : { x: p.x, y: p.y };
  const c2 = q.side ? { x: q.x + OUT[q.side].x * reach, y: q.y + OUT[q.side].y * reach } : { x: q.x, y: q.y };
  const mid = { x: (p.x + 3 * c1.x + 3 * c2.x + q.x) / 8, y: (p.y + 3 * c1.y + 3 * c2.y + q.y) / 8 };
  return { from: { x: p.x, y: p.y, side: p.side }, to: { x: q.x, y: q.y, side: q.side }, d: `M ${p.x} ${p.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${q.x} ${q.y}`, mid };
}

/** Where an end of an arrow is: its node (null when the node is not there), or its point. */
function endOf(canvas: Canvas, e: CanvasEdge, end: 'from' | 'to'): { node: CanvasNode } | { at: Point } | null {
  if (isJoined(e, end)) {
    const n = nodeById(canvas, (end === 'from' ? e.fromNode : e.toNode) as string);
    return n ? { node: n } : null;
  }
  const x = end === 'from' ? e.fromX : e.toX;
  const y = end === 'from' ? e.fromY : e.toY;
  return typeof x === 'number' && typeof y === 'number' ? { at: { x, y } } : null;
}

/** Where an arrow runs on a canvas, whatever its ends are joined to; null when an end has nowhere to be. */
export function edgeGeometryOf(canvas: Canvas, e: CanvasEdge): EdgeGeometry | null {
  const a = endOf(canvas, e, 'from');
  const b = endOf(canvas, e, 'to');
  if (!a || !b) return null;
  const box = (x: { node: CanvasNode } | { at: Point }): Rect => ('node' in x ? x.node : { ...x.at, width: 0, height: 0 });
  const auto = sidesBetween(box(a), box(b));
  const side = (x: typeof a, given: Side | undefined, fallback: Side, pos: number | null): (Point & { side: Side | null }) => ('node' in x ? { ...anchorAt(x.node, given ?? fallback, given ? pos : null), side: given ?? fallback } : { ...x.at, side: null });
  return curveBetween(side(a, e.fromSide, auto.from, posOf(e, 'from')), side(b, e.toSide, auto.to, posOf(e, 'to')));
}

/** How far apart arrows that meet a card side by side are, in canvas units. */
export const EDGE_SPACING = 14;

/** Does this arrow meet its cards at a point of its own, beside the other arrows there (a field `separateEnds`)? */
export const separateEnds = (e: Record<string, unknown>): boolean => e.separateEnds === true;

type End = { node: CanvasNode | null; side: Side | null; at: Point; pos: number | null };

/** Where the two ends of an arrow are before any are moved apart: the middle of a side of a card, or a free point. */
function endsOf(canvas: Canvas, e: CanvasEdge): { from: End; to: End } | null {
  const a = endOf(canvas, e, 'from');
  const b = endOf(canvas, e, 'to');
  if (!a || !b) return null;
  const box = (x: { node: CanvasNode } | { at: Point }): Rect => ('node' in x ? x.node : { ...x.at, width: 0, height: 0 });
  const auto = sidesBetween(box(a), box(b));
  const end = (x: typeof a, given: Side | undefined, fallback: Side, pos: number | null): End => {
    if (!('node' in x)) return { node: null, side: null, at: x.at, pos: null };
    const p = given ? pos : null;
    return { node: x.node, side: given ?? fallback, at: anchorAt(x.node, given ?? fallback, p), pos: p };
  };
  return { from: end(a, e.fromSide, auto.from, posOf(e, 'from')), to: end(b, e.toSide, auto.to, posOf(e, 'to')) };
}

/**
 * Where every arrow runs, with arrows that meet a card at the same side moved apart along it where they should not overlap:
 * - arrows that follow exactly the same path (between the same sides of the same cards, either way) are always drawn side by
 *   side, so each can be seen and picked;
 * - arrows that leave or reach a side for different places share its middle, unless an arrow is set to `separateEnds`: then
 *   it meets the side at a point of its own.
 * Along a side the points are in the order of where the arrows go, so they do not cross.
 */
export function layoutEdges(canvas: Canvas): Map<string, EdgeGeometry> {
  const ends = new Map<string, { from: End; to: End }>();
  for (const e of canvas.edges) {
    const x = endsOf(canvas, e);
    if (x) ends.set(e.id, x);
  }
  // the same path, whichever way the arrow points: the nth arrow on a path that shares has the nth shared point
  const key = (x: End): string => (x.node ? `${x.node.id}:${x.side}${x.pos === null ? '' : `@${x.pos}`}` : `${Math.round(x.at.x)},${Math.round(x.at.y)}`);
  const seen = new Map<string, number>();
  const slotOf = new Map<string, string>();
  for (const e of canvas.edges) {
    const x = ends.get(e.id);
    if (!x) continue;
    if (separateEnds(e)) { slotOf.set(e.id, `own:${e.id}`); continue; }
    const path = [key(x.from), key(x.to)].sort().join('|');
    const n = seen.get(path) ?? 0;
    seen.set(path, n + 1);
    slotOf.set(e.id, `shared:${n}`);
  }
  // the ends at each side of each card, gathered into the points they share
  const at = new Map<string, Map<string, { ends: Array<{ id: string; end: 'from' | 'to' }>; toward: number[] }>>();
  for (const e of canvas.edges) {
    const x = ends.get(e.id);
    if (!x) continue;
    for (const end of ['from', 'to'] as const) {
      const here = x[end];
      const there = x[end === 'from' ? 'to' : 'from'];
      if (!here.node || !here.side) continue;
      const k = key(here);
      const slots = at.get(k) ?? new Map();
      at.set(k, slots);
      const slot = slotOf.get(e.id) as string;
      const s = slots.get(slot) ?? { ends: [], toward: [] };
      slots.set(slot, s);
      s.ends.push({ id: e.id, end });
      // in the order of where the arrows go, unless an end was put in its place by hand (`fromOrder`, `toOrder`: see `reorderEnd`)
      const flat = here.side === 'top' || here.side === 'bottom';
      const order = orderOf(e, end);
      const n = here.node;
      s.toward.push(order !== null ? (flat ? n.x + n.width * order : n.y + n.height * order) : flat ? there.at.x : there.at.y);
    }
  }
  const shift = new Map<string, number>(); // "id:end" -> how far along the side
  for (const slots of at.values()) {
    if (slots.size < 2) continue;
    const first = [...slots.values()][0]!.ends[0]!;
    const x = ends.get(first.id)![first.end];
    const n = x.node!;
    const len = x.side === 'top' || x.side === 'bottom' ? n.width : n.height;
    const gap = Math.min(EDGE_SPACING, len / (slots.size + 1));
    const avg = (v: number[]): number => v.reduce((t, y) => t + y, 0) / v.length;
    const order = [...slots.entries()].sort((p, q) => avg(p[1].toward) - avg(q[1].toward) || (p[0] < q[0] ? -1 : 1));
    order.forEach(([, s], i) => {
      const off = (i - (order.length - 1) / 2) * gap;
      for (const en of s.ends) shift.set(`${en.id}:${en.end}`, off);
    });
  }
  const out = new Map<string, EdgeGeometry>();
  for (const e of canvas.edges) {
    const x = ends.get(e.id);
    if (!x) continue;
    const place = (end: 'from' | 'to'): Point & { side: Side | null } => {
      const p = x[end];
      const off = shift.get(`${e.id}:${end}`) ?? 0;
      const along = p.side === 'top' || p.side === 'bottom' ? { x: off, y: 0 } : { x: 0, y: off };
      return { x: p.at.x + along.x, y: p.at.y + along.y, side: p.side };
    };
    let from = place('from');
    let to = place('to');
    if (isStraight(e) && x.from.node && x.to.node) {
      const lead = (shift.get(`${e.id}:to`) ?? 0) !== 0 && (shift.get(`${e.id}:from`) ?? 0) === 0 ? 'to' : 'from';
      const kept = keepStraight({ node: x.from.node, at: from }, { node: x.to.node, at: to }, lead);
      if (kept) [from, to] = kept;
    }
    out.set(e.id, curveBetween(from, to));
  }
  return out;
}

/** An arrow that was drawn straight (a field `straight`), and is kept straight while its cards and its ends move. */
export const isStraight = (e: Record<string, unknown>): boolean => e.straight === true;

/**
 * The two ends of a straight arrow, moved along their sides so that the line is level (or upright) again: the end that is not
 * `lead` follows the lead one; where it cannot reach that far, both go to the nearest place the two sides share. Null when the
 * sides do not face the same way (left or right with left or right, top or bottom with top or bottom), or do not overlap.
 */
function keepStraight(
  a: { node: Rect; at: Point & { side: Side | null } },
  b: { node: Rect; at: Point & { side: Side | null } },
  lead: 'from' | 'to',
): [Point & { side: Side | null }, Point & { side: Side | null }] | null {
  if (!a.at.side || !b.at.side) return null;
  const level = (sd: Side): boolean => sd === 'left' || sd === 'right';
  if (level(a.at.side) !== level(b.at.side)) return null;
  const axis = level(a.at.side) ? 'y' : 'x';
  const inset = (len: number): number => Math.min(12, len / 4);
  const range = (r: Rect): [number, number] => {
    const lo = axis === 'y' ? r.y : r.x;
    const len = axis === 'y' ? r.height : r.width;
    return [lo + inset(len), lo + len - inset(len)];
  };
  const ra = range(a.node);
  const rb = range(b.node);
  const lo = Math.max(ra[0], rb[0]);
  const hi = Math.min(ra[1], rb[1]);
  if (lo > hi) return null;
  const leadAt = (lead === 'from' ? a.at : b.at)[axis];
  const otherRange = lead === 'from' ? rb : ra;
  const v = leadAt >= otherRange[0] && leadAt <= otherRange[1] ? leadAt : Math.max(lo, Math.min(hi, leadAt));
  return [{ ...a.at, [axis]: v }, { ...b.at, [axis]: v }];
}

/**
 * Where an end was put by hand among the other arrows at its side of the card (a field `fromOrder` or `toOrder`): a fraction
 * of the side, used only to put the arrows there in order (they are still spaced evenly about the middle).
 */
export const orderOf = (e: Record<string, unknown>, end: 'from' | 'to'): number | null => {
  const v = e[`${end}Order`];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
};

/**
 * An end of an arrow that meets its side of a card at a point of its own, beside other arrows, dragged along that side and let
 * go at `along` (a coordinate along the side: x for the top or bottom, y for the left or right): it goes to that place in the
 * row, which can be the other side of an arrow beside it. Every end in the row is given its place (`fromOrder`, `toOrder`), so
 * the order holds. Unchanged when the end shares its point with other arrows, or is the only one there.
 */
export function reorderEnd(canvas: Canvas, id: string, end: 'from' | 'to', along: number): Canvas {
  const e = canvas.edges.find((x) => x.id === id);
  if (!e || !isJoined(e, end)) return canvas;
  const geo = layoutEdges(canvas);
  const mine = endsOf(canvas, e)?.[end];
  if (!mine?.node || !mine.side || mine.pos !== null) return canvas;
  const node = mine.node;
  const side = mine.side;
  const flat = side === 'top' || side === 'bottom';
  // every end at this side (not one put at a place of its own), with where it is drawn along the side
  const row: Array<{ id: string; end: 'from' | 'to'; at: number }> = [];
  for (const x of canvas.edges) {
    const xe = endsOf(canvas, x);
    const g = geo.get(x.id);
    if (!xe || !g) continue;
    for (const k of ['from', 'to'] as const) {
      const p = xe[k];
      if (p.node?.id !== node.id || p.side !== side || p.pos !== null) continue;
      row.push({ id: x.id, end: k, at: flat ? g[k].x : g[k].y });
    }
  }
  const me = row.find((r) => r.id === id && r.end === end);
  if (!me) return canvas;
  // an end that shares its point with others moves with them: it is not taken out of the row alone
  if (row.some((r) => r !== me && Math.abs(r.at - me.at) < 0.5)) return canvas;
  const places = [...new Set(row.filter((r) => r !== me).map((r) => Math.round(r.at * 100) / 100))].sort((a, b) => a - b);
  if (places.length === 0) return canvas;
  const before = places.filter((p) => p < me.at).length;
  const index = places.filter((p) => p < along).length;
  if (index === before) return canvas; // let go where it already was in the row
  const order = [...places];
  order.splice(index, 0, Number.NaN); // the moved end's place
  const fracOf = (i: number): number => Math.round(((i + 1) / (order.length + 1)) * 10000) / 10000;
  let next = canvas;
  for (const r of row) {
    const i = r === me ? order.findIndex((p) => Number.isNaN(p)) : order.indexOf(Math.round(r.at * 100) / 100);
    if (i < 0) continue;
    next = updateEdge(next, r.id, { [`${r.end}Order`]: fracOf(i) });
  }
  return next;
}

/** The default length of an arrow drawn on its own. */
export const FREE_EDGE_LENGTH = 150;

/** Add an arrow on its own, from one point to another, with its head at the second. */
export function addFreeEdge(canvas: Canvas, from: Point, to: Point, opts: { random?: () => number } = {}): { canvas: Canvas; id: string } {
  const id = newId(canvas, opts.random);
  const edge: CanvasEdge = { id, fromX: from.x, fromY: from.y, toX: to.x, toY: to.y, toEnd: 'arrow' };
  return { canvas: { ...canvas, edges: [...canvas.edges, edge] }, id };
}

/** Take one end of an arrow off its node (if it was on one) and put it at a point. */
export function detachEnd(canvas: Canvas, id: string, end: 'from' | 'to', at: Point): Canvas {
  const e = canvas.edges.find((x) => x.id === id);
  if (!e) return canvas;
  return updateEdge(canvas, id, end === 'from' ? { fromNode: undefined, fromSide: undefined, fromPos: undefined, fromOrder: undefined, straight: undefined, fromX: at.x, fromY: at.y } : { toNode: undefined, toSide: undefined, toPos: undefined, toOrder: undefined, straight: undefined, toX: at.x, toY: at.y });
}

/** Move the free ends of arrows (an end on a node goes where its node goes). */
export function moveEdges(canvas: Canvas, ids: readonly string[], dx: number, dy: number): Canvas {
  if ((dx === 0 && dy === 0) || ids.length === 0) return canvas;
  const set = new Set(ids);
  let changed = false;
  const edges = canvas.edges.map((e) => {
    if (!set.has(e.id)) return e;
    const next = { ...e };
    if (!isJoined(e, 'from') && typeof e.fromX === 'number' && typeof e.fromY === 'number') { next.fromX = e.fromX + dx; next.fromY = e.fromY + dy; changed = true; }
    if (!isJoined(e, 'to') && typeof e.toX === 'number' && typeof e.toY === 'number') { next.toX = e.toX + dx; next.toY = e.toY + dy; changed = true; }
    return next;
  });
  return changed ? { ...canvas, edges } : canvas;
}

/** Does the point lie inside the rectangle? */
export const contains = (r: Rect, p: Point): boolean => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;

/** Do two rectangles overlap? */
export const intersects = (a: Rect, b: Rect): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const inside = (outer: Rect, inner: Rect): boolean => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;

/**
 * The nodes a group covers but does not hold (a field `notMembers` that other programs ignore): what lay under it when it
 * was made. A group takes them when it is moved or resized, and a node takes itself in when it is moved (see `settleGroups`).
 */
export function notMembersOf(g: Record<string, unknown>): Set<string> {
  return new Set(Array.isArray(g.notMembers) ? (g.notMembers as unknown[]).filter((x): x is string => typeof x === 'string') : []);
}

/** Does the group hold the node: is it wholly inside its box, and not one the group only covers? */
export function holds(g: CanvasNode, n: CanvasNode): boolean {
  return g.type === 'group' && g.id !== n.id && inside(g, n) && !notMembersOf(g).has(n.id);
}

/** The nodes a group holds: those wholly inside its box, but for the ones it only covers (`notMembers`). */
export function membersOf(canvas: Canvas, groupId: string): CanvasNode[] {
  const g = canvas.nodes.find((n) => n.id === groupId && n.type === 'group');
  if (!g) return [];
  return canvas.nodes.filter((n) => holds(g, n));
}

/** The ids of the nodes under a box, but for some: what a group made there would cover without holding. */
const coveredBy = (nodes: readonly CanvasNode[], box: Rect, except: (n: CanvasNode) => boolean): string[] => nodes.filter((n) => inside(box, n) && !except(n)).map((n) => n.id);

/** A group with its `notMembers` set to a list (the field taken out when the list is empty). */
function withNotMembers(g: CanvasNode, ids: readonly string[]): CanvasNode {
  const { notMembers: _, ...rest } = g as CanvasNode & { notMembers?: unknown };
  return (ids.length > 0 ? { ...rest, notMembers: [...ids] } : rest) as CanvasNode;
}

/**
 * Bring the groups up to date after a change. A group that was moved or resized holds everything it now covers; a node
 * that was moved or resized is held by the groups it now lies in. Lists of nodes that are gone, or no longer under the
 * group, are cleaned up.
 */
export function settleGroups(before: Canvas, after: Canvas): Canvas {
  const was = new Map(before.nodes.map((n) => [n.id, n]));
  const changed = new Set<string>();
  for (const n of after.nodes) {
    const b = was.get(n.id);
    if (b && (b.x !== n.x || b.y !== n.y || b.width !== n.width || b.height !== n.height)) changed.add(n.id);
  }
  let touched = false;
  const nodes = after.nodes.map((g) => {
    if (g.type !== 'group' || g.notMembers === undefined) return g;
    const keep = changed.has(g.id) ? [] : [...notMembersOf(g)].filter((id) => !changed.has(id) && after.nodes.some((n) => n.id === id && inside(g, n)));
    const cur = Array.isArray(g.notMembers) ? g.notMembers : [];
    if (keep.length === cur.length && keep.every((id, i) => id === cur[i])) return g;
    touched = true;
    return withNotMembers(g, keep);
  });
  return touched ? { ...after, nodes } : after;
}

export const nodeById = (canvas: Canvas, id: string): CanvasNode | undefined => canvas.nodes.find((n) => n.id === id);

/** Round to a grid (a grid of 0 or less leaves the number alone). */
export const snap = (v: number, grid: number): number => (grid > 0 ? Math.round(v / grid) * grid : v);

// ---------------------------------------------------------------- adding

/** A box of a size centred on a point. On a grid, its size and corner are whole grid steps, so all four sides sit on the grid. */
const place = (at: Point, size: { width: number; height: number }, grid: number): Rect => {
  const width = grid > 0 ? Math.max(grid, snap(size.width, grid)) : size.width;
  const height = grid > 0 ? Math.max(grid, snap(size.height, grid)) : size.height;
  return { x: snap(at.x - width / 2, grid), y: snap(at.y - height / 2, grid), width, height };
};

/** Add a text node centred on a point. */
export function addTextNode(canvas: Canvas, at: Point, text = '', opts: { grid?: number; random?: () => number } = {}): { canvas: Canvas; id: string } {
  const id = newId(canvas, opts.random);
  const node: TextNode = { id, type: 'text', ...place(at, DEFAULT_TEXT_SIZE, opts.grid ?? 0), text };
  return { canvas: { ...canvas, nodes: [...canvas.nodes, node] }, id };
}

/** Add a shape: a note card with a `shape` and no text yet, centred on a point. */
export function addShapeNode(canvas: Canvas, at: Point, shape: Shape, size: { width: number; height: number }, opts: { grid?: number; random?: () => number } = {}): { canvas: Canvas; id: string } {
  const id = newId(canvas, opts.random);
  const node: TextNode = { id, type: 'text', ...place(at, size, opts.grid ?? 0), text: '', ...(shape === 'rounded' ? {} : { shape }) };
  return { canvas: { ...canvas, nodes: [...canvas.nodes, node] }, id };
}

/** Add a node that shows a file of the workspace (a page, an image, a PDF), by its workspace path. A picture starts bigger, since there is little else to see. */
export function addFileNode(canvas: Canvas, at: Point, file: string, opts: { subpath?: string; grid?: number; random?: () => number } = {}): { canvas: Canvas; id: string } {
  const id = newId(canvas, opts.random);
  const size = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(file) ? IMAGE_FILE_SIZE : DEFAULT_FILE_SIZE;
  const node: FileNode = { id, type: 'file', ...place(at, size, opts.grid ?? 0), file, ...(opts.subpath ? { subpath: opts.subpath } : {}) };
  return { canvas: { ...canvas, nodes: [...canvas.nodes, node] }, id };
}

/** Add a node that links to a web address. */
export function addLinkNode(canvas: Canvas, at: Point, url: string, opts: { grid?: number; random?: () => number } = {}): { canvas: Canvas; id: string } {
  const id = newId(canvas, opts.random);
  const node: LinkNode = { id, type: 'link', ...place(at, DEFAULT_LINK_SIZE, opts.grid ?? 0), url };
  return { canvas: { ...canvas, nodes: [...canvas.nodes, node] }, id };
}

/**
 * Add a group. With `around`, the group is made to fit those nodes (with a margin) and is put *before* them, so it is drawn
 * underneath; without, it is an empty box centred on the point.
 */
export function addGroup(canvas: Canvas, at: Point, opts: { around?: readonly string[]; label?: string; margin?: number; grid?: number; random?: () => number } = {}): { canvas: Canvas; id: string } {
  const id = newId(canvas, opts.random);
  const around = canvas.nodes.filter((n) => opts.around?.includes(n.id));
  const box = boundsOf(around);
  const m = opts.margin ?? 20;
  const rect = box ? { x: box.x - m, y: box.y - m, width: box.width + 2 * m, height: box.height + 2 * m } : place(at, DEFAULT_GROUP_SIZE, opts.grid ?? 0);
  // what the new box happens to cover (but for the nodes it was made around) stays out of it until the group is moved or resized
  const loose = coveredBy(canvas.nodes, rect, (n) => around.includes(n));
  const group: GroupNode = { id, type: 'group', ...rect, ...(opts.label ? { label: opts.label } : {}), ...(loose.length > 0 ? { notMembers: loose } : {}) };
  // a group goes beneath what it holds or covers: in front of nothing but the nodes that come before the first of those
  const first = canvas.nodes.findIndex((n) => (around.length > 0 ? around.includes(n) : intersects(rect, n) && !(n.type === 'group' && inside(n, rect))));
  const nodes = [...canvas.nodes];
  nodes.splice(first >= 0 ? first : nodes.length, 0, group);
  return { canvas: { ...canvas, nodes }, id };
}

/**
 * Join two nodes. Without sides they are chosen to face each other. Joining a node to itself, or twice at the same two
 * sides in the same direction, adds nothing.
 */
export function addEdge(canvas: Canvas, fromNode: string, toNode: string, opts: { fromSide?: Side; toSide?: Side; random?: () => number } = {}): { canvas: Canvas; id: string | null } {
  const a = nodeById(canvas, fromNode);
  const b = nodeById(canvas, toNode);
  if (!a || !b || fromNode === toNode) return { canvas, id: null };
  const auto = sidesBetween(a, b);
  const fromSide = opts.fromSide ?? auto.from;
  const toSide = opts.toSide ?? auto.to;
  // a second arrow the same way is allowed: arrows on the same path are drawn side by side (see `layoutEdges`)
  const id = newId(canvas, opts.random);
  const edge: CanvasEdge = { id, fromNode, fromSide, toNode, toSide, toEnd: 'arrow' };
  return { canvas: { ...canvas, edges: [...canvas.edges, edge] }, id };
}

/**
 * Where an arrow drawn from a side of card `a` (from one of its dots) to card `b` itself (not to one of its dots) should run: as
 * straight as it can. It lands on the side of `b` that faces where it starts. Where the two cards overlap across the way it runs
 * (side by side, or one above the other), both ends are put on a common line, so the arrow is exactly level or upright; the
 * start then moves along its side, which it otherwise keeps the middle of. Otherwise the end is the point of `b`'s side nearest
 * to the line straight on from the start. The places are fractions of the sides (see `posOf`); null is the middle.
 * `aim` (an arrow's end being dragged): the line goes as near this point as it can (where the pointer is), rather than the start's
 * middle. `toSide`: land on this side of `b` (the side the end is on already).
 */
export function straightLanding(a: Rect, fromSide: Side, b: Rect, opts: { aim?: Point; toSide?: Side } = {}): { fromPos: number | null; toSide: Side; toPos: number | null; straight: boolean } {
  const s = anchor(a, fromSide);
  const flat = fromSide === 'left' || fromSide === 'right'; // the start leaves sideways: a level line if it can
  // the side of b that faces the start: across the way the start leaves when it can, else the other way
  const beside = s.x <= b.x ? 'left' : s.x >= b.x + b.width ? 'right' : null;
  const above = s.y <= b.y ? 'top' : s.y >= b.y + b.height ? 'bottom' : null;
  let toSide: Side;
  if (opts.toSide) toSide = opts.toSide;
  else if (flat) toSide = beside ?? above ?? (s.x < b.x + b.width / 2 ? 'left' : 'right');
  else toSide = above ?? beside ?? (s.y < b.y + b.height / 2 ? 'top' : 'bottom');
  const level = toSide === 'left' || toSide === 'right'; // the end meets b along its height (the line comes in sideways)
  // a little in from the corners, so the end is plainly on that side
  const inset = (len: number): number => Math.min(12, len / 4);
  const range = (r: Rect, along: 'x' | 'y'): [number, number] => {
    const lo = along === 'y' ? r.y : r.x;
    const len = along === 'y' ? r.height : r.width;
    return [lo + inset(len), lo + len - inset(len)];
  };
  const clamp = (v: number, [lo, hi]: [number, number]): number => Math.max(lo, Math.min(hi, v));
  const along = level ? 'y' : 'x';
  const frac = (r: Rect, v: number): number => (along === 'y' ? (v - r.y) / r.height : (v - r.x) / r.width);
  const mid = (pos: number): number | null => (Math.abs(pos - 0.5) < 1e-6 ? null : Math.round(pos * 10000) / 10000);
  const bRange = range(b, along);
  const start = along === 'y' ? (opts.aim ?? s).y : (opts.aim ?? s).x;
  // the start's side runs the same way as b's: the two can share a line where they overlap
  if (flat === level) {
    const aRange = range(a, along);
    const lo = Math.max(aRange[0], bRange[0]);
    const hi = Math.min(aRange[1], bRange[1]);
    if (lo <= hi) {
      const v = clamp(start, [lo, hi]);
      return { fromPos: mid(frac(a, v)), toSide, toPos: mid(frac(b, v)), straight: true };
    }
  }
  return { fromPos: null, toSide, toPos: mid(frac(b, clamp(start, bRange))), straight: false };
}

// ---------------------------------------------------------------- changing

const mapNodes = (canvas: Canvas, f: (n: CanvasNode) => CanvasNode): Canvas => ({ ...canvas, nodes: canvas.nodes.map(f) });

/** Move nodes by an offset. Moving a group moves what is inside it too. */
export function moveNodes(canvas: Canvas, ids: readonly string[], dx: number, dy: number): Canvas {
  if (dx === 0 && dy === 0) return canvas;
  const moving = new Set(ids);
  for (const id of ids) for (const m of membersOf(canvas, id)) moving.add(m.id);
  return mapNodes(canvas, (n) => (moving.has(n.id) ? { ...n, x: n.x + dx, y: n.y + dy } : n));
}

/** Give a node a new box, no smaller than the minimum. */
export function resizeNode(canvas: Canvas, id: string, rect: Rect): Canvas {
  const r = { ...rect, width: Math.max(MIN_SIZE, rect.width), height: Math.max(MIN_SIZE, rect.height) };
  return mapNodes(canvas, (n) => (n.id === id ? { ...n, ...r } : n));
}

/**
 * Resize a node as `resizeNode` does, from `base` (the canvas before the resize began). The ends of straight arrows on it stay
 * where they were while its sides move under them (kept a little in from the corners), so an arrow is not pulled away from where
 * it meets the card at its other end.
 */
export function resizeKeepingEnds(base: Canvas, id: string, rect: Rect): Canvas {
  let next = resizeNode(base, id, rect);
  const touching = base.edges.filter((e) => isStraight(e) && (e.fromNode === id || e.toNode === id));
  if (touching.length === 0) return next;
  const geo = layoutEdges(base);
  const n = nodeById(next, id)!;
  for (const e of touching) {
    const g = geo.get(e.id);
    const ends = endsOf(base, e);
    if (!g || !ends) continue;
    const patch: Record<string, unknown> = {};
    for (const k of ['from', 'to'] as const) {
      const side = ends[k].side;
      if (ends[k].node?.id !== id || !side) continue;
      const flat = side === 'top' || side === 'bottom';
      const len = flat ? n.width : n.height;
      const lo = flat ? n.x : n.y;
      const inset = Math.min(12, len / 4);
      const v = Math.max(lo + inset, Math.min(lo + len - inset, flat ? g[k].x : g[k].y));
      const pos = Math.round(((v - lo) / len) * 1e6) / 1e6;
      patch[`${k}Pos`] = Math.abs(pos - 0.5) < 1e-6 ? undefined : pos;
      if (!e[`${k}Side`]) patch[`${k}Side`] = side; // a place along a side needs the side named
    }
    next = updateEdge(next, e.id, patch);
  }
  return next;
}

/** Change fields of a node (its text, colour, label ...). A field set to `undefined` is taken out. */
export function updateNode(canvas: Canvas, id: string, patch: Record<string, unknown>): Canvas {
  return mapNodes(canvas, (n) => {
    if (n.id !== id) return n;
    const next: Record<string, unknown> = { ...n, ...patch };
    for (const k of Object.keys(patch)) if (patch[k] === undefined) delete next[k];
    return next as CanvasNode;
  });
}

/** Change fields of an edge. A field set to `undefined` is taken out. */
export function updateEdge(canvas: Canvas, id: string, patch: Record<string, unknown>): Canvas {
  return {
    ...canvas,
    edges: canvas.edges.map((e) => {
      if (e.id !== id) return e;
      const next: Record<string, unknown> = { ...e, ...patch };
      for (const k of Object.keys(patch)) if (patch[k] === undefined) delete next[k];
      return next as CanvasEdge;
    }),
  };
}

/** Take nodes away, and every edge that joined one of them. */
export function removeNodes(canvas: Canvas, ids: readonly string[]): Canvas {
  const gone = new Set(ids);
  return { ...canvas, nodes: canvas.nodes.filter((n) => !gone.has(n.id)), edges: canvas.edges.filter((e) => !(e.fromNode !== undefined && gone.has(e.fromNode)) && !(e.toNode !== undefined && gone.has(e.toNode))) };
}

/**
 * Join one end of an edge to another node and side. The other end stays. An edge cannot be joined to itself, and an end that
 * is already there changes nothing.
 */
export function reconnectEdge(canvas: Canvas, id: string, end: 'from' | 'to', node: string, side: Side): Canvas {
  const e = canvas.edges.find((x) => x.id === id);
  if (!e || !nodeById(canvas, node)) return canvas;
  const other = end === 'from' ? e.toNode : e.fromNode;
  if (node === other) return canvas;
  const same = end === 'from' ? e.fromNode === node && e.fromSide === side : e.toNode === node && e.toSide === side;
  if (same) return canvas;
  return updateEdge(canvas, id, end === 'from' ? { fromNode: node, fromSide: side, fromPos: undefined, fromOrder: undefined, straight: undefined, fromX: undefined, fromY: undefined } : { toNode: node, toSide: side, toPos: undefined, toOrder: undefined, straight: undefined, toX: undefined, toY: undefined });
}

export function removeEdges(canvas: Canvas, ids: readonly string[]): Canvas {
  const gone = new Set(ids);
  return { ...canvas, edges: canvas.edges.filter((e) => !gone.has(e.id)) };
}

/** Draw nodes on top of the others (later in the file is higher). Groups stay beneath: a group is never moved above a non-group. */
/**
 * Bring nodes to the front (drawn over all others). Arrows among `ids` go to the front too: over every card (`front: true`) and
 * last of the arrows there.
 */
export function bringToFront(canvas: Canvas, ids: readonly string[]): Canvas {
  const set = new Set(ids);
  const moved = canvas.nodes.filter((n) => set.has(n.id));
  const edges = canvas.edges.filter((e) => set.has(e.id));
  if (moved.length === 0 && edges.length === 0) return canvas;
  return {
    ...canvas,
    nodes: moved.length ? [...canvas.nodes.filter((n) => !set.has(n.id)), ...moved] : canvas.nodes,
    edges: edges.length ? [...canvas.edges.filter((e) => !set.has(e.id)), ...edges.map((e) => ({ ...e, front: true }))] : canvas.edges,
  };
}

/** Send nodes to the back. Arrows among `ids` go beneath every card (the way they are drawn unless brought to the front), first. */
export function sendToBack(canvas: Canvas, ids: readonly string[]): Canvas {
  const set = new Set(ids);
  const moved = canvas.nodes.filter((n) => set.has(n.id));
  const edges = canvas.edges.filter((e) => set.has(e.id));
  if (moved.length === 0 && edges.length === 0) return canvas;
  const back = (e: CanvasEdge): CanvasEdge => {
    const { front: _f, ...rest } = e as CanvasEdge & { front?: unknown };
    return rest as CanvasEdge;
  };
  return {
    ...canvas,
    nodes: moved.length ? [...moved, ...canvas.nodes.filter((n) => !set.has(n.id))] : canvas.nodes,
    edges: edges.length ? [...edges.map(back), ...canvas.edges.filter((e) => !set.has(e.id))] : canvas.edges,
  };
}

/** An arrow drawn over the cards (brought to the front) rather than beneath them. */
export const isFront = (e: CanvasEdge): boolean => (e as { front?: unknown }).front === true;

/**
 * Arrows one step up or down in the order they are drawn. The arrows beneath the cards come first, then the cards, then the
 * arrows brought over them: an arrow steps past its neighbour, and the last arrow beneath the cards steps over them (and back).
 */
function stepEdges(canvas: Canvas, set: ReadonlySet<string>, dir: 1 | -1): Canvas {
  if (!canvas.edges.some((e) => set.has(e.id))) return canvas;
  const CARDS = null;
  const list: Array<CanvasEdge | null> = [...canvas.edges.filter((e) => !isFront(e)), CARDS, ...canvas.edges.filter(isFront)];
  let changed = false;
  const order = dir === 1 ? [...list.keys()].reverse() : [...list.keys()];
  for (const start of order) {
    const e = list[start];
    if (!e || !set.has(e.id)) continue;
    const i = list.indexOf(e);
    const j = i + dir;
    if (j < 0 || j >= list.length) continue;
    const there = list[j];
    if (there && set.has(there.id)) continue;
    list[i] = there!;
    list[j] = e;
    changed = true;
  }
  if (!changed) return canvas;
  const cut = list.indexOf(CARDS);
  const edges = list.flatMap((e, i): CanvasEdge[] => {
    if (!e) return [];
    const { front: _f, ...rest } = e as CanvasEdge & { front?: unknown };
    return [i > cut ? ({ ...rest, front: true } as CanvasEdge) : (rest as CanvasEdge)];
  });
  return { ...canvas, edges };
}

/**
 * Move nodes one step up (`+1`, Bring Forward) or down (`-1`, Send Backward) in the order they are drawn: each goes past the
 * nearest card in that direction that is not moving with it. Groups are always drawn beneath cards (by size), so only cards
 * are stepped past: a group moves among the groups.
 */
export function stepOrder(canvas: Canvas, ids: readonly string[], dir: 1 | -1): Canvas {
  const set = new Set(ids);
  const list = [...canvas.nodes];
  const kind = (n: CanvasNode): boolean => n.type === 'group';
  let changed = false;
  // walk from the far end, so that two neighbours moving together do not pass each other
  const order = dir === 1 ? [...list.keys()].reverse() : [...list.keys()];
  for (const start of order) {
    const n = list[start]!;
    if (!set.has(n.id)) continue;
    const i = list.indexOf(n);
    let j = i + dir;
    while (j >= 0 && j < list.length && kind(list[j]!) !== kind(n)) j += dir;
    if (j < 0 || j >= list.length || set.has(list[j]!.id)) continue;
    list.splice(i, 1);
    list.splice(j, 0, n);
    changed = true;
  }
  const out = changed ? { ...canvas, nodes: list } : canvas;
  return stepEdges(out, set, dir);
}

/**
 * Copy nodes (and the edges between them) to a new place, with new ids. Returns the new canvas and the ids of the copies, so
 * they can be selected.
 */
export function duplicateNodes(canvas: Canvas, ids: readonly string[], dx = 30, dy = 30, random?: () => number): { canvas: Canvas; ids: string[] } {
  return insertCopies(canvas, canvas.nodes.filter((n) => ids.includes(n.id)), canvas.edges, dx, dy, random);
}

/**
 * What is copied from a canvas: the nodes (a group with what is inside it), the arrows that join two of them, and the arrows
 * picked themselves. An end of a picked arrow whose node is not copied becomes a free end, where it was.
 */
export function copyFragment(canvas: Canvas, ids: readonly string[]): { nodes: CanvasNode[]; edges: CanvasEdge[] } {
  const take = new Set(ids.filter((id) => nodeById(canvas, id)));
  for (const id of [...take]) for (const m of membersOf(canvas, id)) take.add(m.id);
  const nodes = canvas.nodes.filter((n) => take.has(n.id));
  const picked = new Set(ids);
  const has = (e: CanvasEdge, end: 'from' | 'to'): boolean => isJoined(e, end) && take.has((end === 'from' ? e.fromNode : e.toNode) as string);
  const edges: CanvasEdge[] = [];
  for (const e of canvas.edges) {
    if (has(e, 'from') && has(e, 'to')) edges.push(e);
    else if (picked.has(e.id)) {
      const geo = edgeGeometryOf(canvas, e);
      if (!geo) continue;
      let c: CanvasEdge = e;
      if (!has(e, 'from')) c = { ...c, fromNode: undefined, fromSide: undefined, fromPos: undefined, fromX: geo.from.x, fromY: geo.from.y };
      if (!has(e, 'to')) c = { ...c, toNode: undefined, toSide: undefined, toPos: undefined, toX: geo.to.x, toY: geo.to.y };
      for (const k of ['fromNode', 'fromSide', 'fromPos', 'toNode', 'toSide', 'toPos'] as const) if (c[k] === undefined) delete c[k];
      edges.push(c);
    }
  }
  return { nodes, edges };
}

/** The free ends of arrows, as boxes of no size: what a copy covers besides its nodes. */
const freePoints = (edges: readonly CanvasEdge[]): Rect[] => {
  const out: Rect[] = [];
  for (const e of edges) {
    if (!isJoined(e, 'from') && typeof e.fromX === 'number' && typeof e.fromY === 'number') out.push({ x: e.fromX, y: e.fromY, width: 0, height: 0 });
    if (!isJoined(e, 'to') && typeof e.toX === 'number' && typeof e.toY === 'number') out.push({ x: e.toX, y: e.toY, width: 0, height: 0 });
  }
  return out;
};

/**
 * Put copied nodes on a canvas with new ids. Without a point they go a little below and to the right of where they were; with
 * one, they are centred on it. On a grid, the copies land on it.
 */
export function pasteFragment(canvas: Canvas, frag: { nodes: readonly CanvasNode[]; edges: readonly CanvasEdge[] }, opts: { at?: Point; offset?: number; grid?: number; random?: () => number; view?: Rect } = {}): { canvas: Canvas; ids: string[] } {
  const box = boundsOf([...frag.nodes, ...freePoints(frag.edges)]);
  if (!box) return { canvas, ids: [] };
  const grid = opts.grid ?? 0;
  const off = opts.offset ?? 30;
  let to = opts.at ? { x: opts.at.x - box.width / 2, y: opts.at.y - box.height / 2 } : { x: box.x + off, y: box.y + off };
  // a step along from the originals would be out of sight (they are elsewhere, or on another canvas): in the middle of
  // what is in view instead, each further paste a step along from there
  const v = opts.view;
  if (!opts.at && v) {
    const cx = to.x + box.width / 2;
    const cy = to.y + box.height / 2;
    if (cx < v.x || cx > v.x + v.width || cy < v.y || cy > v.y + v.height) {
      const more = Math.max(0, off - 30);
      to = { x: v.x + v.width / 2 - box.width / 2 + more, y: v.y + v.height / 2 - box.height / 2 + more };
    }
  }
  const dx = snap(to.x, grid) - box.x;
  const dy = snap(to.y, grid) - box.y;
  return insertCopies(canvas, frag.nodes, frag.edges, dx, dy, opts.random);
}

/** Read what `copyFragment` gave, as text (from the clipboard): null when it is not that. */
export function parseFragment(text: string): { nodes: CanvasNode[]; edges: CanvasEdge[] } | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const obj = raw as { nodes?: unknown; edges?: unknown } | null;
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.nodes)) return null;
  const isNum = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v);
  const nodes = (obj.nodes as Array<Record<string, unknown>>).filter((n) => n && typeof n.id === 'string' && ['text', 'file', 'link', 'group'].includes(n.type as string) && isNum(n.x) && isNum(n.y) && isNum(n.width) && isNum(n.height)) as CanvasNode[];
  const end = (e: Record<string, unknown>, k: 'from' | 'to'): boolean => typeof e[`${k}Node`] === 'string' || (isNum(e[`${k}X`]) && isNum(e[`${k}Y`]));
  const edges = (Array.isArray(obj.edges) ? (obj.edges as Array<Record<string, unknown>>) : []).filter((e) => e && typeof e.id === 'string' && end(e, 'from') && end(e, 'to')) as CanvasEdge[];
  if (nodes.length === 0 && edges.length === 0) return null;
  return { nodes, edges };
}

function insertCopies(canvas: Canvas, source: readonly CanvasNode[], sourceEdges: readonly CanvasEdge[], dx: number, dy: number, random?: () => number): { canvas: Canvas; ids: string[] } {
  const map = new Map<string, string>();
  let work: Canvas = canvas;
  const nodes: CanvasNode[] = [];
  for (const n of source) {
    const id = newId(work, random);
    map.set(n.id, id);
    const copy = { ...n, id, x: n.x + dx, y: n.y + dy } as CanvasNode;
    nodes.push(copy);
    work = { ...work, nodes: [...work.nodes, copy] };
  }
  // a copied group holds the copies of what its original held, and nothing else it lands on
  const all = [...canvas.nodes, ...nodes];
  for (let i = 0; i < nodes.length; i++) {
    const src = source[i] as CanvasNode;
    if (src.type !== 'group') continue;
    const held = new Set(source.filter((m) => holds(src, m)).map((m) => map.get(m.id)));
    nodes[i] = withNotMembers(nodes[i] as CanvasNode, coveredBy(all, nodes[i] as CanvasNode, (n) => n.id === nodes[i]!.id || held.has(n.id)));
  }
  const edges: CanvasEdge[] = [];
  for (const e of sourceEdges) {
    // an end on a node goes to the copy of that node (an arrow to a node that is not copied is left out); a free end moves along
    const ok = (end: 'from' | 'to'): boolean => !isJoined(e, end) || map.has((end === 'from' ? e.fromNode : e.toNode) as string);
    if (!ok('from') || !ok('to')) continue;
    const id = newId({ ...work, edges: [...work.edges, ...edges] }, random);
    const c: CanvasEdge = { ...e, id };
    if (isJoined(e, 'from')) c.fromNode = map.get(e.fromNode as string) as string;
    else { c.fromX = (e.fromX as number) + dx; c.fromY = (e.fromY as number) + dy; }
    if (isJoined(e, 'to')) c.toNode = map.get(e.toNode as string) as string;
    else { c.toX = (e.toX as number) + dx; c.toY = (e.toY as number) + dy; }
    edges.push(c);
  }
  return { canvas: { ...canvas, nodes: [...canvas.nodes, ...nodes], edges: [...canvas.edges, ...edges] }, ids: [...nodes.map((n) => n.id), ...edges.map((e) => e.id)] };
}

/** Make the nodes line up: `left`, `right`, `top`, `bottom` edges, or `hcenter` / `vcenter` centres. */
export function alignNodes(canvas: Canvas, ids: readonly string[], how: 'left' | 'right' | 'top' | 'bottom' | 'hcenter' | 'vcenter'): Canvas {
  const picked = canvas.nodes.filter((n) => ids.includes(n.id));
  const box = boundsOf(picked.map(rectOf));
  if (!box || picked.length < 2) return canvas;
  return mapNodes(canvas, (n) => {
    if (!ids.includes(n.id)) return n;
    switch (how) {
      case 'left': return { ...n, x: box.x };
      case 'right': return { ...n, x: box.x + box.width - n.width };
      case 'top': return { ...n, y: box.y };
      case 'bottom': return { ...n, y: box.y + box.height - n.height };
      case 'hcenter': return { ...n, x: box.x + (box.width - n.width) / 2 };
      default: return { ...n, y: box.y + (box.height - n.height) / 2 };
    }
  });
}

// ---------------------------------------------------------------- the view

export interface Viewport { x: number; y: number; zoom: number }
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;

export const clampZoom = (z: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/** The viewport that shows a box in a window of a given size, with a margin. */
export function fitViewport(box: Rect | null, size: { width: number; height: number }, margin = 40): Viewport {
  if (!box || size.width <= 0 || size.height <= 0) return { x: size.width / 2, y: size.height / 2, zoom: 1 };
  const zoom = clampZoom(Math.min((size.width - 2 * margin) / Math.max(1, box.width), (size.height - 2 * margin) / Math.max(1, box.height), 1));
  return { zoom, x: size.width / 2 - (box.x + box.width / 2) * zoom, y: size.height / 2 - (box.y + box.height / 2) * zoom };
}

/** Zoom by a factor around a point of the window (the point stays where it is on the screen). */
export function zoomAt(v: Viewport, factor: number, screen: Point): Viewport {
  const zoom = clampZoom(v.zoom * factor);
  const k = zoom / v.zoom;
  return { zoom, x: screen.x - (screen.x - v.x) * k, y: screen.y - (screen.y - v.y) * k };
}

export const toCanvasPoint = (v: Viewport, screen: Point): Point => ({ x: (screen.x - v.x) / v.zoom, y: (screen.y - v.y) / v.zoom });
export const toScreenPoint = (v: Viewport, p: Point): Point => ({ x: p.x * v.zoom + v.x, y: p.y * v.zoom + v.y });

/** Spread three or more nodes so the gaps between them are equal, along one direction (the outer two stay). */
export function distributeNodes(canvas: Canvas, ids: readonly string[], axis: 'horizontal' | 'vertical'): Canvas {
  const picked = canvas.nodes.filter((n) => ids.includes(n.id));
  if (picked.length < 3) return canvas;
  const h = axis === 'horizontal';
  const sorted = [...picked].sort((a, b) => (h ? a.x - b.x : a.y - b.y));
  const first = sorted[0] as CanvasNode;
  const last = sorted[sorted.length - 1] as CanvasNode;
  const span = h ? last.x + last.width - first.x : last.y + last.height - first.y;
  const total = sorted.reduce((t, n) => t + (h ? n.width : n.height), 0);
  const gap = (span - total) / (sorted.length - 1);
  let at = h ? first.x : first.y;
  const pos = new Map<string, number>();
  for (const n of sorted) {
    pos.set(n.id, at);
    at += (h ? n.width : n.height) + gap;
  }
  return mapNodes(canvas, (n) => (pos.has(n.id) ? (h ? { ...n, x: pos.get(n.id) as number } : { ...n, y: pos.get(n.id) as number }) : n));
}

// ---------------------------------------------------------------- the list of objects

/** A short name for a node: the first line of a note, the name of a page, the host of a link, the label of a group. */
export function describeNode(n: CanvasNode): string {
  if (n.type === 'text') {
    const first = (typeof n.text === 'string' ? n.text : '').split('\n').map((l) => l.replace(/^\s*(?:#{1,6}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+|>\s*)/, '').replace(/[*_`]/g, '').trim()).find((l) => l !== '');
    return first ? (first.length > 48 ? `${first.slice(0, 47)}…` : first) : '(empty note)';
  }
  if (n.type === 'file') return (typeof n.file === 'string' ? n.file : '').replace(/^.*\//, '').replace(/\.[^.]+$/, '') || '(page)';
  if (n.type === 'link') {
    try {
      return new URL(String(n.url)).hostname || String(n.url);
    } catch {
      return String(n.url) || '(link)';
    }
  }
  return typeof n.label === 'string' && n.label !== '' ? n.label : 'Group';
}

/** The kind of a node as a word. */
export const NODE_KIND: Readonly<Record<string, string>> = { text: 'Note', file: 'Page', link: 'Link', group: 'Group' };

/**
 * Every node in a list that shows what holds what: a group is followed by the nodes inside it (and groups inside it), each
 * with how deep it is. A node lying inside several groups belongs to the smallest. Within a level, reading order.
 */
export function objectTree(canvas: Canvas): Array<{ node: CanvasNode; depth: number }> {
  const groups = canvas.nodes.filter((n) => n.type === 'group');
  const area = (n: Rect): number => n.width * n.height;
  const parentOf = new Map<string, string>();
  for (const n of canvas.nodes) {
    let best: CanvasNode | null = null;
    for (const g of groups) {
      const outer = area(g) > area(n) || (area(g) === area(n) && canvas.nodes.indexOf(g) < canvas.nodes.indexOf(n));
      if (g.id !== n.id && outer && holds(g, n) && (!best || area(g) < area(best))) best = g;
    }
    if (best) parentOf.set(n.id, best.id);
  }
  const order = (a: CanvasNode, b: CanvasNode): number => a.y - b.y || a.x - b.x;
  const kids = new Map<string | null, CanvasNode[]>();
  for (const n of canvas.nodes) {
    const k = parentOf.get(n.id) ?? null;
    kids.set(k, [...(kids.get(k) ?? []), n]);
  }
  const out: Array<{ node: CanvasNode; depth: number }> = [];
  const walk = (parent: string | null, depth: number): void => {
    for (const n of [...(kids.get(parent) ?? [])].sort(order)) {
      out.push({ node: n, depth });
      if (n.type === 'group') walk(n.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}
