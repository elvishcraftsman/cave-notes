import { describe, expect, it } from 'vitest';
import * as C from '../src';

const seq = () => {
  let n = 0;
  return () => ((n++ * 7919) % 1000) / 1000;
};
const base = (): C.Canvas => ({
  nodes: [
    { id: 'g', type: 'group', x: 0, y: 0, width: 500, height: 400, label: 'G' },
    { id: 'a', type: 'text', text: 'a', x: 20, y: 20, width: 100, height: 60 },
    { id: 'b', type: 'text', text: 'b', x: 300, y: 20, width: 100, height: 60 },
    { id: 'out', type: 'text', text: 'o', x: 700, y: 20, width: 100, height: 60 },
  ],
  edges: [{ id: 'e1', fromNode: 'a', toNode: 'b' }, { id: 'e2', fromNode: 'a', toNode: 'out' }],
});

describe('adding', () => {
  it('on a grid, a new card has all four sides on the grid', () => {
    const { canvas } = C.addTextNode(C.emptyCanvas(), { x: 7, y: 5 }, '', { grid: 24, random: seq() });
    const n = canvas.nodes[0]!;
    for (const v of [n.x, n.y, n.width, n.height]) expect(Math.abs(v % 24)).toBe(0);
  });

  it('a shape is a note card with that shape', () => {
    const { canvas } = C.addShapeNode(C.emptyCanvas(), { x: 0, y: 0 }, 'triangle', { width: 144, height: 120 }, { random: seq() });
    expect(canvas.nodes[0]).toMatchObject({ type: 'text', text: '', shape: 'triangle', width: 144, height: 120, x: -72, y: -60 });
    const r = C.addShapeNode(C.emptyCanvas(), { x: 0, y: 0 }, 'rounded', { width: 100, height: 100 }, { random: seq() });
    expect(r.canvas.nodes[0]!.shape).toBeUndefined();
  });

  it('copying takes a group with what is in it and the arrows between them; pasting gives new ids', () => {
    const c: C.Canvas = {
      nodes: [
        { id: 'g', type: 'group', x: 0, y: 0, width: 300, height: 300 },
        { id: 'a', type: 'text', text: 'A', x: 10, y: 10, width: 50, height: 50 },
        { id: 'b', type: 'text', text: 'B', x: 100, y: 100, width: 50, height: 50 },
        { id: 'z', type: 'text', text: 'Z', x: 900, y: 900, width: 50, height: 50 },
      ],
      edges: [{ id: 'ab', fromNode: 'a', toNode: 'b' }, { id: 'az', fromNode: 'a', toNode: 'z' }],
    };
    const frag = C.copyFragment(c, ['g']);
    expect(frag.nodes.map((n) => n.id)).toEqual(['g', 'a', 'b']);
    expect(frag.edges.map((e) => e.id)).toEqual(['ab']);
    const back = C.parseFragment(JSON.stringify(frag))!;
    const r = C.pasteFragment(c, back, { at: { x: 1000, y: 1000 }, grid: 20, random: seq() });
    expect(r.ids).toHaveLength(4); // three cards and the arrow between two of them
    expect(r.canvas.nodes).toHaveLength(7);
    const g2 = r.canvas.nodes.find((n) => n.id === r.ids[0])!;
    expect(g2).toMatchObject({ x: 860, y: 860 });
    const e2 = r.canvas.edges[2]!;
    expect(r.ids).toContain(e2.fromNode);
    expect(r.ids).toContain(e2.toNode);
    expect(C.parseFragment('hello')).toBeNull();
  });

  it('a text node is centred on the point and can snap to a grid', () => {
    const { canvas, id } = C.addTextNode(C.emptyCanvas(), { x: 100, y: 100 }, 'hi', { random: seq() });
    expect(canvas.nodes[0]).toMatchObject({ id, type: 'text', text: 'hi', x: -25, y: 75, width: 250, height: 50 });
    const g = C.addTextNode(C.emptyCanvas(), { x: 103, y: 97 }, '', { grid: 20, random: seq() });
    expect(g.canvas.nodes[0]).toMatchObject({ x: -20, y: 60 });
  });

  it('file and link nodes carry their target', () => {
    const f = C.addFileNode(C.emptyCanvas(), { x: 0, y: 0 }, 'A/B.md', { subpath: '#Intro', random: seq() });
    expect(f.canvas.nodes[0]).toMatchObject({ type: 'file', file: 'A/B.md', subpath: '#Intro' });
    const l = C.addLinkNode(C.emptyCanvas(), { x: 0, y: 0 }, 'https://x.org', { random: seq() });
    expect(l.canvas.nodes[0]).toMatchObject({ type: 'link', url: 'https://x.org' });
  });

  it('a group made around nodes fits them with a margin and is drawn beneath them', () => {
    const { canvas, id } = C.addGroup(base(), { x: 0, y: 0 }, { around: ['b', 'out'], label: 'New', random: seq() });
    const g = canvas.nodes.find((n) => n.id === id)!;
    expect(g).toMatchObject({ type: 'group', label: 'New', x: 280, y: 0, width: 540, height: 100 });
    expect(canvas.nodes.findIndex((n) => n.id === id)).toBeLessThan(canvas.nodes.findIndex((n) => n.id === 'b'));
  });

  it('an edge picks facing sides, a node cannot be joined to itself, and a second arrow the same way is allowed', () => {
    const one = C.addEdge(base(), 'b', 'a', { random: seq() });
    expect(one.canvas.edges.at(-1)).toMatchObject({ fromNode: 'b', fromSide: 'left', toNode: 'a', toSide: 'right', toEnd: 'arrow' });
    expect(C.addEdge(base(), 'a', 'a').id).toBeNull();
    expect(C.addEdge(base(), 'a', 'b', { random: seq() }).id).not.toBeNull(); // beside e1, which already joins them
    expect(C.addEdge(base(), 'a', 'nope').id).toBeNull();
    expect(C.addEdge(base(), 'a', 'b', { fromSide: 'bottom', toSide: 'bottom', random: seq() }).id).not.toBeNull();
  });
});

