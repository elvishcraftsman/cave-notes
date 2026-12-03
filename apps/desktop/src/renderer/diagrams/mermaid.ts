import { type DiagramError, explainMermaidError } from './mermaidErrors';
import { diagramSources, type DiagramImage } from '@cave-notes/core-export';
import type { Flowchart, FlowchartEdge, FlowchartGroup, FlowchartNode } from '@cave-notes/ui-canvas';

/**
 * Mermaid diagrams (```mermaid blocks). Mermaid is big, so it is not in the app's script: it is a file of its own beside it
 * (`mermaid.min.js`, copied there by the build) that is loaded the first time a page has a diagram to draw.
 */

interface MermaidApi {
  initialize(config: Record<string, unknown>): void;
  render(id: string, text: string, container?: Element): Promise<{ svg: string; bindFunctions?: (el: Element) => void }>;
  parse(text: string, opts?: { suppressErrors?: boolean }): Promise<{ diagramType: string } | false>;
  mermaidAPI: { getDiagramFromText(text: string): Promise<{ type: string; db: unknown }> };
}

declare global {
  interface Window { mermaid?: MermaidApi }
}

let loading: Promise<MermaidApi> | null = null;

function load(): Promise<MermaidApi> {
  if (window.mermaid) return Promise.resolve(window.mermaid);
  loading ??= new Promise<MermaidApi>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'mermaid.min.js';
    s.async = true;
    s.onload = () => (window.mermaid ? resolve(window.mermaid) : reject(new Error('Mermaid did not start.')));
    s.onerror = () => {
      loading = null;
      reject(new Error('Mermaid could not be loaded.'));
    };
    document.head.append(s);
  });
  return loading;
}

const isDark = (): boolean => document.documentElement.dataset.theme !== 'light';

/** Mermaid's own font list: what a diagram drawn for an export uses, since a picture of it cannot load the app's fonts. */
const EXPORT_FONT = '"trebuchet ms", verdana, arial, sans-serif';

/**
 * Mermaid keeps one configuration and one set of scratch elements: diagrams are drawn one after another, never at once.
 * `screen` draws for the app (its theme and font); `export` draws for paper: light, and with labels as SVG text, not HTML,
 * so that the picture can be made into a PNG.
 */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(job: (m: MermaidApi) => Promise<T>, look: 'screen' | 'export' = 'screen'): Promise<T> {
  const run = queue.then(async () => {
    const m = await load();
    const forExport = look === 'export';
    m.initialize({
      startOnLoad: false,
      // no HTML from the page in labels, no scripts, no click handlers
      securityLevel: 'strict',
      theme: !forExport && isDark() ? 'dark' : 'default',
      fontFamily: forExport ? EXPORT_FONT : getComputedStyle(document.body).fontFamily || 'sans-serif',
      htmlLabels: !forExport,
      flowchart: { htmlLabels: !forExport },
    });
    return job(m);
  });
  queue = run.catch(() => undefined);
  return run;
}

let seq = 0;
const nextId = (): string => `cave-mermaid-${++seq}`;

/** Mermaid leaves a scratch element behind when a diagram fails; take it away so it does not show at the bottom of the window. */
function tidy(id: string): void {
  document.getElementById(id)?.remove();
  document.getElementById(`d${id}`)?.remove();
}

/** The message of an error Mermaid threw, without its long parser dump. */
/** What is wrong with a diagram, in a sentence (see mermaidErrors.ts). */
export function mermaidError(e: unknown, source = ''): string {
  return explainMermaidError(source, e).message;
}

/** The diagram as SVG text. Throws with Mermaid's message when the text is not a diagram it can draw. */
export function renderMermaid(source: string): Promise<string> {
  return serial(async (m) => {
    const id = nextId();
    try {
      return (await m.render(id, source)).svg;
    } finally {
      tidy(id);
    }
  });
}

/** A picture's natural size, from its viewBox (or its width and height). */
function naturalSize(svg: SVGSVGElement): { width: number; height: number } {
  const vb = svg.viewBox.baseVal;
  if (vb && vb.width > 0 && vb.height > 0) return { width: vb.width, height: vb.height };
  return { width: parseFloat(svg.getAttribute('width') ?? '') || 600, height: parseFloat(svg.getAttribute('height') ?? '') || 400 };
}

