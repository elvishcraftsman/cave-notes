import type { ViewBlockApi, ViewBlockHost, ViewFileEditorHost } from '@cave-notes/editor';
import { schemaWithoutColumn, setViewRows, withViewSchema, BUILTIN, BUILTIN_COLUMNS, VIEW_TYPES, addViewToSource, applyFix, explainEmpty, helpForQueryNote, helpForViewError, clausesOf, duplicateViewInSource, fieldsFor, helpForData, ownQueryOf, type FieldInfo, parseViewSet, pickColumns, viewColumns, withComputed, relationAliases, removeViewFromSource, resolveQuery, shortcodeOf, toCsv, updateViewSource, viewFileConfig, viewFileWithFrontmatter, withViewFileConfig, type Row, type ViewConfig, type ViewType } from '@cave-notes/ui-views';
import { type JSX, render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AttributeKey, DataColumnInfo, DataSource } from '../../shared/api';
import type { ActiveView, Controller } from '../controller';
import { Icon, type IconName } from '../components/icons';
import { FloatingMenu, MenuItem } from '../components/Overlays';
import { CalendarBody, GalleryBody, KanbanBody, ListBody, TableBody, rowKey, type BodyProps } from './bodies';
import { EmptyView } from './EmptyView';
import { ChartBlock } from '../diagrams/ChartBlock';
import { CHART_LANGS } from '../diagrams/chartSpec';
import { MermaidBlock } from '../diagrams/MermaidBlock';
import { ViewError } from './ViewError';
import { FilterBuilder } from './FilterBuilder';
import { ColorRules, NewRow, Pager, PropsPanel, SelectionBar, SortEditor } from './ViewExtras';
import { mountHtmlFrame } from './htmlFrame';
import { startCsvImport } from './csvImport';

/** How long after a page is made with New a view drawn anew gives its New button the focus (see `ctl.newFocus`). */
const NEW_FOCUS_MS = 5000;

const TYPE_INFO: Record<ViewType, { label: string; icon: IconName }> = {
  table: { label: 'Table', icon: 'table' },
  list: { label: 'List', icon: 'list' },
  gallery: { label: 'Gallery', icon: 'gallery' },
  kanban: { label: 'Board', icon: 'board' },
  calendar: { label: 'Calendar', icon: 'calendar' },
};

const BODIES: Record<ViewType, (p: BodyProps) => JSX.Element> = { table: TableBody, list: ListBody, gallery: GalleryBody, kanban: KanbanBody, calendar: CalendarBody };

/** Sensible starting properties when switching to a view that needs one. */
function defaultsFor(type: ViewType, config: ViewConfig, keys: AttributeKey[]): Partial<Record<keyof ViewConfig, string>> {
  if (type === 'kanban' && !config.group) {
    const k = keys.find((x) => x.values?.length && !x.list) ?? keys.find((x) => !x.list && x.type === 'string');
    return k ? { group: k.key } : {};
  }
  if (type === 'calendar' && !config.date) {
    const k = keys.find((x) => x.type === 'date');
    return k ? { date: k.key } : {};
  }
  return {};
}

/** A settings pane under the toolbar, with a close button in its corner. (Defined here, not inside the view, so typing in it never remounts it.) */
function PanelBox({ id, label, children, onClose }: { id: string; label: string; children: JSX.Element | JSX.Element[]; onClose: () => void }): JSX.Element {
  return (
    <div class="vb-panel" data-panel-body={id}>
      <button class="icon-button small vb-panel-close" aria-label={`Close ${label}`} title={`Close ${label}`} onClick={onClose}><Icon name="close" size={12} /></button>
      {children}
    </div>
  );
}

/** The editor unmounts blocks that scroll far out of sight; keep their last results so they come back instantly. */
const lastData = new Map<string, Data>();

/**
 * Which tab of a block of several views was open is remembered on this computer, not in the page text. A view tagged
 * `open: true` is the exception: the tag decides, every time the page opens, and choosing another tab lasts only until the page closes.
 */
function rememberedKey(page: string | null, views: { title?: string }[]): string {
  // names and count only: changing a view's filter or type must not forget which tab it was
  return `cave-notes.view-tab.${page ?? ''}::${views.map((v) => v.title ?? '').join('|')}`;
}
function readRemembered(key: string, count: number): number {
  try {
    const n = Number(localStorage.getItem(key));
    return Number.isInteger(n) && n >= 0 && n < count ? n : 0;
  } catch {
    return 0;
  }
}

interface Data {
  rows: Row[];
  total: number | null;
  errors: string[];
  loading: boolean;
  failure: string | null;
  /** a view of a data file: the file, what is in it, and why it could not be shown when it could not */
  file?: { path: string; columns: DataColumnInfo[]; titleColumn: string | null; readOnly: string | null };
  fileError?: string;
}

/** The columns of a file as filters name them: each by the key a filter writes, shown under its own name. */
const dataFields = (columns: DataColumnInfo[], keys: AttributeKey[]): FieldInfo[] => columns.map((c) => {
  const k = keys.find((x) => x.key === c.name);
  return { key: c.key, label: c.name, type: c.type, ...(c.list ? { list: true } : {}), ...(k?.values ? { values: k.values } : {}) };
});

/**
 * A view's settings with the names in them made the file's own (`release_date` is “Release Date”). Without `columns` all of the
 * file's show. Other kinds of view than a table draw a record's name themselves, so its column is not among the rest there.
 */
function withFileColumns(config: ViewConfig, file: NonNullable<Data['file']>): ViewConfig {
  const computed = new Set((config.computed ?? []).map((c) => c.name.toLowerCase()));
  const real = (name: string): string => {
    const l = name.trim().toLowerCase();
    const hit = file.columns.find((c) => c.name.toLowerCase() === l) ?? (computed.has(l) ? undefined : file.columns.find((c) => c.key === l.replace(/[^\p{L}\p{N}_-]+/gu, '_')));
    return hit?.name ?? (l === 'title' && file.titleColumn ? file.titleColumn : name);
  };
  const all = [...file.columns.map((c) => c.name), ...(config.computed ?? []).map((c) => c.name)];
  const shown = [...new Set((config.columns ?? all).map(real))].filter((c) => c !== file.titleColumn || (config.type === 'table' && !config.hideTitle));
  return {
    ...config,
    columns: shown.length > 0 ? shown : all,
    ...(config.newFields ? { newFields: config.newFields.map(real) } : {}),
    ...(config.group ? { group: real(config.group) } : {}),
    ...(config.date ? { date: real(config.date) } : {}),
    ...(config.cover ? { cover: real(config.cover) } : {}),
    ...(config.sort ? { sort: config.sort.split(',').map((x) => x.trim()).filter(Boolean).map((x) => (x.startsWith('-') ? `-${real(x.slice(1))}` : real(x))).join(',') } : {}),
  };
}