describe('changing', () => {
  it('moving a group moves what is in it, and not what is outside', () => {
    const c = C.moveNodes(base(), ['g'], 10, 5);
    expect(c.nodes.map((n) => [n.id, n.x, n.y])).toEqual([['g', 10, 5], ['a', 30, 25], ['b', 310, 25], ['out', 700, 20]]);
  });

  it('moving does not change the canvas it was given', () => {
    const before = base();
    const copy = JSON.stringify(before);
    C.moveNodes(before, ['a'], 1, 1);
    expect(JSON.stringify(before)).toBe(copy);
  });

  it('resizing keeps a minimum size', () => {
    expect(C.resizeNode(base(), 'a', { x: 20, y: 20, width: 5, height: 3 }).nodes[1]).toMatchObject({ width: 5, height: 3 });
    const c = C.resizeNode(base(), 'a', { x: 20, y: 20, width: 0, height: -4 });
    expect(c.nodes[1]).toMatchObject({ width: C.MIN_SIZE, height: C.MIN_SIZE });
  });

  it('updating sets a field, and undefined removes it', () => {
    let c = C.updateNode(base(), 'a', { color: '4', text: 'new' });
    expect(c.nodes[1]).toMatchObject({ color: '4', text: 'new' });
    c = C.updateNode(c, 'a', { color: undefined });
    expect('color' in c.nodes[1]!).toBe(false);
    c = C.updateEdge(c, 'e1', { label: 'x', color: '2' });
    expect(c.edges[0]).toMatchObject({ label: 'x', color: '2' });
    expect('label' in C.updateEdge(c, 'e1', { label: undefined }).edges[0]!).toBe(false);
  });

  it('removing a node removes its edges', () => {
    const c = C.removeNodes(base(), ['b']);
    expect(c.nodes.map((n) => n.id)).toEqual(['g', 'a', 'out']);
    expect(c.edges.map((e) => e.id)).toEqual(['e2']);
    expect(C.removeEdges(base(), ['e1']).edges.map((e) => e.id)).toEqual(['e2']);
  });

  it('front and back reorder the drawing order', () => {
    expect(C.bringToFront(base(), ['a']).nodes.map((n) => n.id)).toEqual(['g', 'b', 'out', 'a']);
    expect(C.sendToBack(base(), ['out']).nodes.map((n) => n.id)).toEqual(['out', 'g', 'a', 'b']);
  });

  it('duplicating copies nodes and the edges between them, with new ids', () => {
    const { canvas, ids } = C.duplicateNodes(base(), ['a', 'b'], 40, 40, seq());
    expect(ids).toHaveLength(3); // two cards and the arrow between them
    expect(canvas.nodes).toHaveLength(6);
    const copies = canvas.nodes.filter((n) => ids.includes(n.id));
    expect(copies.map((n) => [n.x, n.y])).toEqual([[60, 60], [340, 60]]);
    const newEdges = canvas.edges.filter((e) => !['e1', 'e2'].includes(e.id));
    expect(newEdges).toHaveLength(1); // a→b is copied, a→out leaves the selection
    expect(newEdges[0]).toMatchObject({ fromNode: ids[0], toNode: ids[1] });
    expect(new Set(canvas.nodes.map((n) => n.id)).size).toBe(6);
  });

  it('aligns nodes', () => {
    const left = C.alignNodes(base(), ['a', 'b', 'out'], 'left');
    expect(left.nodes.filter((n) => n.type === 'text').map((n) => n.x)).toEqual([20, 20, 20]);
    const right = C.alignNodes(base(), ['a', 'out'], 'right');
    expect(right.nodes.find((n) => n.id === 'a')!.x).toBe(700);
    const one = base();
    expect(C.alignNodes(one, ['a'], 'left')).toBe(one); // one node: nothing to do
  });
});