/** An SVG drawn onto a white canvas, as PNG base64; null when the browser will not let it be read back. */
async function toPng(svg: string, width: number, height: number): Promise<string | null> {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  // twice the size, for print, but not past what a canvas can hold
  const k = Math.min(2, 4000 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * k));
  canvas.height = Math.max(1, Math.round(height * k));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  try {
    return canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
  } catch {
    return null; // a label drawn as HTML marks the canvas as unreadable
  }
}

/** A diagram drawn for an export: SVG at its natural size, a PNG of it when one can be made, and the size. */
async function exportImage(source: string): Promise<DiagramImage> {
  const raw = await serial(async (m) => {
    const id = nextId();
    try {
      return (await m.render(id, source)).svg;
    } finally {
      tidy(id);
    }
  }, 'export');
  const doc = new DOMParser().parseFromString(raw, 'image/svg+xml');
  const el = doc.documentElement as unknown as SVGSVGElement;
  if (el.nodeName.toLowerCase() !== 'svg') throw new Error('Mermaid drew nothing.');
  // a picture of its own size, not one that stretches to its container
  const { width, height } = naturalSize(el);
  el.setAttribute('width', String(width));
  el.setAttribute('height', String(height));
  el.style.removeProperty('max-width');
  const svg = new XMLSerializer().serializeToString(el);
  const png = await toPng(svg, width, height).catch(() => null);
  return { svg, ...(png ? { png } : {}), width, height };
}

/** Diagrams drawn for exports, by their text: a page exported twice (or previewed, then exported) draws each once. */
const exported = new Map<string, Promise<DiagramImage | null>>();

/**
 * Every diagram of a page drawn for an export, by its text (see `parseDoc`'s `diagrams`). One Mermaid cannot read is left
 * out, so it is printed as its text.
 */
export async function exportDiagrams(markdown: string): Promise<Record<string, DiagramImage>> {
  const sources = diagramSources(markdown);
  const out: Record<string, DiagramImage> = {};
  for (const src of sources) {
    let p = exported.get(src);
    if (!p) {
      p = exportImage(src).catch(() => null);
      exported.set(src, p);
      // keep the last few dozen
      if (exported.size > 40) exported.delete(exported.keys().next().value!);
    }
    const image = await p;
    if (image) out[src] = image;
  }
  return out;
}

/** Is this a flowchart (`flowchart …` or `graph …`), the kind of diagram that can be made into a canvas? */
export function isFlowchart(source: string): boolean {
  for (const line of source.split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('%%')) continue;
    if (t === '---') return /^\s*---[\s\S]*?\n---\s*\n\s*(?:flowchart|graph)\b/.test(source); // front matter first
    return /^(?:flowchart|graph)\b/i.test(t);
  }
  return false;
}

interface FlowVertex { id: string; text?: string; type?: string; styles?: string[]; classes?: string[]; domId?: string }
interface FlowDb {
  getVertices(): Map<string, FlowVertex> | Record<string, FlowVertex>;
  getEdges(): Array<{ start: string; end: string; text?: string; type?: string; stroke?: string; style?: string[] }> & { defaultStyle?: string[] };
  getSubGraphs(): Array<{ id: string; title: string; nodes: string[] }>;
  getClasses?(): Map<string, { styles?: string[] }> | Record<string, { styles?: string[] }>;
}

/**
 * A flowchart and where Mermaid put each of its parts: the diagram is drawn off screen at its natural size, and every node's
 * and subgraph's box is read off the drawing.
 */
