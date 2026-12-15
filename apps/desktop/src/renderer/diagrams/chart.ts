import type { DiagramImage } from '@cave-notes/core-export';
import { resolveQuery } from '@cave-notes/ui-views';
import { effect } from '@preact/signals';
import type { Controller } from '../controller';
import { ChartError, missingField, nested, parseChart, withData, withLocalDays, type ChartData, type Json, type Spec } from './chartSpec';
import { toPng } from './mermaid';

/** Vega-Lite charts (```vega-lite blocks): see chartSpec.ts for what a block may say, vegaEntry.ts for the script that draws. */

interface VegaView {
  initialize(el?: Element): VegaView;
  runAsync(): Promise<VegaView>;
  toSVG(): Promise<string>;
  width(w: number): VegaView;
  finalize(): void;
}
interface Vega {
  View: new (runtime: unknown, options: Record<string, unknown>) => VegaView;
  Warn: number;
  compile(spec: unknown, options: Record<string, unknown>): { spec: unknown };
  expressionInterpreter: unknown;
  loader(): { load: unknown; sanitize: unknown };
  logger(level: number): Record<string, unknown>;
  parse(spec: unknown, config: unknown, options: { ast: boolean }): unknown;
}

let loading: Promise<Vega> | null = null;
function load(): Promise<Vega> {
  const have = (window as unknown as { caveVega?: Vega }).caveVega;
  if (have) return Promise.resolve(have);
  loading ??= new Promise<Vega>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vega.min.js';
    s.async = true;
    s.onload = () => resolve((window as unknown as { caveVega: Vega }).caveVega);
    s.onerror = () => {
      loading = null;
      reject(new Error('The chart library could not be loaded.'));
    };
    document.head.append(s);
  });
  return loading;
}

// eight hues in an order that stays apart for colour-blind readers, stepped for each background
const HUES = {
  light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
};
const EXPORT_FONT = 'Arial, Helvetica, sans-serif';

/** How a chart looks when it does not say: the app's colours and font, or (for paper) plain black on white. */
function look(dark: boolean, font: string): Spec {
  const ink = dark ? '#efefef' : '#191919';
  const dim = dark ? '#a3a3a3' : '#5f5f5f';
  const grid = dark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
  const hues = dark ? HUES.dark : HUES.light;
  const ramp = ['#cce3fd', '#84b9f3', '#338ced', '#1b64be', '#0e3d7e'];
  return {
    background: 'transparent', font,
    view: { stroke: null, continuousHeight: 260, continuousWidth: 400 },
    mark: { color: hues[0]!, tooltip: true },
    bar: { cornerRadiusEnd: 3 }, line: { strokeWidth: 2 }, point: { size: 60, filled: true }, rule: { color: dim }, text: { color: ink },
    axis: { labelColor: dim, titleColor: dim, titleFontWeight: 500, gridColor: grid, domainColor: dim, tickColor: grid, labelFontSize: 12, titleFontSize: 12 },
    axisTemporal: { grid: false },
    legend: { labelColor: ink, titleColor: dim, titleFontWeight: 500, labelFontSize: 12, titleFontSize: 12 },
    header: { labelColor: ink, titleColor: dim },
    title: { color: ink, subtitleColor: dim, fontSize: 15, anchor: 'start' },
    range: { category: hues, ramp: dark ? [...ramp].reverse() : ramp, heatmap: dark ? [...ramp].reverse() : ramp, diverging: ['#257de0', dark ? '#555555' : '#e4e4e4', '#ec4647'] },
  };
}