let viewIds = 0;

/**
 * `self`: the page the view is written in, when that is not the page showing it (an embedded view file or template).
 * `fill`: the view is the whole page (a view file).
 */
export function ViewBlock({ ctl, source, api, self, fill }: { ctl: Controller; source: string; api: ViewBlockApi; self?: string | null; fill?: boolean }): JSX.Element {
  const viewId = useMemo(() => `view-${++viewIds}`, []);
  const root = useRef<HTMLDivElement>(null);
  const parsed = useMemo(() => parseViewSet(source), [source]);
  const set = parsed.ok ? parsed.set : null;
  // a block can hold several views (see `view:` in docs/organizing/views.md); one is shown at a time
  const tagged = set ? set.views.some((v) => v.open === true) : false;
  const tabKey = set ? rememberedKey(ctl.current.value?.path ?? null, set.views) : '';
  const [activeIdx, setActiveIdx] = useState(set ? (tagged ? set.openIndex : readRemembered(tabKey, set.views.length)) : 0);
  const idx = set ? Math.min(activeIdx, set.views.length - 1) : 0;
  const written = set ? set.views[idx]! : null;
  const [expanded, setExpanded] = useState(false);
  const [dropOver, setDropOver] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const page = ctl.current.value?.path ?? null;
  const tick = ctl.viewTick.value;
  const [panel, setPanel] = useState<'filter' | 'props' | 'sort' | 'colors' | null>(null);
  const [pageNo, setPageNo] = useState(1);
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const newButton = useRef<HTMLButtonElement>(null);
  // after a page was made with the New button the text this view is in may be drawn again (an embedded page, dynamic
  // content), which makes a new view with a new button, maybe more than once and a moment later: each new one takes the focus
  // back while it is lost (on nothing, or on the old button that is gone), never from something else that has it now.
  // The old button may still be there (and have the focus) when this view is drawn, and go a moment later: so it looks a
  // few times, and waits while the focus is on another New button of the same view.
  useEffect(() => {
    const want = ctl.newFocus;
    if (!want || want.query !== query || Date.now() - want.at > NEW_FOCUS_MS) return;
    const timers: number[] = [];
    let done = false;
    const look = (): void => {
      if (done || !newButton.current?.isConnected) return;
      const a = document.activeElement as HTMLElement | null;
      if (a === newButton.current) return void (done = true);
      if (!a || a === document.body || !a.isConnected) {
        newButton.current.focus();
        done = true;
        return;
      }
      // the focus has gone somewhere else (not an earlier drawing of this view's New button): leave it there
      if (!(a.matches('.vb-new') && a.dataset.viewQuery === query)) done = true;
    };
    for (const ms of [0, 50, 150, 400, 1000, 2000]) timers.push(window.setTimeout(look, ms));
    return () => timers.forEach((t) => clearTimeout(t));
  }, []);
  const saved = ctl.saved.value;
  const [data, setData] = useState<Data>({ rows: [], total: null, errors: [], loading: true, failure: null });
  const file = written?.source ? data.file : undefined;
  // the names of a file's columns may be written as a filter writes them (`release_date`): the view works with the file's own names
  const config = useMemo(() => (written && file ? withFileColumns(written, file) : written), [written, file]);
  const pageKeys = ctl.facetKeys.value;
  // what the workspace (or the file) knows about properties, with the kinds this view describes itself on top
  const schema = written?.schema;
  const keys = useMemo<AttributeKey[]>(() => withViewSchema((written?.source ? (file?.columns ?? []).map((c) => ({ key: c.name, type: c.type, pages: 0, ...(c.list ? { list: true } : {}), ...(c.values ? { values: c.values } : {}), ...(c.fixed || file?.readOnly ? { fixed: c.fixed ?? file!.readOnly! } : {}) })) : pageKeys), schema, !!written?.source), [written?.source, file, pageKeys, schema]);
  const savedMap = useMemo(() => new Map(saved.queries.map((x) => [x.name.toLowerCase(), x.query])), [saved]);
  // tables, lists and galleries come in pages; boards and calendars need everything at once
  const paged = !!config && (config.type === 'table' || config.type === 'list' || config.type === 'gallery');
  const pageSize = !config ? 0 : paged ? config.pageSize ?? 25 : 0;
  // grouped rows must arrive grouped, so the group is the first sort key
  // a view of a data file (`source:`): its records come from the file, not from the index
  const isData = !!written?.source;
  const dataSource = useMemo<DataSource | null>(
    () => (written?.source ? { page: self ?? page, source: written.source, ...(written.records ? { records: written.records } : {}), ...(written.titleColumn ? { title: written.titleColumn } : {}) } : null),
    [written?.source, written?.records, written?.titleColumn, page, self],
  );
  const groupSort = config && config.group && (config.type === 'table' || config.type === 'list') ? [`${config.groupDir === 'desc' ? '-' : ''}${config.group}`, config.sort].filter(Boolean).join(',') : config?.sort;
  const query = config ? resolveQuery({ query: config.query, ...(groupSort && !isData ? { sort: groupSort } : {}) }, { page, saved: savedMap, ...(self !== undefined ? { self } : {}) }) : '';
  const colorRules = useMemo(() => (config?.colors ?? []).map((r) => ({ color: r.color, when: resolveQuery({ query: r.when }, { page, saved: savedMap, ...(self !== undefined ? { self } : {}) }) })), [config?.colors, page, savedMap]);
  const colorKey = JSON.stringify(colorRules);
  const limit = pageSize > 0 ? pageSize : config?.limit ?? 200;
  const offset = pageSize > 0 ? (pageNo - 1) * pageSize : 0;
  const cacheKey = `${query}\u0000${limit}\u0000${offset}\u0000${colorKey}${isData ? `\u0000${JSON.stringify(dataSource)}\u0000${groupSort ?? ''}` : ''}`;
  // drawn again (the page came back): what it showed last, at once
  useMemo(() => { const was = lastData.get(cacheKey); if (was) setData(was); }, []);
  // a new filter starts at the first page again
  useEffect(() => setPageNo(1), [query, pageSize]);

  useEffect(() => {
    void ctl.ensureFacetKeys();
  }, []);
  useEffect(() => {
    if (tick > 0) void ctl.refreshFacetKeys();
  }, [tick]);

  useEffect(() => {
    if (dataSource) {
      let live = true;
      setData((d) => ({ ...(lastData.get(cacheKey) ?? d), loading: true }));
      ctl.ws.queryData(dataSource, query, { ...(groupSort ? { sort: groupSort } : {}), limit, offset, colors: colorRules }).then(
        (r) => {
          const next: Data = r.ok
            ? { rows: r.rows as Row[], total: r.total, errors: r.errors, loading: false, failure: null, file: { path: r.file, columns: r.columns, titleColumn: r.titleColumn, readOnly: r.readOnly } }
            : { rows: [], total: 0, errors: [], loading: false, failure: null, fileError: r.error };
          lastData.set(cacheKey, next);
          if (lastData.size > 40) lastData.delete(lastData.keys().next().value as string);
          if (live) setData(next);
        },
        (e: unknown) => live && setData((d) => ({ ...d, loading: false, failure: e instanceof Error ? e.message : String(e) })),
      );
      return () => {
        live = false;
      };
    }
    if (!config || query.trim() === '') {
      setData({ rows: [], total: null, errors: [], loading: false, failure: null });
      return;
    }
    let live = true;
    setData((d) => ({ ...(lastData.get(cacheKey) ?? d), loading: true }));
    ctl.queryView(query, null, limit, offset, colorRules).then(
      (r) => {
        const next: Data = { rows: r.rows as Row[], total: r.total, errors: r.errors, loading: false, failure: null };
        lastData.set(cacheKey, next);
        if (lastData.size > 40) lastData.delete(lastData.keys().next().value as string);
        if (live) setData(next);
      },
      (e: unknown) => live && setData((d) => ({ ...d, loading: false, failure: e instanceof Error ? e.message : String(e) })),
    );
    return () => {
      live = false;
    };
  }, [query, limit, offset, colorKey, tick, page, dataSource, isData ? groupSort : '']);

  // computed columns (rollups, lookups, formulas): each is worked out per row by the workspace and joins the rows as an attribute
  const computedKey = JSON.stringify(config?.computed ?? []);
  const [computedRes, setComputedRes] = useState<Map<string, Map<string, { text: string; list: string[]; kind: string }>>>(new Map());
  useEffect(() => {
    const defs = config?.computed ?? [];
    const paths = data.rows.filter((r) => !r.workspace && !r.isVirtual).map((r) => r.path);
    if (defs.length === 0 || paths.length === 0) { setComputedRes(new Map()); return; }
    let live = true;
    void Promise.all(defs.map(async (c) => {
      const res = await (isData ? ctl.ws.evaluateData(paths, c.expr, page) : ctl.ws.evaluateColumn(paths, c.expr)).catch((e: unknown) => paths.map(() => ({ ok: false as const, error: String(e) })));
      return [c.name, new Map(paths.map((p, i) => { const r = res[i]!; return [p, r.ok ? r : { text: `⚠ ${r.error}`, list: [`⚠ ${r.error}`], kind: 'text' }] as const; }))] as const;
    })).then((entries) => { if (live) setComputedRes(new Map(entries)); });
    return () => { live = false; };
  }, [computedKey, data.rows, tick]);
  // the quick filter narrows the rows already loaded, without changing the view's own filter
  const [quick, setQuick] = useState('');
  const allRows = useMemo(() => (config?.computed ?? []).reduce((rs, c) => withComputed(rs, c.name, computedRes.get(c.name) ?? new Map()), data.rows), [data.rows, computedRes, computedKey]);
  const rowsShown = useMemo(() => {
    const q = quick.trim().toLowerCase();
    if (!q) return allRows;
    return allRows.filter((r) => r.title.toLowerCase().includes(q) || Object.values(r.attrs).some((a) => a.some((x) => x.text.toLowerCase().includes(q))));
  }, [allRows, quick]);

  // ---- the active view and its chosen record (the Preview and Find panes in the right sidebar)
  const page0 = ctl.current.value?.path ?? null;
  const findQuery = config ? resolveQuery({ query: config.query }, { page, saved: savedMap, ...(self !== undefined ? { self } : {}) }) : '';
  const aliases = isData ? undefined : relationAliases(saved.relations);
  const columnsNow = config ? viewColumns(config, data.rows, 4, aliases) : [];
  const describe = (): ActiveView | null => (config ? {
    id: viewId,
    page: page0,
    label: config.title ?? (page0 ? (page0.split('/').pop() ?? page0).replace(/\.[^.]+$/, '') : 'View'),
    query,
    findQuery,
    pageSize,
    config,
    columns: columnsNow,
    keys,
    update: (patch) => api.updateSource(updateViewSource(source, idx, patch as never)),
    ...(dataSource ? { data: { source: dataSource, sort: groupSort, file: file?.path ?? '' } } : {}),
  } : null);
  // the first view drawn on a page is the active one until another is clicked; a view file's always is
  useEffect(() => {
    const me = describe();
    if (!me) return;
    const a = ctl.activeView.value;
    if (!a || a.id === viewId || a.page !== page0 || fill) ctl.activeView.value = me;
  }, [viewId, query, findQuery, config, columnsNow.join('\u0000'), page0, dataSource, keys]);
  useEffect(() => () => {
    // a view that goes away while chosen: its record stays in the Preview pane only if the page is still the one open
    if (ctl.activeView.value?.id === viewId && ctl.current.value?.path !== page0) {
      ctl.activeView.value = null;
      if (ctl.record.value?.viewId === viewId) ctl.record.value = null;
    }
  }, []);
  // the chosen record follows the view's data (an edit made anywhere comes back as a new row)
  const chosen = ctl.record.value;
  const currentKey = chosen && chosen.viewId === viewId ? chosen.key : null;
  useEffect(() => {
    const c = ctl.record.value;
    if (!c || c.viewId !== viewId) return;
    const fresh = allRows.find((r) => rowKey(r) === c.key);
    const me = describe();
    if (fresh && me && (fresh !== c.row)) ctl.record.value = { ...c, row: fresh, view: me };
  }, [allRows]);
  /** A click (or the focus) anywhere on a record chooses it. */
  const pickFrom = (target: EventTarget | null): void => {
    const me = describe();
    if (!me) return;
    const el = (target as HTMLElement | null)?.closest?.<HTMLElement>('[data-record]');
    if (!el || !root.current?.contains(el)) {
      if (ctl.activeView.value?.id !== viewId) ctl.activeView.value = me;
      return;
    }
    const key = el.dataset.record!;
    const row = allRows.find((r) => rowKey(r) === key);
    if (row) ctl.chooseRecord(me, row, key);
  };
  // a record found with the Find pane: turn to its page of the view, then scroll it into sight
  const reveal = ctl.revealRecord.value;
  useEffect(() => {
    if (!reveal || reveal.viewId !== viewId) return;
    if (quick) setQuick('');
    const here = data.rows.some((r) => rowKey(r) === reveal.key);
    if (!here && reveal.index !== null && pageSize > 0) {
      const want = Math.floor(reveal.index / pageSize) + 1;
      if (want !== pageNo) { setPageNo(want); return; }
    }
    const el = root.current?.querySelector<HTMLElement>(`[data-record="${CSS.escape(reveal.key)}"]`);
    if (!el) { if (!data.loading) ctl.revealRecord.value = null; return; }
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    el.classList.remove('vb-flash');
    void el.offsetWidth;
    el.classList.add('vb-flash');
    ctl.revealRecord.value = null;
  }, [reveal, data.rows, data.loading, pageNo]);

  if (!config) {
    return (
      <ViewError message={parsed.ok ? '' : parsed.error} source={source} onFix={(text) => api.updateSource(text)} onEdit={() => api.edit()} onLearn={(page, heading) => void ctl.openDocumentation(page, heading)} />
    );
  }

  const update: BodyProps['update'] = (patch) => api.updateSource(updateViewSource(source, idx, patch));
  const edit: BodyProps['edit'] = (change) => api.updateSource(change(source, idx));
  // the filter builder works on the view's own filters; a `!Name` shortcode in front is kept as it is
  const ownQuery = ownQueryOf(source, idx);
  const shortcode = shortcodeOf(ownQuery);
  const builderQuery = shortcode ? shortcode.rest : ownQuery;
  const setBuilderQuery = (q: string): void => update({ query: shortcode ? `!${/^[\w-]+$/.test(shortcode.name) ? shortcode.name : `"${shortcode.name}"`} ${q}`.trim() : q });
  const BodyView = BODIES[config.type];
  const filters = clausesOf(builderQuery).length;
  // only rows that are still shown stay ticked
  useEffect(() => {
    setSelected((cur) => {
      if (cur.size === 0) return cur;
      const here = new Set(data.rows.map((r) => r.path));
      const next = new Set([...cur].filter((p) => here.has(p)));
      return next.size === cur.size ? cur : next;
    });
  }, [data.rows]);
  const selection = !isData && (config.type === 'table' || config.type === 'list')
    ? {
        selected,
        toggle: (p: string) => setSelected((c) => { const n = new Set(c); if (n.has(p)) n.delete(p); else n.add(p); return n; }),
        setMany: (ps: string[], on: boolean) => setSelected((c) => { const n = new Set(c); for (const p of ps) { if (on) n.add(p); else n.delete(p); } return n; }),
      }
    : undefined;
  // Ctrl+Click and Shift+Click on rows tick them, as in a file manager. The chosen (current) row is the anchor: Ctrl+Click
  // ticks it too (once, the first time after it was chosen by a plain click) and toggles the row clicked, which then becomes
  // the chosen one; Shift+Click ticks every row shown from the chosen one to the one clicked, and leaves the chosen one where it is.
  const modClick = useRef({ tickAnchor: true, swallow: false });
  const MOD_SKIP = 'a, select, textarea, [contenteditable="true"], input:not(.vb-select):not(.vb-select input), .vb-open, .vb-peek-btn, .vb-relations';
  const modRecord = (e: MouseEvent): HTMLElement | null => {
    if (!selection || e.button !== 0 || e.altKey || !(e.ctrlKey || e.metaKey || e.shiftKey)) return null;
    const t = e.target as HTMLElement | null;
    const el = t?.closest?.<HTMLElement>('[data-record]');
    if (!el || !root.current?.contains(el)) return null;
    const skip = t!.closest(MOD_SKIP); // the view may be inside the editor's own contenteditable: only what is in the row counts
    if (skip && el.contains(skip)) return null;
    // a tick box: Ctrl+Click is its own toggle; Shift+Click ticks a range like a click on the row
    if (t!.closest('.vb-select') && !e.shiftKey) return null;
    return el;
  };
  const onModPointerDown = (e: PointerEvent): boolean => {
    const el = modRecord(e);
    if (!el || !selection) return false;
    e.preventDefault();
    modClick.current.swallow = true; // the click that follows must not start editing the cell or toggle the box
    const byKey = new Map(allRows.map((r) => [rowKey(r), r] as const));
    const own = (k: string | null | undefined): string | null => { const r = k ? byKey.get(k) : undefined; return r && !r.workspace ? r.path : null; };
    const key = el.dataset.record!;
    const anchor = currentKey && root.current?.querySelector(`[data-record="${CSS.escape(currentKey)}"]`) ? currentKey : null;
    if (e.shiftKey) {
      const shown = [...root.current!.querySelectorAll<HTMLElement>('[data-record]')].map((x) => x.dataset.record!);
      const a = anchor ? shown.indexOf(anchor) : -1;
      const b = shown.indexOf(key);
      const span = a < 0 ? [key] : shown.slice(Math.min(a, b), Math.max(a, b) + 1);
      selection.setMany(span.map(own).filter((p): p is string => !!p), true);
      modClick.current.tickAnchor = false;
      if (!anchor) pickFrom(el);
      return true;
    }
    const path = own(key);
    const anchorPath = anchor && anchor !== key && modClick.current.tickAnchor ? own(anchor) : null;
    if (anchorPath) selection.setMany([anchorPath], true);
    if (path) selection.toggle(path);
    modClick.current.tickAnchor = false;
    pickFrom(el);
    return true;
  };
  const picked = [...selected];
  const cols = viewColumns(config, data.rows, 4, aliases);
  const sortCount = (config.sort ?? '').split(',').filter((x) => x.trim()).length;
  const sortable = isData ? keys.map((k) => k.key) : [...BUILTIN.filter((b) => b !== 'path'), 'filename', 'filetype', ...keys.map((k) => k.key).filter((k) => k !== 'filename' && k !== 'filetype')];
  const total = data.total ?? data.rows.length;
  const canGroup = config.type === 'table' || config.type === 'list';
  // every property can be grouped by: the built-in ones, every attribute (dates too) and the relations
  const groupable = isData ? keys.map((k) => k.key) : [...new Set([...BUILTIN_COLUMNS, ...keys.map((k) => k.key), ...saved.relations.flatMap((r) => { const back = r.backname ?? r.reverse; return back ? [r.name, back] : [r.name]; })])];

  /** Every row of the view (not just this page) as a CSV file. */
  const exportCsv = async (): Promise<void> => {
    const all: Row[] = [];
    const base = resolveQuery({ query: config.query, ...(groupSort && !isData ? { sort: groupSort } : {}) }, { page, saved: savedMap, ...(self !== undefined ? { self } : {}) });
    for (let off = 0; off < 50000; off += 1000) {
      const r = await ctl.queryRecords(dataSource ?? undefined, base, groupSort, 1000, off);
      all.push(...(r.rows as Row[]));
      if (r.rows.length < 1000 || (r.total !== null && all.length >= r.total)) break;
    }
    const columns = pickColumns(config.columns, all, 4, aliases);
    await ctl.saveDataFile({ data: toCsv(all, columns), base: (config.title ?? 'view').replace(/[\\/:*?"<>|]+/g, '-'), extension: 'csv' });
  };

  /** Each record of a CSV becomes a page in this view, after a dialog that guesses what each column is (see csvImport.tsx). */
  const fileInput = useRef<HTMLInputElement>(null);
  const importCsv = (file: File): Promise<void> => startCsvImport(ctl, file, { query, config, update: (patch) => update(patch) });
  const panelButton = (id: 'filter' | 'props' | 'sort' | 'colors', content: JSX.Element): JSX.Element => (
    <button class={`pill-button small vb-panel-button ${panel === id ? 'on' : ''}`} data-panel={id} aria-expanded={panel === id} onClick={() => setPanel(panel === id ? null : id)}>
      {content}
    </button>
  );
  /** Change what the rows are: pages, or the records of a data file. */
  const chooseRows = (): void => {
    const from = self ?? page;
    if (from) ctl.chooseViewRows(from, written!.source ?? null, (next) => { setPanel(null); api.updateSource(setViewRows(source, idx, next)); });
  };
  const strays = isData && file ? schemaWithoutColumn(file.columns.map((c) => c.name), schema) : [];
  const views = set!.views;
  const controlsOpen = expanded || panel !== null; // the controls row shows while it is expanded or a settings pane is open
  // the chosen tab is remembered on this computer (never written into the page); a view tagged `open: true` always wins when the page opens
  const chooseView = (i: number): void => {
    setActiveIdx(i);
    if (!tagged) {
      try { localStorage.setItem(tabKey, String(i)); } catch { /* storage unavailable: the choice lasts until the page closes */ }
    }
  };
  const addView = (): void => {
    const named = views[idx]!.title;
    if (written!.source) {
      api.updateSource(addViewToSource(source, { type: 'table', query: ownQuery, source: written!.source, ...(written!.records ? { records: written!.records } : {}), ...(written!.titleColumn ? { titleColumn: written!.titleColumn } : {}) }));
    } else api.updateSource(addViewToSource(source, { type: 'table', query: named ? `!${/^[\w-]+$/.test(named) ? named : `"${named}"`}` : builderQuery || ownQuery }));
    setActiveIdx(views.length);
  };

  return (
    <div
      ref={root}
      class={`view-block t-${config.type} ${dropOver ? 'drop-over' : ''} ${ctl.activeView.value?.id === viewId ? 'vb-active' : ''}`}
      data-view-type={config.type}
      data-view-id={viewId}
      onPointerDown={(e) => {
        if (onModPointerDown(e)) return;
        modClick.current.swallow = false;
        if ((e.target as HTMLElement | null)?.closest?.('[data-record]')) modClick.current.tickAnchor = true;
        pickFrom(e.target);
      }}
      onMouseDown={(e) => { if (modRecord(e)) e.preventDefault(); /* no text selection, and the cell isn't focused (which would choose it) */ }}
      onClickCapture={(e) => {
        if (!modClick.current.swallow) return;
        modClick.current.swallow = false;
        e.preventDefault();
        e.stopPropagation();
      }}
      onFocusIn={(e) => pickFrom(e.target)}
      onKeyDownCapture={() => { modClick.current.swallow = false; }}
      onKeyDown={(e) => {
        // Ctrl+Z / Ctrl+Shift+Z (Ctrl+Y) in a view take back and redo what was changed in it, unless a text box is being typed in (it has its own)
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest?.('textarea, [contenteditable="true"], input:not([type=checkbox])')) return;
        const k = e.key.toLowerCase();
        const redo = (k === 'z' && e.shiftKey) || (k === 'y' && !e.shiftKey);
        if (!redo && !(k === 'z' && !e.shiftKey)) return;
        if (redo ? !ctl.canRedoAttribute() : !ctl.canUndoAttribute()) return;
        e.preventDefault();
        e.stopPropagation();
        void ctl.undoAttribute(redo);
      }}
      onContextMenu={(e) => {
        // rows have their own menu (and text boxes the usual one); anywhere else on the view offers to delete it
        if (e.defaultPrevented || (e.target as HTMLElement | null)?.closest?.('input, textarea, select, a, [contenteditable="true"]')) return;
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
      style={{ '--vb-cols': Math.max(1, cols.length) } as JSX.CSSProperties}
      onDragOver={(e) => {
        if (!e.dataTransfer?.types.includes('application/x-cave-page')) return;
        e.preventDefault();
        e.stopPropagation();
        setDropOver(true);
      }}
      onDragLeave={(e) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) setDropOver(false); }}
      onDrop={(e) => {
        const dropped = e.dataTransfer?.getData('application/x-cave-page');
        setDropOver(false);
        if (!dropped) return;
        e.preventDefault();
        e.stopPropagation();
        void ctl.dropPagesOnView([dropped], isData ? null : query);
      }}
    >
      <div class="vb-toolbar">
        {config.type !== 'calendar' && !(isData && (!file || file.readOnly || file.columns.length === 0)) && (
          <button ref={newButton} class="pill-button suggested vb-new" data-new-page data-view-query={query} aria-label={isData ? 'New record' : 'New page'} onClick={() => setAdding(true)}>+ New</button>
        )}
        {views.length > 1 ? (
          <div class="vb-tabs" role="tablist" aria-label="Views">
            {views.map((v, i) => (
              <button key={i} role="tab" aria-selected={i === idx} class={`vb-tab ${i === idx ? 'on' : ''}`} data-view-tab={i} title={v.title ?? TYPE_INFO[v.type].label} aria-label={v.title ?? TYPE_INFO[v.type].label} onClick={() => chooseView(i)}>
                <Icon name={TYPE_INFO[v.type].icon} size={14} />
                {v.title && <span class="vb-tab-name">{v.title}</span>}
              </button>
            ))}
          </div>
        ) : (
          config.title && <strong class="vb-heading">{config.title}</strong>
        )}
        {savedNames(config.query).map((n) => (
          <button key={n} class="pill-button small vb-saved-chip" data-saved-chip={n} title="Saved query. Ctrl+Click to edit its definition" onClick={(e) => { if (e.ctrlKey || e.metaKey) void ctl.editSavedQuery(n); }}>
            <Icon name="filter" size={11} /> {n}
          </button>
        ))}
        <span class="vb-spacer" />
        {data.rows.length > 0 && config.type !== 'calendar' && (
          <input class="vb-input vb-quick" type="search" aria-label="Filter the rows shown" placeholder="Filter rows" value={quick} onKeyDown={(e) => e.stopPropagation()} onInput={(e) => setQuick((e.currentTarget as HTMLInputElement).value)} />
        )}
        <input ref={fileInput} type="file" accept=".csv,text/csv" hidden data-import-csv onChange={(e) => { const f = (e.currentTarget as HTMLInputElement).files?.[0]; (e.currentTarget as HTMLInputElement).value = ''; if (f) void importCsv(f); }} />
        {!api.readOnly && !isData && <button class="icon-button small vb-csv" title="Import records from a CSV file" aria-label="Import from CSV" onClick={() => fileInput.current?.click()}><Icon name="upload" size={13} /></button>}
        <button class="icon-button small vb-csv" title="Export all rows as CSV" aria-label="Export as CSV" data-export-csv onClick={() => void exportCsv()}><Icon name="download" size={13} /></button>
        <button class="icon-button small" title="Edit settings as text" aria-label="Edit view settings" onClick={() => api.edit()}>
          <Icon name="code" size={13} />
        </button>
        <button class={`icon-button small vb-expand ${controlsOpen ? 'active' : ''}`} aria-expanded={controlsOpen} title={controlsOpen ? 'Hide the view controls' : 'Show the view controls'} aria-label="View controls" data-vb-expand onClick={() => { if (controlsOpen) { setExpanded(false); setPanel(null); } else setExpanded(true); }}>
          <Icon name="chevron-down" size={13} style={{ transform: controlsOpen ? 'rotate(180deg)' : 'none' }} />
        </button>
      </div>

      {controlsOpen && (
        <div class="vb-controls">
          <div class="vb-row" role="group" aria-label="How the view looks">
            <label class="vb-field"><span>Type</span><select aria-label="View type" data-view-type-select value={config.type} onChange={(e) => { const t = (e.currentTarget as HTMLSelectElement).value as ViewType; if (t !== config.type) update({ type: t, ...defaultsFor(t, config, keys) }); }}>
              {VIEW_TYPES.map((t) => <option key={t} value={t}>{TYPE_INFO[t].label}</option>)}
            </select></label>
            <label class="vb-field"><span>Name</span><input class="vb-input vb-name-input" aria-label="View name" placeholder="none" value={config.title ?? ''} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => update({ title: (e.currentTarget as HTMLInputElement).value.trim() || null })} /></label>
            {canGroup && (
              <label class="vb-field"><span>Group by</span>
                <span class="vb-group">
                  <select aria-label="Group by" value={config.group ?? ''} onChange={(e) => update({ group: (e.currentTarget as HTMLSelectElement).value || null, ...(((e.currentTarget as HTMLSelectElement).value) ? {} : { groupDir: null }) })}>
                    <option value="">None</option>
                    {groupable.map((k) => <option key={k} value={k}>{k}</option>)}
                  </select>
                  {config.group && (
                    <button class="icon-button small" aria-label={config.groupDir === 'desc' ? 'Groups descending' : 'Groups ascending'} title={config.groupDir === 'desc' ? 'Groups in descending order' : 'Groups in ascending order'} onClick={() => update({ groupDir: config.groupDir === 'desc' ? null : 'desc' })}>{config.groupDir === 'desc' ? '↓' : '↑'}</button>
                  )}
                </span>
              </label>
            )}
            {config.type === 'kanban' && (
              <label class="vb-field"><span>Group by</span><select aria-label="Group by" value={config.group ?? ''} onChange={(e) => update({ group: (e.currentTarget as HTMLSelectElement).value || null })}>
                <option value="">Choose…</option>
                {keys.filter((k) => !k.list && k.type !== 'date').map((k) => <option key={k.key} value={k.key}>{k.key}</option>)}
              </select></label>
            )}
            {config.type === 'calendar' && (
              <label class="vb-field"><span>Date</span><select aria-label="Date property" value={config.date ?? ''} onChange={(e) => update({ date: (e.currentTarget as HTMLSelectElement).value || null })}>
                <option value="">Choose…</option>
                {keys.filter((k) => k.type === 'date').map((k) => <option key={k.key} value={k.key}>{k.key}</option>)}
              </select></label>
            )}
            {config.type === 'gallery' && (
              <label class="vb-field"><span>Cover image</span><select aria-label="Cover image property" value={config.cover ?? ''} onChange={(e) => update({ cover: (e.currentTarget as HTMLSelectElement).value || null })}>
                <option value="">None</option>
                {keys.filter((k) => k.type === 'string' && !k.list).map((k) => <option key={k.key} value={k.key}>{k.key}</option>)}
              </select></label>
            )}
          </div>
          <div class="vb-row vb-row-data">
            <div class="vb-seg" role="group" aria-label="Which pages, in what order, and how they are shown">
              {panelButton('filter', <><Icon name="filter" size={12} /> Filter{filters > 0 ? ` · ${filters}` : ''}</>)}
              {panelButton('sort', <><Icon name="sort" size={12} /> Sort{sortCount > 0 ? ` · ${sortCount}` : ''}</>)}
              {panelButton('props', <>Properties</>)}
              {panelButton('colors', <>Colors{config.colors?.length ? ` · ${config.colors.length}` : ''}</>)}
            </div>
            <span class="vb-spacer" />
            {!api.readOnly && page && <button class="pill-button small" data-view-rows title="Show pages, or the records of a CSV or other data file" onClick={chooseRows}>Rows: {isData ? (file?.path ?? written!.source!).split('/').pop() : 'pages'}…</button>}
            <button class="pill-button small" data-add-view title="Add another view of these pages as a tab" onClick={addView}>+ View</button>
            <button class="pill-button small" data-duplicate-view title="Copy this view, with all its settings, as a new tab" onClick={() => { api.updateSource(duplicateViewInSource(source, idx)); setActiveIdx(idx + 1); }}>Duplicate view</button>
            {views.length > 1 && (
              <button class="pill-button small" data-remove-view title="Remove this view" onClick={() => { api.updateSource(removeViewFromSource(source, idx)); setActiveIdx(Math.max(0, idx - 1)); }}>Remove view</button>
            )}
          </div>
        </div>
      )}
      {set!.warnings.length > 0 && <p class="vb-note warn">{set!.warnings.join(' ')}</p>}

      {panel === 'filter' && (
        <PanelBox onClose={() => setPanel(null)} id="filter" label="filters">
          <FilterBuilder noun={isData ? 'record' : 'page'} query={builderQuery} fields={isData ? dataFields(file?.columns ?? [], keys) : fieldsFor(keys)} onChange={setBuilderQuery} loadValues={async (k) => isData ? file?.columns.find((c) => c.key === k)?.seen ?? [] : (await ctl.facetValues(k, '')).map((v) => v.value)} count={async (q) => {
            const resolved = resolveQuery({ query: q }, { page, saved: savedMap, ...(self !== undefined ? { self } : {}) });
            if (resolved.trim() === '') return null;
            try {
              return dataSource ? (await ctl.queryRecords(dataSource, resolved, undefined, 1, 0)).total : (await ctl.queryView(resolved, null, 1, 0, [])).total;
            } catch {
              return null;
            }
          }} />
          {isData ? <></> : <div class="vb-saved">
            {saved.queries.length > 0 && (
              <label>Saved query <select aria-label="Add a saved query" value="" onChange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value; if (v) setBuilderQuery(`${builderQuery} saved:${/^[\w-]+$/.test(v) ? v : `"${v}"`}`.trim()); }}>
                <option value="">Add…</option>
                {saved.queries.map((x) => <option key={x.name} value={x.name}>{x.title ?? x.name}</option>)}
              </select></label>
            )}
            <button class="pill-button small" disabled={builderQuery.trim() === ''} onClick={() => void ctl.saveQueryAs(builderQuery).then((n) => n && setBuilderQuery(`saved:${/^[\w-]+$/.test(n) ? n : `"${n}"`}`))}>Save as query…</button>
          </div>}
          <p class="vb-hint">{isData ? <>A column is written in small letters, with <code>_</code> for spaces: <code>release_date:&gt;2020-01-01</code>. <code>author:$this</code> finds the records that name this page.</> : <>Use <code>$this</code> for this page, as in <code>under:$this</code>. A saved query is used as <code>saved:name</code>.</>}{shortcode ? <> This view also takes the query of the view called “{shortcode.name}”.</> : null}</p>
        </PanelBox>
      )}
      {panel === 'sort' && (
        <PanelBox onClose={() => setPanel(null)} id="sort" label="sorting">
          <SortEditor sort={config.sort} options={sortable} onChange={(v) => update({ sort: v })} />
          <p class="vb-hint">The first criterion decides the order; each next one breaks ties.</p>
        </PanelBox>
      )}
      {panel === 'colors' && (
        <PanelBox onClose={() => setPanel(null)} id="colors" label="colour rules">
          <ColorRules rules={config.colors ?? []} onChange={(r) => update({ colors: r.length ? r : null } as never)} />
        </PanelBox>
      )}
      {adding && (
        <NewRow
          ctl={ctl}
          query={query}
          columns={config.newFields && config.newFields.length ? config.newFields : isData ? keys.filter((k) => !k.fixed || k.key === 'key').map((k) => k.key) : cols}
          {...(dataSource ? { onRecord: (values) => ctl.addRecord(dataSource, values) } : {})}
          onlyListed={!!(config.newFields && config.newFields.length)}
          hideTitle={config.hideTitle === true}
          keys={keys}
          onCreate={(title, content, under) => (ctl.newFocus = { query, at: Date.now() }, ctl.createViewPage(title, content, under, { numbered: config.hideTitle === true, startAt: total + 1, quiet: config.noDuplicateWarning === true, rememberQuiet: () => update({ noDuplicateWarning: true }) }))}
          onClose={() => {
            setAdding(false);
            // inside dynamic content the whole text is drawn again after a save, which replaces this button:
            // say which button should take focus once it is drawn
            ctl.newFocus = { query, at: Date.now() };
            // the New button takes focus, so Enter starts the next page; the request stays for a moment, since the text may still
            // be drawn again, with a new button in place of this one (see above)
            setTimeout(() => {
              if (newButton.current?.isConnected) newButton.current.focus();
            }, 0);
          }}
        />
      )}
      {panel === 'props' && (
        <PanelBox onClose={() => setPanel(null)} id="props" label="properties">
          <PropsPanel
            shown={cols}
            available={isData ? keys.map((k) => k.key) : [...new Set([...BUILTIN_COLUMNS, ...keys.map((k) => k.key), ...saved.relations.flatMap((r) => { const back = r.backname ?? r.reverse; return back ? [r.name, back] : [r.name]; })])]}
            onChange={(columns) => update({ columns })}
          />
          <p class="vb-props-title">Fields when making a new {isData ? 'record' : 'page'}</p>
          <PropsPanel
            shown={config.newFields && config.newFields.length ? config.newFields : cols}
            available={isData ? keys.map((k) => k.key) : [...new Set(['title', ...keys.map((k) => k.key), ...saved.relations.map((r) => r.name)])]}
            onChange={(newFields) => update({ newFields: JSON.stringify(newFields) === JSON.stringify(cols) ? null : newFields })}
          />
        </PanelBox>
      )}

      {data.failure && <p class="vb-note warn">Could not run this view: {data.failure}</p>}
      {data.errors.length > 0 && (
        <p class="vb-note warn">
          {data.errors.join(' ')}
          {(() => {
            const h = data.errors.map(helpForQueryNote).find((x) => x);
            return h ? <> <button type="button" class="about-link" data-learn onClick={() => void ctl.openDocumentation(h.page, h.heading)}>Learn more</button></> : null;
          })()}
        </p>
      )}
      {strays.length > 0 && <p class="vb-note warn" data-schema-strays>{file!.path.split('/').pop()} has no column called {strays.map((s) => `“${s}”`).join(' or ')}, which this view’s schema describes.</p>}
      {file?.readOnly && <p class="vb-note">{file.readOnly}</p>}
      {!isData && !ctl.indexFresh.value && query.trim() !== '' && (
        <p class="vb-note vb-stale" role="status" data-stale>
          The index is still being brought up to date, so these rows may be out of date. Moving and changing many pages at once wait until it is done.
        </p>
      )}
      {isData && data.fileError ? (
        <div class="vb-empty" data-file-error role="alert">
          <p class="vb-empty-msg">{data.fileError}</p>
          <div class="vb-empty-actions">
            {!api.readOnly && page && <button type="button" class="pill-button small suggested" data-choose-file onClick={chooseRows}>Choose a file…</button>}
            <button type="button" class="pill-button small" onClick={() => api.edit()}>Edit settings</button>
            <button type="button" class="pill-button small" data-learn onClick={() => void ctl.openDocumentation(helpForData.page, helpForData.heading)}>Learn more</button>
          </div>
        </div>
      ) : isData && data.rows.length === 0 && !data.loading && !data.failure ? (
        <EmptyView
          explanation={{ message: filters > 0 ? 'No records match.' : 'The file has no records yet.', code: builderQuery, fixes: filters > 0 ? [{ kind: 'edit-filters', label: 'Edit filters' }] : [] }}
          onFix={() => setPanel('filter')}
        />
      ) : query.trim() === '' && !isData ? (
        <p class="vb-note">Add a filter to choose which pages appear here.</p>
      ) : data.rows.length === 0 && !data.loading && !data.failure ? (
        <EmptyView
          explanation={explainEmpty(builderQuery, keys.map((k) => k.key), { canAdd: config.type !== 'calendar' })}
          {...(fill && !api.readOnly && page ? { onUseFile: chooseRows } : {})}
          onFix={(f) => {
            if (f.kind === 'add-page') setAdding(true);
            else if (f.kind === 'edit-filters') setPanel('filter');
            else setBuilderQuery(applyFix(builderQuery, f));
          }}
        />
      ) : (
        <div class={`vb-body ${data.loading ? 'loading' : ''}`}>
          {selection && selected.size > 0 && (
            <SelectionBar
              count={selected.size}
              keys={keys}
              onDuplicate={() => void ctl.duplicatePages(picked).then(() => setSelected(new Set()))}
              blocked={!ctl.indexFresh.value}
              onMove={() => ctl.movePagesDialog(picked)}
              onDelete={() => void ctl.deletePages(picked).then((ok) => ok && setSelected(new Set()))}
              onSet={(k, v) => void ctl.setAttributeOnPages(picked, k, v)}
              onClear={() => setSelected(new Set())}
            />
          )}
          <BodyView ctl={ctl} config={config} rows={rowsShown} keys={keys} update={update} edit={edit} selection={selection} query={query} current={currentKey} />
        </div>
      )}
      {paged && <Pager page={pageNo} size={pageSize} total={total} onPage={setPageNo} onSize={(n) => update({ pageSize: n })} />}
      <div class="vb-foot">
        <span>{quick.trim() ? `${rowsShown.length} of ${data.rows.length} shown · ` : ''}{total.toLocaleString()} {isData ? (total === 1 ? 'record' : 'records') : total === 1 ? 'page' : 'pages'}{total > data.rows.length ? ` (showing ${offset + 1}–${offset + data.rows.length})` : ''}{file ? <> in <span class="vb-file" title={file.path}>{file.path.split('/').pop()}</span></> : null}</span>
      </div>
      {menu && (
        <FloatingMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
          <MenuItem icon="settings" label="Edit Settings as Text" onClick={() => { setMenu(null); api.edit(); }} />
          <MenuItem icon="trash" label="Delete View" destructive onClick={() => {
            setMenu(null);
            api.remove();
            ctl.toast(isData ? 'View deleted. The file it showed is not touched.' : 'View deleted. The pages it showed are not touched.', { label: 'Undo', run: () => ctl.undoEdit() });
          }} />
        </FloatingMenu>
      )}
    </div>
  );
}