export function measureFlowchart(source: string): Promise<Flowchart> {
  return serial(async (m) => {
    const diagram = await m.mermaidAPI.getDiagramFromText(source);
    if (!/^flowchart/.test(diagram.type)) throw new Error('Only flowcharts can be made into a canvas.');
    const db = diagram.db as FlowDb;
    const vertexMap = db.getVertices();
    const vertices = vertexMap instanceof Map ? [...vertexMap.values()] : Object.values(vertexMap);
    const id = nextId();
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none';
    document.body.append(host);
    try {
      const { svg } = await m.render(id, source);
      host.innerHTML = svg;
      const el = host.querySelector('svg');
      if (!el) throw new Error('Mermaid drew nothing.');
      // at its natural size, so a pixel on screen is a unit of the drawing
      const vb = el.viewBox.baseVal;
      el.style.maxWidth = 'none';
      if (vb && vb.width) {
        el.setAttribute('width', String(vb.width));
        el.setAttribute('height', String(vb.height));
      }
      const origin = el.getBoundingClientRect();
      const boxOf = (e: Element): { x: number; y: number; width: number; height: number } => {
        const r = e.getBoundingClientRect();
        return { x: r.left - origin.left, y: r.top - origin.top, width: r.width, height: r.height };
      };
      // a node's element is `g.node` with data-id (Mermaid 11), or an id of the form `…flowchart-<id>-<n>`
      const nodeEls = [...el.querySelectorAll('g.node')];
      const elementOf = (vid: string): Element | undefined =>
        nodeEls.find((e) => e.getAttribute('data-id') === vid) ??
        nodeEls.find((e) => new RegExp(`(?:^|-)flowchart-${vid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-\\d+$`).test(e.id));
      // a node's styles: the `default` class, then its own classes (classDef, :::name), then `style A …`; the last one wins
      const classMap = db.getClasses?.() ?? new Map();
      const classStyles = (name: string): string[] => (classMap instanceof Map ? classMap.get(name) : classMap[name])?.styles ?? [];
      const nodes: FlowchartNode[] = [];
      for (const v of vertices) {
        const e = elementOf(v.id);
        if (!e) continue;
        const styles = [...classStyles('default'), ...(v.classes ?? []).filter((c) => c !== 'default').flatMap(classStyles), ...(v.styles ?? [])];
        nodes.push({ id: v.id, text: v.text ?? v.id, ...(v.type ? { shape: v.type } : {}), ...(styles.length ? { styles } : {}), box: boxOf(e) });
      }
      const clusters = [...el.querySelectorAll('g.cluster')];
      const groups: FlowchartGroup[] = [];
      for (const g of db.getSubGraphs()) {
        const e = clusters.find((c) => c.getAttribute('data-id') === g.id || c.id === g.id || c.id.endsWith(`-${g.id}`));
        const rect = e?.querySelector('rect') ?? e;
        if (rect) groups.push({ id: g.id, title: g.title, box: boxOf(rect) });
      }
      // a link's styles: `linkStyle default …`, then its own `linkStyle n …`
      const links = db.getEdges();
      const edges: FlowchartEdge[] = links.map((x) => {
        const styles = [...(links.defaultStyle ?? []), ...(x.style ?? [])];
        return { from: x.start, to: x.end, ...(x.text ? { label: x.text } : {}), ...(x.type ? { type: x.type } : {}), ...(x.stroke ? { stroke: x.stroke } : {}), ...(styles.length ? { styles } : {}) };
      });
      return { nodes, edges, groups };
    } finally {
      host.remove();
      tidy(id);
    }
  });
}

/**
 * Draws a diagram into `el` (once Mermaid has loaded): the picture, or what is wrong with the text. Redraws when the app
 * switches between light and dark. Returns what stops it.
 */
export function drawMermaid(el: HTMLElement, source: string, onError?: (error: DiagramError) => void): () => void {
  let alive = true;
  let token = 0;
  const paint = (): void => {
    const mine = ++token;
    el.classList.add('mm-loading');
    renderMermaid(source).then(
      (svg) => {
        if (!alive || mine !== token) return;
        el.classList.remove('mm-loading', 'mm-failed');
        el.innerHTML = svg;
        const s = el.querySelector('svg');
        if (s) {
          s.removeAttribute('height');
          s.style.maxWidth = `min(100%, ${s.style.maxWidth || '100%'})`;
        }
      },
      (e: unknown) => {
        if (!alive || mine !== token) return;
        el.classList.remove('mm-loading');
        el.classList.add('mm-failed');
        const err = explainMermaidError(source, e);
        el.replaceChildren();
        if (onError) onError(err);
        else {
          el.textContent = err.message;
          el.title = err.detail;
        }
      },
    );
  };
  paint();
  // a drawing nobody stops (one in an embedded page's preview) stops itself once it has left the page
  const theme = new MutationObserver(() => (el.isConnected ? paint() : theme.disconnect()));
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => {
    alive = false;
    theme.disconnect();
  };
}