/** The app's side of a chart's data, for a chart written in `page`. */
function dataFor(ctl: Controller, page: string | null): ChartData {
  const query = (q: string): string => resolveQuery({ query: q }, { page, saved: new Map(ctl.saved.value.queries.map((x) => [x.name.toLowerCase(), x.query])) });
  const value = (vs: ReadonlyArray<{ type: string; text: string; num: number | null }>, list = false): Json => {
    const one = vs.filter((v) => v.text !== '').map((v): Json => (v.type === 'number' && v.num !== null ? v.num : v.type === 'bool' ? v.text === 'true' : v.text));
    return list || one.length > 1 ? one : one[0] ?? null;
  };
  return {
    async text(source) {
      const r = await ctl.ws.readDataText(page, source);
      if (!r.ok) throw new ChartError(r.error);
      return r;
    },
    async records(source, q, at) {
      const out: Spec[] = [];
      for (let offset = 0; offset < 50_000; offset += 5000) {
        const r = await ctl.ws.queryData({ page, source, ...(at ? { records: at } : {}) }, query(q), { limit: 5000, offset });
        if (!r.ok) throw new ChartError(r.error.replace(/ {2}records: (\S+) {2}/, ' records: $1 beside source: '));
        if (r.errors.length > 0) throw new ChartError(r.errors.join(' '));
        const lists = new Set(r.columns.filter((c) => c.list).map((c) => c.name));
        for (const row of r.rows) out.push(nested(Object.fromEntries(Object.entries(row.attrs).map(([k, v]) => [k, value(v, lists.has(k))]))));
        if (out.length >= (r.total ?? 0) || r.rows.length === 0) break;
      }
      return out;
    },
    async pages(q) {
      const out: Spec[] = [];
      for (let offset = 0; offset < 10_000; offset += 1000) {
        const r = await ctl.queryView(query(q), null, 1000, offset);
        if (r.errors.length > 0) throw new ChartError(r.errors.join(' '));
        for (const row of r.rows) {
          const d = new Date(row.mtimeMs);
          const modified = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
          out.push({ ...nested(Object.fromEntries(Object.entries(row.attrs).map(([k, v]) => [k, value(v)]))), title: row.title, path: row.path, modified });
        }
        if (r.rows.length < 1000 || (r.total !== null && out.length >= r.total)) break;
      }
      return out;
    },
  };
}

const isSingle = (spec: Spec): boolean => !['hconcat', 'vconcat', 'concat', 'repeat', 'facet', 'spec'].some((k) => k in spec) && !(['row', 'column', 'facet'].some((k) => k in ((spec.encoding as Spec | undefined) ?? {})));
/** A chart as wide as its place, unless it says how wide it is (or is made of several, which say it each). */
const fills = (spec: Spec): boolean => isSingle(spec) && (spec.width === undefined || spec.width === 'container');

/** Draw a chart that has its data, into an element (or, with none, only to be read as SVG). */
async function draw(ctl: Controller, given: Spec, o: { el?: HTMLElement; width: number; dark: boolean; font: string }): Promise<VegaView> {
  const vega = await load();
  const spec = withLocalDays(given);
  const warnings: string[] = [];
  const log = vega.logger(vega.Warn);
  log.warn = (...a: unknown[]) => { warnings.push(a.map(String).join(' ')); return log; };
  let view: VegaView | null = null;
  try {
    const full = fills(spec) ? { ...spec, width: Math.max(160, Math.round(o.width)), autosize: spec.autosize ?? { type: 'fit', contains: 'padding' } } : spec;
    const built = vega.compile(full, { config: look(o.dark, o.font), logger: log });
    const loader = vega.loader();
    loader.load = () => Promise.reject(new ChartError('A chart cannot load anything from outside the workspace.'));
    // a picture in a chart is one of the workspace's, as in the page; a link opens as any link on the page does
    loader.sanitize = (uri: string, options?: { context?: string }) => {
      if (options?.context === 'href') return /^(https?:|mailto:)/i.test(uri) ? Promise.resolve({ href: uri, target: '_blank', rel: 'noopener' }) : Promise.reject(new Error('not a web address'));
      const src = /^data:image\//i.test(uri) ? uri : ctl.assetUrl(uri);
      return src ? Promise.resolve({ href: src }) : Promise.reject(new Error('not a picture of the workspace'));
    };
    // (`ast` and the interpreter: no code is made from the chart's text)
    view = new vega.View(vega.parse(built.spec, undefined, { ast: true }), { expr: vega.expressionInterpreter, renderer: o.el ? 'svg' : 'none', loader, logger: log, hover: !!o.el });
    return await view.initialize(o.el).runAsync();
  } catch (e) {
    view?.finalize();
    if (e instanceof ChartError) throw e;
    const said = e instanceof Error ? e.message : String(e);
    throw new ChartError(!('mark' in spec) && isSingle(spec) && !('layer' in spec) ? 'A chart needs “mark:”, which says what to draw, such as bar, line or point.' : `The chart could not be drawn: ${said}${warnings.length > 0 ? ` (${warnings[0]})` : ''}`);
  }
}