describe('geometry', () => {
  it('bounds, anchors and facing sides', () => {
    const c = base();
    expect(C.boundsOf(c.nodes)).toEqual({ x: 0, y: 0, width: 800, height: 400 });
    expect(C.boundsOf([])).toBeNull();
    expect(C.anchor({ x: 0, y: 0, width: 100, height: 50 }, 'right')).toEqual({ x: 100, y: 25 });
    expect(C.anchor({ x: 0, y: 0, width: 100, height: 50 }, 'top')).toEqual({ x: 50, y: 0 });
    expect(C.sidesBetween({ x: 0, y: 0, width: 10, height: 10 }, { x: 100, y: 5, width: 10, height: 10 })).toEqual({ from: 'right', to: 'left' });
    expect(C.sidesBetween({ x: 0, y: 100, width: 10, height: 10 }, { x: 5, y: 0, width: 10, height: 10 })).toEqual({ from: 'top', to: 'bottom' });
  });

  it('an edge curve leaves and enters at right angles and has a middle', () => {
    const g = C.edgeGeometry({ x: 0, y: 0, width: 100, height: 100 }, 'right', { x: 300, y: 0, width: 100, height: 100 }, 'left');
    expect(g.from).toMatchObject({ x: 100, y: 50, side: 'right' });
    expect(g.to).toMatchObject({ x: 300, y: 50, side: 'left' });
    expect(g.d).toBe('M 100 50 C 200 50, 200 50, 300 50');
    expect(g.mid).toEqual({ x: 200, y: 50 });
  });

  it('membership is wholly inside the group', () => {
    const c = base();
    c.nodes.push({ id: 'half', type: 'text', text: '', x: 450, y: 20, width: 100, height: 60 });
    expect(C.membersOf(c, 'g').map((n) => n.id)).toEqual(['a', 'b']);
    expect(C.membersOf(c, 'a')).toEqual([]);
  });

  it('arrows on the same path are drawn side by side; arrows to different places share a point unless set apart', () => {
    const card = (id: string, x: number, y: number): C.CanvasNode => ({ id, type: 'text', text: '', x, y, width: 100, height: 100 });
    const c: C.Canvas = {
      nodes: [card('a', 0, 0), card('b', 300, 0), card('c', 300, 300)],
      edges: [
        { id: 'ab1', fromNode: 'a', fromSide: 'right', toNode: 'b', toSide: 'left' },
        { id: 'ab2', fromNode: 'a', fromSide: 'right', toNode: 'b', toSide: 'left' },
        { id: 'ba', fromNode: 'b', fromSide: 'left', toNode: 'a', toSide: 'right' },
      ],
    };
    let L = C.layoutEdges(c);
    const ys = ['ab1', 'ab2'].map((id) => L.get(id)!.from.y);
    expect(ys).toEqual([36, 50]); // three arrows on one path: 14 apart, around the middle (50)
    expect(L.get('ba')!.to.y).toBe(64);
    for (const id of ['ab1', 'ab2']) expect(L.get(id)!.to.y).toBe(L.get(id)!.from.y); // parallel, not crossing

    const fan: C.Canvas = { nodes: c.nodes, edges: [{ id: 'ab', fromNode: 'a', fromSide: 'right', toNode: 'b', toSide: 'left' }, { id: 'ac', fromNode: 'a', fromSide: 'right', toNode: 'c', toSide: 'left' }] };
    L = C.layoutEdges(fan);
    expect(L.get('ab')!.from).toEqual(L.get('ac')!.from); // they share the point they leave from
    const apart = C.updateEdge(fan, 'ac', { separateEnds: true });
    L = C.layoutEdges(apart);
    expect(L.get('ab')!.from.y).toBe(43); // the one going higher is higher
    expect(L.get('ac')!.from.y).toBe(57);
  });

  it('an arrow copied on its own keeps its shape, with free ends where its cards were', () => {
    const c: C.Canvas = { nodes: [{ id: 'a', type: 'text', text: '', x: 0, y: 0, width: 100, height: 100 }, { id: 'b', type: 'text', text: '', x: 300, y: 0, width: 100, height: 100 }], edges: [{ id: 'e', fromNode: 'a', fromSide: 'right', toNode: 'b', toSide: 'left' }] };
    const frag = C.copyFragment(c, ['e']);
    expect(frag.nodes).toEqual([]);
    expect(frag.edges[0]).toMatchObject({ fromX: 100, fromY: 50, toX: 300, toY: 50 });
    expect(frag.edges[0]!.fromNode).toBeUndefined();
    const r = C.pasteFragment(c, C.parseFragment(JSON.stringify(frag))!, { offset: 30, random: seq() });
    expect(r.ids).toHaveLength(1);
    expect(r.canvas.edges[1]).toMatchObject({ id: r.ids[0], fromX: 130, fromY: 80, toX: 330, toY: 80 });
  });

  it('pasted with no place, out of sight of the view (copied far off, or from another canvas): in the middle of the view', () => {
    const frag = { nodes: [{ id: 'a', type: 'text' as const, text: '', x: 5000, y: 4000, width: 100, height: 60 }], edges: [] };
    const empty: C.Canvas = { nodes: [], edges: [] };
    const view = { x: -400, y: -300, width: 800, height: 600 };
    const r = C.pasteFragment(empty, frag, { offset: 30, view, random: seq() });
    expect(r.canvas.nodes[0]).toMatchObject({ x: -50, y: -30 });
    // pasted again: a step along from there
    const r2 = C.pasteFragment(r.canvas, frag, { offset: 60, view, random: seq() });
    expect(r2.canvas.nodes[1]).toMatchObject({ x: -20, y: 0 });
    // in sight: a step along from the originals, as before
    const near = C.pasteFragment(empty, { nodes: [{ ...frag.nodes[0]!, x: 0, y: 0 }], edges: [] }, { offset: 30, view, random: seq() });
    expect(near.canvas.nodes[0]).toMatchObject({ x: 30, y: 30 });
  });

  it('a free arrow moves, and its ends can be put on a card and taken off again', () => {
    const c: C.Canvas = { nodes: [{ id: 'a', type: 'text', text: '', x: 0, y: 0, width: 100, height: 100 }], edges: [] };
    const r = C.addFreeEdge(c, { x: 200, y: 0 }, { x: 300, y: 0 }, { random: seq() });
    const moved = C.moveEdges(r.canvas, [r.id], 10, 5);
    expect(moved.edges[0]).toMatchObject({ fromX: 210, fromY: 5, toX: 310, toY: 5 });
    const on = C.reconnectEdge(moved, r.id, 'from', 'a', 'right');
    expect(on.edges[0]).toMatchObject({ fromNode: 'a', fromSide: 'right' });
    expect(on.edges[0]!.fromX).toBeUndefined();
    expect(C.edgeGeometryOf(on, on.edges[0]!)!.from).toMatchObject({ x: 100, y: 50, side: 'right' });
    const off = C.detachEnd(on, r.id, 'from', { x: 0, y: 300 });
    expect(off.edges[0]).toMatchObject({ fromX: 0, fromY: 300 });
    expect(off.edges[0]!.fromNode).toBeUndefined();
  });

  it('a new group holds nothing it happens to cover, until it is moved or resized', () => {
    const c: C.Canvas = { nodes: [{ id: 'a', type: 'text', text: '', x: 0, y: 0, width: 50, height: 50 }], edges: [] };
    const r = C.addGroup(c, { x: 25, y: 25 }, { random: seq() });
    const g = C.nodeById(r.canvas, r.id)!;
    expect(g.notMembers).toEqual(['a']);
    expect(r.canvas.nodes[0]!.id).toBe(r.id); // drawn beneath what it covers
    expect(C.membersOf(r.canvas, r.id)).toEqual([]);
    // moving the group leaves the card behind, and then the group takes what it covers
    const moved = C.settleGroups(r.canvas, C.moveNodes(r.canvas, [r.id], 10, 0));
    expect(C.nodeById(moved, 'a')).toMatchObject({ x: 0 });
    expect(C.nodeById(moved, r.id)!.notMembers).toBeUndefined();
    expect(C.membersOf(moved, r.id).map((n) => n.id)).toEqual(['a']);
  });

  it('a card moved into a group is held by it; one moved out is not', () => {
    const c: C.Canvas = { nodes: [{ id: 'a', type: 'text', text: '', x: 0, y: 0, width: 50, height: 50 }, { id: 'b', type: 'text', text: '', x: 10, y: 10, width: 20, height: 20 }], edges: [] };
    const r = C.addGroup(c, { x: 25, y: 25 }, { random: seq() });
    const inner = C.settleGroups(r.canvas, C.moveNodes(r.canvas, ['a'], 5, 5));
    expect(C.membersOf(inner, r.id).map((n) => n.id)).toEqual(['a']);
    expect(C.nodeById(inner, r.id)!.notMembers).toEqual(['b']);
    const out = C.settleGroups(inner, C.moveNodes(inner, ['a'], 1000, 0));
    expect(C.membersOf(out, r.id)).toEqual([]);
  });

  it('grouping a selection holds only the selection, and a pasted group only its own copies', () => {
    const c: C.Canvas = { nodes: [{ id: 'a', type: 'text', text: '', x: 0, y: 0, width: 50, height: 50 }, { id: 'b', type: 'text', text: '', x: 300, y: 0, width: 50, height: 50 }, { id: 'mid', type: 'text', text: '', x: 150, y: 0, width: 50, height: 50 }], edges: [] };
    const r = C.addGroup(c, { x: 0, y: 0 }, { around: ['a', 'b'], random: seq() });
    expect(C.membersOf(r.canvas, r.id).map((n) => n.id).sort()).toEqual(['a', 'b']);
    const p = C.pasteFragment(r.canvas, C.copyFragment(r.canvas, [r.id]), { at: { x: 175, y: 25 }, random: seq() });
    const g2 = p.ids[0]!;
    expect(C.membersOf(p.canvas, g2).map((n) => n.id).sort()).toEqual(p.ids.slice(1).sort());
  });

  it('colours: presets, hex and nonsense', () => {
    expect(C.cssColor('1')).toBe('#fb464c');
    expect(C.cssColor('#abc')).toBe('#abc');
    expect(C.cssColor('#12345678')).toBeNull();
    expect(C.cssColor('red')).toBeNull();
    expect(C.cssColor(undefined)).toBeNull();
  });

  it('zoom keeps the point under the pointer still, and fit shows everything', () => {
    const v = C.zoomAt({ x: 0, y: 0, zoom: 1 }, 2, { x: 100, y: 100 });
    expect(v).toEqual({ x: -100, y: -100, zoom: 2 });
    expect(C.toCanvasPoint(v, { x: 100, y: 100 })).toEqual({ x: 100, y: 100 });
    expect(C.zoomAt({ x: 0, y: 0, zoom: 3.9 }, 10, { x: 0, y: 0 }).zoom).toBe(C.MAX_ZOOM);
    const fit = C.fitViewport({ x: 0, y: 0, width: 2000, height: 1000 }, { width: 1000, height: 500 }, 0);
    expect(fit.zoom).toBe(0.5);
    expect(C.toScreenPoint(fit, { x: 1000, y: 500 })).toEqual({ x: 500, y: 250 });
    expect(C.fitViewport(null, { width: 800, height: 600 })).toEqual({ x: 400, y: 300, zoom: 1 });
  });
});

