import { describe, expect, it } from 'vitest';
import { type GroupNode, type TextNode, canvasFromFlowchart, parseCanvas, plainLabel, serializeCanvas } from '../src';

const chart = {
  nodes: [
    { id: 'A', text: 'Start', shape: 'stadium', box: { x: 100, y: 10, width: 80, height: 40 } },
    { id: 'B', text: 'Is it<br/>ready?', shape: 'diamond', box: { x: 90, y: 100, width: 100, height: 100 } },
    { id: 'C', text: 'Ship &amp; tell', shape: 'square', styles: ['fill:#f9f', 'stroke:#333333'], box: { x: 300, y: 130, width: 90, height: 40 } },
    { id: 'D', text: 'o', shape: 'circle', box: { x: 0, y: 300, width: 20, height: 20 } },
  ],
  edges: [
    { from: 'A', to: 'B', type: 'arrow_point' },
    { from: 'B', to: 'C', label: 'yes', type: 'arrow_point' },
    { from: 'B', to: 'D', type: 'arrow_open', stroke: 'normal' },
    { from: 'C', to: 'D', type: 'double_arrow_point' },
    { from: 'A', to: 'D', stroke: 'invisible' },
    { from: 'A', to: 'nowhere' },
    { from: 'A', to: 'G' },
  ],
  groups: [{ id: 'G', title: 'Release', box: { x: 280, y: 90, width: 140, height: 120 } }],
};

describe('a flowchart as a canvas', () => {
  const canvas = canvasFromFlowchart(chart, { scale: 2 });
  const text = (t: string): TextNode => canvas.nodes.find((n) => n.type === 'text' && n.text === t) as TextNode;

  it('makes a card per node with its label and shape, and a group per subgraph, drawn behind', () => {
    expect(canvas.nodes.map((n) => n.type)).toEqual(['group', 'text', 'text', 'text', 'text']);
    expect((canvas.nodes[0] as GroupNode).label).toBe('Release');
    expect(text('Start').shape).toBe('pill');
    expect(text('Is it\nready?').shape).toBe('diamond');
    expect(text('Ship & tell').shape).toBe('rectangle');
    expect(text('o').shape).toBe('ellipse');
  });

  it('keeps the layout, moved to the origin and scaled', () => {
    expect(text('Start')).toMatchObject({ x: 200, y: 0, width: 160, height: 80 });
    expect(canvas.nodes[0]).toMatchObject({ x: 560, y: 160, width: 280, height: 240 });
  });

  it('makes a tiny node big enough to hold, about its centre', () => {
    // 20×20 at (0,300) → centre (20, 600) at scale 2; at least 60×40
    expect(text('o')).toMatchObject({ x: -10, y: 580, width: 60, height: 40 });
  });

  it('takes colours from inline styles', () => {
    expect(text('Ship & tell')).toMatchObject({ fill: '#ff99ff', color: '#333333' });
  });

  it('joins nodes facing each other, with the arrow heads and labels of the links', () => {
    const [ab, bc, bd, cd, ag] = canvas.edges;
    expect(canvas.edges).toHaveLength(5); // the invisible link and the one to an unknown node are left out
    expect(ab).toMatchObject({ fromNode: text('Start').id, toNode: text('Is it\nready?').id, fromSide: 'bottom', toSide: 'top' });
    expect(ab!.toEnd).toBeUndefined();
    expect(bc).toMatchObject({ label: 'yes', fromSide: 'right', toSide: 'left' });
    expect(bd).toMatchObject({ toEnd: 'none' });
    expect(cd).toMatchObject({ fromEnd: 'arrow' });
    expect(ag).toMatchObject({ toNode: canvas.nodes[0]!.id }); // a link to a subgraph goes to its group
  });

  it('is a canvas that reads back', () => {
    const back = parseCanvas(serializeCanvas(canvas));
    expect(back.ok && back.canvas.nodes.length).toBe(5);
    expect(new Set([...canvas.nodes, ...canvas.edges].map((x) => x.id)).size).toBe(10);
  });
});

describe('labels', () => {
  it('turns HTML and Mermaid escapes into plain text', () => {
    expect(plainLabel('<b>Bold</b> &lt;x&gt;')).toBe('Bold <x>');
    expect(plainLabel('A #quot;quote#quot; #9829;')).toBe('A "quote" ♥');
    expect(plainLabel('one<br>two<BR />three')).toBe('one\ntwo\nthree');
  });
});

describe('the lines of links', () => {
  const box = (x: number, y: number) => ({ x, y, width: 80, height: 40 });
  const two = { nodes: [{ id: 'A', text: 'A', box: box(0, 0) }, { id: 'B', text: 'B', box: box(0, 200) }], groups: [] };

  it('draws a dotted link dashed and a thick one thicker; linkStyle sets colour, width and dashes', () => {
    const c = canvasFromFlowchart({
      ...two,
      edges: [
        { from: 'A', to: 'B', stroke: 'dotted' },
        { from: 'A', to: 'B', stroke: 'thick' },
        { from: 'A', to: 'B', styles: ['stroke:#f00', 'stroke-width:3px', 'stroke-dasharray: 5 5'] },
        { from: 'A', to: 'B', stroke: 'normal' },
      ],
    });
    const [dotted, thick, styled, plain] = c.edges;
    expect(dotted).toMatchObject({ lineStyle: 'dashed' });
    expect(dotted!.lineWidth).toBeUndefined();
    expect(thick).toMatchObject({ lineWidth: 4 });
    expect(thick!.lineStyle).toBeUndefined();
    expect(styled).toMatchObject({ color: '#ff0000', lineWidth: 3, lineStyle: 'dashed' });
    expect(plain!.lineStyle).toBeUndefined();
    expect(plain!.lineWidth).toBeUndefined();
  });

  it('sends a second arrow between the same two nodes round another side, so they do not lie on top of each other', () => {
    const c = canvasFromFlowchart({ ...two, edges: [{ from: 'A', to: 'B' }, { from: 'B', to: 'A' }, { from: 'A', to: 'B' }] });
    expect(c.edges.map((e) => [e.fromSide, e.toSide])).toEqual([['bottom', 'top'], ['right', 'right'], ['left', 'left']]);
    const side = canvasFromFlowchart({ nodes: [{ id: 'A', text: 'A', box: box(0, 0) }, { id: 'B', text: 'B', box: box(300, 0) }], groups: [], edges: [{ from: 'A', to: 'B' }, { from: 'B', to: 'A' }] });
    expect(side.edges.map((e) => [e.fromSide, e.toSide])).toEqual([['right', 'left'], ['bottom', 'bottom']]);
  });

  it('takes the last value given, so a node’s own style wins over its class', () => {
    const c = canvasFromFlowchart({ nodes: [{ id: 'A', text: 'A', styles: ['fill:#111111,stroke:#222222', 'fill:#333'], box: box(0, 0) }], edges: [], groups: [] });
    expect(c.nodes[0]).toMatchObject({ fill: '#333333', color: '#222222' });
  });
});

describe('arrow lines', () => {
  it('read their style and width, with defaults and limits', async () => {
    const { lineStyleOf, lineWidthOf } = await import('../src');
    expect(lineStyleOf({})).toBe('solid');
    expect(lineStyleOf({ lineStyle: 'dotted' })).toBe('dotted');
    expect(lineStyleOf({ lineStyle: 'wavy' })).toBe('solid');
    expect(lineWidthOf({})).toBe(2);
    expect(lineWidthOf({ lineWidth: 40 })).toBe(12);
    expect(lineWidthOf({ lineWidth: 'x' })).toBe(2);
  });
});
