import { type Canvas, type CanvasEdge, type CanvasNode, type GroupNode, type Side, type TextNode, newId } from './model';
import { DEFAULT_LINE_WIDTH, MIN_HEIGHT, MIN_WIDTH, type Rect, type Shape, sidesBetween } from './ops';

/**
 * A flowchart, as a diagram program laid it out (Mermaid's `flowchart` / `graph`), turned into a canvas: a note card per
 * node, a group per subgraph, an arrow per link. The boxes are where the program drew them, so the canvas starts out
 * looking like the diagram, and from then on is moved by hand like any other canvas. Nothing links the two afterwards.
 */

export interface FlowchartNode {
  id: string;
  /** The label as written: it may hold `<br>` and other HTML, which become line breaks and plain text */
  text: string;
  /** Mermaid's shape name (`square`, `round`, `diamond`, `stadium`, `circle`, …) */
  shape?: string;
  /** Styles (`fill:#f9f`, `stroke:#333`): those of its classes (`classDef`, `:::name`) first, then its own (`style A …`) */
  styles?: readonly string[];
  box: Rect;
}

export interface FlowchartEdge {
  from: string;
  to: string;
  label?: string;
  /** Mermaid's link type: `arrow_point`, `arrow_open`, `double_arrow_point`, … */
  type?: string;
  /** `normal`, `thick`, `dotted` or `invisible` (an invisible link only spaces the layout, and is left out) */
  stroke?: string;
  /** Styles from `linkStyle n …` (`stroke:#f00`, `stroke-width:4px`, `stroke-dasharray:5 5`) */
  styles?: readonly string[];
}

export interface FlowchartGroup {
  id: string;
  title: string;
  box: Rect;
}

export interface Flowchart {
  nodes: readonly FlowchartNode[];
  edges: readonly FlowchartEdge[];
  groups: readonly FlowchartGroup[];
}

export interface FlowchartOptions {
  /** How much bigger the canvas is than the diagram: cards have padding and a larger font, so the drawing is spread out. */
  scale?: number;
  random?: () => number;
}

const SHAPES: Readonly<Record<string, Shape>> = {
  square: 'rectangle',
  rect: 'rectangle',
  round: 'rounded',
  stadium: 'pill',
  diamond: 'diamond',
  circle: 'ellipse',
  doublecircle: 'ellipse',
  ellipse: 'ellipse',
};

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