describe('reconnecting an edge', () => {
  it('moves one end and keeps the other', () => {
    const c = C.reconnectEdge(base(), 'e1', 'to', 'out', 'top');
    expect(c.edges[0]).toMatchObject({ fromNode: 'a', toNode: 'out', toSide: 'top' });
    const f = C.reconnectEdge(base(), 'e1', 'from', 'out', 'left');
    expect(f.edges[0]).toMatchObject({ fromNode: 'out', fromSide: 'left', toNode: 'b' });
  });
  it('refuses to join a node to itself, to a node that is not there, or to say what is already so', () => {
    const c = base();
    expect(C.reconnectEdge(c, 'e1', 'to', 'a', 'top')).toBe(c);
    expect(C.reconnectEdge(c, 'e1', 'to', 'nope', 'top')).toBe(c);
    expect(C.reconnectEdge(c, 'nope', 'to', 'b', 'top')).toBe(c);
    const r = C.reconnectEdge(c, 'e1', 'to', 'out', 'top');
    expect(C.reconnectEdge(r, 'e1', 'to', 'out', 'top')).toBe(r);
  });
  it('a picture card starts bigger than a page card, and a card is expanded from a height', () => {
    expect(C.addFileNode(C.emptyCanvas(), { x: 0, y: 0 }, 'a/b.md').canvas.nodes[0]).toMatchObject({ width: 260, height: 72 });
    expect(C.addFileNode(C.emptyCanvas(), { x: 0, y: 0 }, 'a/b.PNG').canvas.nodes[0]).toMatchObject({ width: 320, height: 220 });
    expect(C.isExpanded({ height: 139 })).toBe(false);
    expect(C.isExpanded({ height: 140 })).toBe(true);
  });
});