/** Lets the editor draw ```view blocks (and ```mermaid diagrams, ```vega-lite charts) with Preact. */
export function createViewHost(ctl: Controller): ViewBlockHost {
  return {
    languages: ['view', 'mermaid', 'html', ...CHART_LANGS],
    mount(el, source, api) {
      if (api.lang === 'html') return mountHtmlFrame(el, source, api, ctl.frameHost);
      const draw = (src: string) => (api.lang === 'mermaid' ? <MermaidBlock ctl={ctl} source={src} api={api} /> : CHART_LANGS.includes(api.lang ?? '') ? <ChartBlock ctl={ctl} source={src} api={api} /> : <ViewBlock ctl={ctl} source={src} api={api} />);
      render(draw(source), el);
      return {
        // new settings arrive as new text; re-render the same component so its panels and position are kept
        update: (next) => render(draw(next), el),
        destroy: () => render(null, el),
      };
    },
  };
}

/** Draws a view file (a `.view` page) as a view that fills the editor: its settings are the file's front matter. */
export function createViewFileHost(ctl: Controller): ViewFileEditorHost {
  return {
    mount(el, text, api) {
      el.classList.add('vb-file');
      let current = text;
      // a view file of plain YAML is put in front matter form, where it can also hold properties (after the editor is built)
      const fixed = api.readOnly ? null : viewFileWithFrontmatter(text);
      if (fixed !== null) setTimeout(() => api.setText(fixed), 0);
      const paint = (): void => {
        const blockApi: ViewBlockApi = {
          updateSource: (next) => { if (!api.readOnly) api.setText(withViewFileConfig(current, next)); },
          // as text in the same way as the code button at the top left does (and back with it)
          edit: () => ctl.viewFileAsText(),
          remove: () => ctl.toast('Delete a view file from the page tree.'),
          readOnly: api.readOnly,
        };
        render(<ViewBlock ctl={ctl} source={viewFileConfig(current).config} api={blockApi} fill />, el);
      };
      paint();
      return {
        update: (next) => { current = next; paint(); },
        destroy: () => render(null, el),
      };
    },
  };
}

/** The names of the saved queries a query text uses (`saved:name` or `saved:"two words"`). */
function savedNames(query: string): string[] {
  const out: string[] = [];
  for (const m of query.matchAll(/(?:^|\s)-?saved:(?:"([^"]+)"|([^\s"]+))/gi)) out.push((m[1] ?? m[2])!);
  return [...new Set(out)];
}