const isDark = (): boolean => document.documentElement.dataset.theme !== 'light';

/**
 * Draw a chart into `el` and keep it right: again when the theme changes, when its place gets wider or narrower, and when a
 * file or a page it is drawn from changes. Returns what stops it.
 */
export function drawChart(ctl: Controller, el: HTMLElement, source: string, page: string | null, onError: (e: ChartError | null) => void): () => void {
  let alive = true;
  let seq = 0;
  let view: VegaView | null = null;
  let shown = '';
  let spec: Spec | null = null;
  let live = false;
  let width = 0;
  const fail = (e: unknown): void => {
    view?.finalize();
    view = null;
    shown = '';
    el.replaceChildren();
    el.classList.remove('mm-loading');
    onError(e instanceof ChartError ? e : new ChartError(e instanceof Error ? e.message : String(e)));
  };
  const paint = async (): Promise<void> => {
    const mine = ++seq;
    try {
      const ready = await withData(parseChart(source), dataFor(ctl, page));
      if (!alive || mine !== seq) return;
      live = ready.live;
      spec = ready.spec;
      const key = `${isDark()}${JSON.stringify(spec)}`;
      if (key === shown) return; // what it is drawn from has not changed: leave what the person did with it
      const missing = missingField(spec);
      if (missing) throw new ChartError(missing);
      const box = document.createElement('div');
      box.className = 'chart-box';
      width = el.clientWidth || 600;
      const next = await draw(ctl, spec, { el: box, width, dark: isDark(), font: getComputedStyle(document.body).fontFamily || 'sans-serif' });
      if (!alive || mine !== seq) return next.finalize();
      view?.finalize();
      view = next;
      shown = key;
      el.classList.remove('mm-loading');
      el.replaceChildren(box);
      onError(null);
    } catch (e) {
      if (alive && mine === seq) fail(e);
    }
  };
  el.classList.add('mm-loading');
  void paint();
  const theme = new MutationObserver(() => void paint());
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const w = el.clientWidth;
      if (!view || !spec || !fills(spec) || w === 0 || Math.abs(w - width) < 2) return;
      width = w;
      void view.width(Math.max(160, w)).runAsync();
    }, 80);
  });
  size?.observe(el);
  let first = true;
  const changes = effect(() => {
    void ctl.viewTick.value;
    if (!first && (live || !view)) void paint();
    first = false;
  });
  const stop = (): void => {
    alive = false;
    clearTimeout(timer);
    theme.disconnect();
    size?.disconnect();
    changes();
    view?.finalize();
  };
  return stop;
}

/** A chart for an export: light, with a font every program has, as SVG and PNG. */
export async function chartImage(ctl: Controller, source: string, page: string | null): Promise<DiagramImage> {
  const { spec } = await withData(parseChart(source), dataFor(ctl, page));
  const missing = missingField(spec);
  if (missing) throw new ChartError(missing);
  const view = await draw(ctl, spec, { width: 620, dark: false, font: EXPORT_FONT });
  try {
    const svg = await view.toSVG();
    const el = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
    const width = parseFloat(el.getAttribute('width') ?? '') || 620;
    const height = parseFloat(el.getAttribute('height') ?? '') || 300;
    const png = await toPng(svg, width, height).catch(() => null);
    return { svg, ...(png ? { png } : {}), width, height };
  } finally {
    view.finalize();
  }
}