describe('looks, arrowheads and the list of objects', () => {
  const { cycleArrows, arrowEnds, objectTree, describeNode, distributeNodes, shapeOf, borderStyleOf } = C;
  type Canvas = C.Canvas;
  const base = (): Canvas => ({
    nodes: [
      { id: 'g', type: 'group', x: 0, y: 0, width: 500, height: 300, label: 'Box' },
      { id: 'in', type: 'text', text: '# Inside\nmore', x: 20, y: 20, width: 100, height: 60 },
      { id: 'out', type: 'text', text: '', x: 700, y: 0, width: 100, height: 60 },
    ],
    edges: [{ id: 'e', fromNode: 'in', toNode: 'out' }],
  });

  it('cycles the arrowheads: far end, near end, both, neither', () => {
    let c = base();
    const seen: Array<[boolean, boolean]> = [];
    for (let i = 0; i < 5; i++) {
      c = cycleArrows(c, ['e']);
      const a = arrowEnds(c.edges[0]!);
      seen.push([a.from, a.to]);
    }
    expect(seen).toEqual([[true, false], [true, true], [false, false], [false, true], [true, false]]);
  });

  it('lists a group with what is inside it beneath', () => {
    const tree = objectTree(base()).map((r) => `${r.depth}:${r.node.id}`);
    expect(tree).toEqual(['0:g', '1:in', '0:out']);
  });

  it('two groups of the same size do not hide each other', () => {
    const c: Canvas = { nodes: [{ id: 'a', type: 'group', x: 0, y: 0, width: 100, height: 100 }, { id: 'b', type: 'group', x: 0, y: 0, width: 100, height: 100 }], edges: [] };
    expect(objectTree(c).map((r) => r.node.id).sort()).toEqual(['a', 'b']);
  });

  it('names nodes for the list', () => {
    const c = base();
    expect(describeNode(c.nodes[1]!)).toBe('Inside');
    expect(describeNode(c.nodes[2]!)).toBe('(empty note)');
    expect(describeNode(c.nodes[0]!)).toBe('Box');
  });

  it('spaces three nodes evenly and keeps the outer two', () => {
    const c: Canvas = { nodes: [0, 10, 300].map((x, i) => ({ id: `n${i}`, type: 'text' as const, text: '', x, y: 0, width: 100, height: 50 })), edges: [] };
    const out = distributeNodes(c, ['n0', 'n1', 'n2'], 'horizontal');
    expect(out.nodes.map((n) => n.x)).toEqual([0, 150, 300]);
  });

  it('reads shapes and border styles, ignoring what it does not know', () => {
    expect(shapeOf({ shape: 'diamond' })).toBe('diamond');
    expect(shapeOf({ shape: 'star' })).toBe('star');
    expect(shapeOf({ shape: 'blob' })).toBe('rounded');
    expect(borderStyleOf({ borderStyle: 'dotted' })).toBe('dotted');
    expect(borderStyleOf({})).toBeNull();
  });
});

