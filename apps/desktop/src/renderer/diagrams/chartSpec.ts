/**
 * What a ```vega-lite block says, made ready to draw: read as JSON or YAML, and its data put in. Beside what Vega-Lite itself
 * knows (`values`, `url`), `data:` can name a data file with a filter, or a query that finds pages:
 *
 *     data: { url: books.csv }
 *     data: { source: books.csv, query: "pages:>100" }
 *     data: { query: "under:$this status:done" }
 *
 * Nothing is ever loaded from the web.
 */
import YAML from 'yaml';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Spec = { [key: string]: Json };

export class ChartError extends Error {
  constructor(message: string, readonly line?: number) {
    super(message);
  }
}

const isMap = (v: unknown): v is Spec => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The languages of a fence that is a chart. */
export const CHART_LANGS = ['vega-lite', 'vegalite'];

export function parseChart(source: string): Spec {
  if (source.trim() === '') throw new ChartError('The chart is empty. Click to write one.');
  let value: unknown;
  try {
    value = JSON.parse(source); // (JSON indented with tabs is not YAML)
  } catch {
    const doc = YAML.parseDocument(source);
    const e = doc.errors[0];
    if (e) throw new ChartError(`The chart's text could not be read: ${e.message.split('\n')[0]!.replace(/ at line \d+, column \d+:?$/, '')}${e.linePos ? ` (line ${e.linePos[0].line})` : ''}.`, e.linePos?.[0].line);
    value = doc.toJS({ maxAliasCount: 100 });
  }
  if (!isMap(value)) throw new ChartError('A chart is a set of settings: data, mark and encoding.');
  if (typeof value.$schema === 'string' && /\/schema\/vega\//.test(value.$schema)) throw new ChartError('This is a Vega chart. Only Vega-Lite charts can be drawn here.');
  return value;
}

/** Where the rows of a chart come from, as asked of the app. */
export interface ChartData {
  /** records of a data file that match a query */
  records(source: string, query: string, at: string | undefined): Promise<Spec[]>;
  /** the text of a data file */
  text(source: string): Promise<{ file: string; text: string }>;
  /** pages that match a query, with their properties */
  pages(query: string): Promise<Spec[]>;
}

const text = (v: Json | undefined): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);

/** The chart with every `data:` in it (also inside layers and lookups) holding its rows. `live`: some came from files or pages, so they can change. */
export async function withData(spec: Spec, from: ChartData): Promise<{ spec: Spec; live: boolean }> {
  let live = false;
  const load = async (data: Spec): Promise<Spec> => {
    const { url, source, query, records, ...rest } = data;
    const file = text(source) ?? text(url);
    if (file === undefined && text(query) === undefined) return data;
    live = true;
    if (file === undefined) return { ...rest, values: await from.pages(text(query)!) };
    if (/^[a-z][a-z0-9+.-]+:|^\/\//i.test(file)) throw new ChartError(`A chart is drawn from files of the workspace, not from the web. Save “${file}” beside this page and name the file.`);
    // a format of the chart's own (topojson, say) is Vega's to read; otherwise the file is read as a view reads it
    if (isMap(data.format) && text(query) === undefined) {
      const t = await from.text(file);
      const type = text(data.format.type) ?? /\.([a-z]+)$/i.exec(t.file)?.[1]!.toLowerCase() ?? 'json';
      let values: Json = t.text;
      if (type === 'json' || type === 'topojson') {
        try {
          values = JSON.parse(t.text) as Json;
        } catch {
          throw new ChartError(`“${file}” is not valid JSON.`);
        }
      }
      return { ...rest, values, format: { ...data.format, type } };
    }
    return { ...rest, values: await from.records(file, text(query) ?? '', text(records)) };
  };
  const walk = async (v: Json, key: string | null): Promise<Json> => {
    if (Array.isArray(v)) return key === 'values' ? v : Promise.all(v.map((x) => walk(x, null)));
    if (!isMap(v)) return v;
    if (key === 'data') return load(v);
    const out: Spec = {};
    for (const [k, x] of Object.entries(v)) out[k] = k === 'datasets' ? x : await walk(x, k);
    return out;
  };
  return { spec: (await walk(spec, null)) as Spec, live };
}

/** A row with the names that have dots in them (`author.name`) as objects in objects, which is how a chart's `field: author.name` is read. */
export function nested(row: Spec): Spec {
  const out: Spec = {};
  for (const [k, v] of Object.entries(row)) {
    const parts = k.split('.');
    if (parts.length === 1 || parts.some((p) => p === '' || p === '__proto__')) {
      out[k] = v;
      continue;
    }
    let at = out;
    for (const p of parts.slice(0, -1)) at = isMap(at[p]) ? (at[p] as Spec) : ((at[p] = {}) as Spec);
    at[parts[parts.length - 1]!] = v;
  }
  return out;
}

/**
 * A day such as 2026-12-15 is read by Vega as midnight in Greenwich, which in America is the evening before: the chart would
 * show December 14. In the fields a chart uses as dates, days are given as midnight where the person is.
 */
export function withLocalDays(spec: Spec): Spec {
  if (/"utc|"type":"utc"/.test(JSON.stringify(spec))) return spec; // the chart says it means UTC
  const fields = new Set<string>();
  const look = (v: Json): void => {
    if (Array.isArray(v)) return v.forEach(look);
    if (!isMap(v)) return;
    if (typeof v.field === 'string' && (v.type === 'temporal' || v.timeUnit !== undefined)) fields.add(v.field);
    for (const [k, x] of Object.entries(v)) if (k !== 'values' && k !== 'datasets') look(x);
  };
  look(spec);
  if (fields.size === 0) return spec;
  const fix = (row: Json): Json => {
    if (!isMap(row)) return row;
    let out = row;
    for (const f of fields) {
      const v = out[f];
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) out = { ...out, [f]: `${v}T00:00` };
    }
    return out;
  };
  const walk = (v: Json, key: string | null): Json => {
    if (Array.isArray(v)) return v.map((x) => (key === 'values' ? fix(x) : walk(x, null)));
    return isMap(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)])) : v;
  };
  return walk(spec, null) as Spec;
}

/** Fields the chart asks for that none of its rows has, said with the names there are: the commonest mistake. */
export function missingField(spec: Spec): string | null {
  if (/"(transform|aggregate_|repeat|datasets|layer|hconcat|vconcat|concat|format|lookup)":/.test(JSON.stringify({ ...spec, data: null }))) return null;
  const rows = isMap(spec.data) && Array.isArray(spec.data.values) && !spec.data.format ? spec.data.values.filter(isMap) : [];
  if (rows.length === 0 || !isMap(spec.encoding)) return null;
  const names = new Set(rows.slice(0, 1000).flatMap((r) => Object.keys(r)));
  for (const ch of Object.values(spec.encoding)) {
    const f = isMap(ch) && typeof ch.field === 'string' ? ch.field : null;
    if (f !== null && !/[.[\]\\]/.test(f) && !names.has(f)) return `The data has no field “${f}”. It has ${[...names].slice(0, 12).join(', ')}.`;
  }
  return null;
}