/** A diagram label as plain text for a card: `<br>` becomes a line break, other tags go, entities are decoded. */
export function plainLabel(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#?\w+);/g, (m, e: string) => ENTITIES[e] ?? (/^#\d+$/.test(e) ? String.fromCodePoint(Number(e.slice(1))) : m))
    .replace(/#(quot|amp|lt|gt|\d+);/g, (m, e: string) => ENTITIES[e] ?? (/^\d+$/.test(e) ? String.fromCodePoint(Number(e)) : m)) // Mermaid's own escapes
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .trim();
}

/** The value a style property is given last in a list of styles (`fill:#f9f`, `stroke-width:4px;stroke:#333`), or null. */
function styleValue(styles: readonly string[] | undefined, prop: string): string | null {
  let found: string | null = null;
  for (const s of styles ?? []) {
    // a list may come as one string or as pieces; a comma only separates properties when a name follows it
    for (const part of s.split(/;|,(?=\s*[\w-]+\s*:)/)) {
      const m = /^\s*([\w-]+)\s*:\s*(.*?)\s*(?:!important)?\s*$/i.exec(part);
      if (m && m[1]!.toLowerCase() === prop) found = m[2]!;
    }
  }
  return found;
}

/** A colour in styles as `#rrggbb`, or null (a name or any other form of colour is not kept). */
function styleColor(styles: readonly string[] | undefined, prop: string): string | null {
  const v = styleValue(styles, prop)?.toLowerCase() ?? '';
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  return /^#[0-9a-f]{3}$/.test(v) ? `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}` : null;
}

/** How thick Mermaid draws a `thick` link (==>), as a canvas line width. */
const THICK = 4;

/**
 * The sides the `n`th arrow (from 0) between two nodes joins. The first takes the sides that face each other; the next go out
 * of the same side of both, one way round and then the other, so each is seen.
 */
function sidesFor(a: Rect, b: Rect, n: number): { from: Side; to: Side } {
  const facing = sidesBetween(a, b);
  if (n === 0) return facing;
  const vertical = facing.from === 'top' || facing.from === 'bottom';
  const round: Side = vertical ? (n % 2 === 1 ? 'right' : 'left') : n % 2 === 1 ? 'bottom' : 'top';
  return { from: round, to: round };
}

export function canvasFromFlowchart(chart: Flowchart, opts: FlowchartOptions = {}): Canvas {
  const k = opts.scale ?? 1.5;
  const round = (v: number): number => Math.round(v);
  // the diagram's top-left corner becomes the canvas's origin
  const all = [...chart.nodes.map((n) => n.box), ...chart.groups.map((g) => g.box)];
  const ox = all.length ? Math.min(...all.map((b) => b.x)) : 0;
  const oy = all.length ? Math.min(...all.map((b) => b.y)) : 0;
  const place = (b: Rect, min = { width: 0, height: 0 }): Rect => {
    // scaled about its centre, so a box made bigger than it was drawn stays where it was
    const width = Math.max(b.width * k, min.width);
    const height = Math.max(b.height * k, min.height);
    const cx = (b.x - ox + b.width / 2) * k;
    const cy = (b.y - oy + b.height / 2) * k;
    return { x: round(cx - width / 2), y: round(cy - height / 2), width: round(width), height: round(height) };
  };

  const canvas: Canvas = { nodes: [], edges: [] };
  const ids = new Map<string, string>();
  const rects = new Map<string, Rect>();

  // groups first (they are drawn behind), the biggest first, so a subgraph inside another is drawn over it
  const groups = [...chart.groups].sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height);
  for (const g of groups) {
    const id = newId(canvas, opts.random);
    const r = place(g.box);
    const node: GroupNode = { id, type: 'group', ...r };
    const label = plainLabel(g.title);
    if (label) node.label = label;
    canvas.nodes.push(node);
    ids.set(g.id, id);
    rects.set(g.id, r);
  }
  for (const n of chart.nodes) {
    const id = newId(canvas, opts.random);
    const r = place(n.box, { width: MIN_WIDTH, height: MIN_HEIGHT });
    const node: TextNode = { id, type: 'text', text: plainLabel(n.text), ...r };
    const shape = SHAPES[n.shape ?? ''] ?? 'rounded';
    if (shape !== 'rounded') (node as CanvasNode).shape = shape;
    const fill = styleColor(n.styles, 'fill');
    const stroke = styleColor(n.styles, 'stroke');
    if (fill) (node as CanvasNode).fill = fill;
    if (stroke) node.color = stroke;
    canvas.nodes.push(node);
    ids.set(n.id, id);
    rects.set(n.id, r);
  }
  // how many arrows already join each pair of nodes: a second one between the same two goes round another side, not on top
  const joined = new Map<string, number>();
  for (const e of chart.edges) {
    if (e.stroke === 'invisible') continue;
    const from = ids.get(e.from);
    const to = ids.get(e.to);
    if (!from || !to) continue;
    const pair = [from, to].sort().join(' ');
    const before = joined.get(pair) ?? 0;
    joined.set(pair, before + 1);
    const sides = from === to ? { from: 'right' as const, to: 'top' as const } : sidesFor(rects.get(e.from)!, rects.get(e.to)!, before);
    const edge: CanvasEdge = { id: newId(canvas, opts.random), fromNode: from, fromSide: sides.from, toNode: to, toSide: sides.to };
    const type = e.type ?? 'arrow_point';
    if (type.startsWith('double_')) edge.fromEnd = 'arrow';
    if (type === 'arrow_open') edge.toEnd = 'none';
    const label = plainLabel(e.label ?? '');
    if (label) edge.label = label;
    // the line: Mermaid's dotted link (-.->) is drawn dashed; `linkStyle` can set colour, width and dashes
    const color = styleColor(e.styles, 'stroke');
    if (color) edge.color = color;
    const dash = styleValue(e.styles, 'stroke-dasharray');
    if (e.stroke === 'dotted' || (dash && !/^(none|0)$/i.test(dash))) edge.lineStyle = 'dashed';
    const width = parseFloat(styleValue(e.styles, 'stroke-width') ?? '');
    const lineWidth = Number.isFinite(width) && width > 0 ? Math.min(12, Math.round(width * 2) / 2) : e.stroke === 'thick' ? THICK : null;
    if (lineWidth !== null && lineWidth !== DEFAULT_LINE_WIDTH) edge.lineWidth = lineWidth;
    canvas.edges.push(edge);
  }
  return canvas;
}