describe('straightLanding', () => {
  const a = { x: 0, y: 0, width: 200, height: 100 };
  it('keeps the middle when the line from it already reaches the other card level', () => {
    expect(C.straightLanding(a, 'right', { x: 400, y: -20, width: 200, height: 300 })).toEqual({ fromPos: null, toSide: 'left', toPos: 0.2333, straight: true });
  });
  it('lands on the facing side above or below, upright where they overlap', () => {
    const r = C.straightLanding(a, 'bottom', { x: 150, y: 300, width: 200, height: 80 });
    expect(r.toSide).toBe('top');
    expect(C.anchorAt(a, 'bottom', r.fromPos).x).toBe(C.anchorAt({ x: 150, y: 300, width: 200, height: 80 }, 'top', r.toPos).x);
  });
  it('without an overlap, goes to the nearest point of the side facing the way it leaves', () => {
    // leaving to the right for a card further right and lower: its left side, near the top
    expect(C.straightLanding(a, 'right', { x: 400, y: 300, width: 200, height: 100 })).toEqual({ fromPos: null, toSide: 'left', toPos: 0.12, straight: false });
  });
  it('an end at a place along its side is drawn there, and does not share the middle', () => {
    const canvas = { nodes: [{ id: 'a', type: 'text' as const, text: '', ...a }, { id: 'b', type: 'text' as const, text: '', x: 400, y: 0, width: 200, height: 100 }], edges: [{ id: 'e', fromNode: 'a', fromSide: 'right' as const, toNode: 'b', toSide: 'left' as const, fromPos: 0.25, toPos: 0.25 }] };
    const g = C.layoutEdges(canvas).get('e')!;
    expect(g.from).toMatchObject({ x: 200, y: 25 });
    expect(g.to).toMatchObject({ x: 400, y: 25 });
  });
});

describe('stepOrder', () => {
  const card = (id: string): C.CanvasNode => ({ id, type: 'text', text: id, x: 0, y: 0, width: 10, height: 10 });
  const group = (id: string): C.CanvasNode => ({ id, type: 'group', x: 0, y: 0, width: 50, height: 50 });
  const ids = (c: C.Canvas): string => c.nodes.map((n) => n.id).join('');
  const canvas: C.Canvas = { nodes: [card('a'), group('G'), card('b'), card('c'), card('d')], edges: [] };
  it('brings a card forward one step, past the next card (groups are not counted)', () => {
    expect(ids(C.stepOrder(canvas, ['a'], 1))).toBe('Gbacd');
    expect(ids(C.stepOrder(canvas, ['c'], 1))).toBe('aGbdc');
  });
  it('sends a card backward one step', () => {
    expect(ids(C.stepOrder(canvas, ['c'], -1))).toBe('aGcbd');
  });
  it('moves several together without their passing each other, and leaves the front card where it is', () => {
    expect(ids(C.stepOrder(canvas, ['b', 'c'], 1))).toBe('aGdbc');
    expect(C.stepOrder(canvas, ['d'], 1)).toBe(canvas);
  });
});

describe('reorderEnd', () => {
  // two arrows leave a's right side for b (above) and c (below), each at a point of its own
  const base = (): C.Canvas => ({
    nodes: [
      { id: 'a', type: 'text', text: '', x: 0, y: 0, width: 100, height: 100 },
      { id: 'b', type: 'text', text: '', x: 300, y: -200, width: 100, height: 50 },
      { id: 'c', type: 'text', text: '', x: 300, y: 250, width: 100, height: 50 },
    ],
    edges: [
      { id: 'up', fromNode: 'a', fromSide: 'right', toNode: 'b', toSide: 'left', separateEnds: true },
      { id: 'down', fromNode: 'a', fromSide: 'right', toNode: 'c', toSide: 'left', separateEnds: true },
    ],
  });
  const y = (c: C.Canvas, id: string): number => C.layoutEdges(c).get(id)!.from.y;
  it('puts the arrows in the order of where they go, at first', () => {
    expect(y(base(), 'up')).toBeLessThan(y(base(), 'down'));
  });
  it('an end dragged past its neighbour along the side comes out on the other side of it, and stays there', () => {
    const moved = C.reorderEnd(base(), 'up', 'from', 90);
    expect(y(moved, 'up')).toBeGreaterThan(y(moved, 'down'));
    expect(moved.edges.find((e) => e.id === 'up')!.fromOrder).toBeTypeOf('number');
    // moving b further up does not undo it
    const later = { ...moved, nodes: moved.nodes.map((n) => (n.id === 'b' ? { ...n, y: -400 } : n)) };
    expect(y(later, 'up')).toBeGreaterThan(y(later, 'down'));
  });
  it('let go where it already was, nothing changes; taken to another card, the order is forgotten', () => {
    expect(C.reorderEnd(base(), 'up', 'from', 10)).toEqual(base());
    const moved = C.reorderEnd(base(), 'up', 'from', 90);
    expect(C.reconnectEdge(moved, 'up', 'from', 'c', 'top').edges.find((e) => e.id === 'up')!.fromOrder).toBeUndefined();
  });
  it('an end that shares its point with others is not moved alone', () => {
    const shared = { ...base(), edges: base().edges.map(({ separateEnds: _s, ...e }) => e) };
    expect(C.reorderEnd(shared, 'up', 'from', 90)).toBe(shared);
  });
});

describe('straight arrows', () => {
  const two = (bY: number): C.Canvas => ({
    nodes: [
      { id: 'a', type: 'text', text: '', x: 0, y: 0, width: 100, height: 100 },
      { id: 'b', type: 'text', text: '', x: 300, y: bY, width: 100, height: 100 },
    ],
    edges: [{ id: 'e', fromNode: 'a', fromSide: 'right', toNode: 'b', toSide: 'left', fromPos: 0.3, toPos: 0.3, straight: true }],
  });
  it('stays level when a card moves: the other end follows along its side', () => {
    const g = C.layoutEdges(two(10)).get('e')!; // b's end would be at 40; it comes up to a's, at 30
    expect(g.from.y).toBe(30);
    expect(g.to.y).toBe(30);
  });
  it('when the other end cannot reach, both go where the sides overlap', () => {
    const g = C.layoutEdges(two(60)).get('e')!; // b's side (kept 12 in from its corners) starts at 72
    expect(g.from.y).toBe(72);
    expect(g.to.y).toBe(72);
  });
  it('with no overlap left, it is drawn as it is', () => {
    const g = C.layoutEdges(two(300)).get('e')!;
    expect(g.from.y).not.toBe(g.to.y);
  });
  it('taken to another place by hand, it is no longer kept straight', () => {
    expect(C.reconnectEdge(two(20), 'e', 'to', 'b', 'top').edges[0]!.straight).toBeUndefined();
  });
});

describe('arrows in front and behind', () => {
  const c = (): C.Canvas => ({
    nodes: [{ id: 'a', type: 'text', text: '', x: 0, y: 0, width: 100, height: 100 }],
    edges: [{ id: 'e1', fromNode: 'a', toNode: 'a' }, { id: 'e2', fromNode: 'a', toNode: 'a' }],
  });
  const order = (x: C.Canvas): string => x.edges.map((e) => `${e.id}${C.isFront(e) ? '^' : ''}`).join(' ');
  it('Bring to Front puts an arrow over the cards, last; Send to Back beneath them, first', () => {
    const f = C.bringToFront(c(), ['e1']);
    expect(order(f)).toBe('e2 e1^');
    expect(order(C.sendToBack(f, ['e1']))).toBe('e1 e2');
  });
  it('Forward and Backward step past one arrow, and over the cards from the last one beneath them', () => {
    let x = C.stepOrder(c(), ['e1'], 1);
    expect(order(x)).toBe('e2 e1');
    x = C.stepOrder(x, ['e1'], 1);
    expect(order(x)).toBe('e2 e1^');
    x = C.stepOrder(x, ['e1'], -1);
    expect(order(x)).toBe('e2 e1');
    expect(C.stepOrder(c(), ['e1'], -1)).toEqual(c()); // first already
  });
});

describe('resizing a card with a straight arrow on it', () => {
  // a straight upright arrow from the middle of a's bottom to the middle of b's top
  const c = (): C.Canvas => ({
    nodes: [
      { id: 'a', type: 'text', text: '', x: 0, y: 0, width: 200, height: 100 },
      { id: 'b', type: 'text', text: '', x: 0, y: 300, width: 200, height: 100 },
    ],
    edges: [{ id: 'e', fromNode: 'a', fromSide: 'bottom', toNode: 'b', toSide: 'top', straight: true }],
  });
  it('keeps both ends where they were: the side slides under the end', () => {
    const r = C.resizeKeepingEnds(c(), 'a', { x: 0, y: 0, width: 300, height: 100 });
    const g = C.layoutEdges(r).get('e')!;
    expect(g.from.x).toBeCloseTo(100, 2);
    expect(g.to.x).toBeCloseTo(100, 2);
    expect(r.edges[0]!.fromPos).toBeCloseTo(1 / 3, 3);
  });
  it('an end the side no longer reaches stays on it, near the corner', () => {
    const r = C.resizeKeepingEnds(c(), 'a', { x: 150, y: 0, width: 50, height: 100 });
    expect(C.layoutEdges(r).get('e')!.from.x).toBeGreaterThanOrEqual(150);
  });
});
