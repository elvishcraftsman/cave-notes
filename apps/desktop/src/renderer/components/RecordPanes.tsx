import { breadcrumb, segments } from '@cave-notes/ui-search';
import type { Row } from '@cave-notes/ui-views';
import type { JSX } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ActiveView, Controller } from '../controller';
import { RecordProps, openRow, rowKey } from '../views/bodies';
import { chartIn, renderMini } from '../views/embedHost';
import { Icon } from './icons';

/**
 * The two side panes about the database view being worked with (`ctl.activeView`): Preview shows the record chosen in it
 * (`ctl.record`), and Find searches all of its records. A view file has them in place of Outline and Links; a page with
 * views has them beside those.
 */

/** Whether the panes have anything to work with on the open page. */
export function viewPanesApply(ctl: Controller): boolean {
  const v = ctl.activeView.value;
  return !!v && v.page === (ctl.current.value?.path ?? null);
}

const stripFrontmatter = (text: string): string => text.replace(/^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '');

/** The text of a record's page, drawn read-only (follow a link with a click). */
function PageText({ ctl, row }: { ctl: Controller; row: Row }): JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'empty' | 'shown' | 'none' | 'failed'>('loading');
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    if (row.workspace || row.isVirtual) {
      el.replaceChildren();
      setState('none');
      return;
    }
    let live = true;
    const stops: Array<() => void> = [];
    ctl.ws.readPage(row.path).then(
      (data) => {
        if (!live) return;
        const body = stripFrontmatter(data.exists ? data.text : '').replace(/^\s+/, '');
        // the first heading is usually the title, which the pane shows already
        const text = body.replace(/^#\s+(.*)\r?\n?/, (all, h: string) => (h.trim() === row.title.trim() ? '' : all));
        el.replaceChildren(renderMini(text, undefined, undefined, undefined, undefined, (href) => ctl.assetUrlFor(row.path, href), { chart: chartIn(ctl, row.path, (stop) => stops.push(stop)) }));
        setState(text.trim() === '' ? 'empty' : 'shown');
      },
      () => live && setState('failed'),
    );
    return () => {
      live = false;
      stops.forEach((stop) => stop());
    };
  }, [row.path, row.mtimeMs, row.workspace]);
  const follow = (e: MouseEvent): void => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-wiki], [data-url], [data-md]');
    if (!t) return;
    e.preventDefault();
    if (t.dataset.url) ctl.openUrl(t.dataset.url);
    else if (t.dataset.wiki) void ctl.followLink({ syntax: 'wiki', target: t.dataset.wiki, fragment: null, text: null, from: 0, to: 0 });
    else if (t.dataset.md) {
      // a relative link is relative to the record's page, not to the page that is open
      const dir = row.path.includes('/') ? row.path.slice(0, row.path.lastIndexOf('/') + 1) : '';
      const parts: string[] = [];
      for (const p of `${dir}${decodeURIComponent(t.dataset.md.replace(/#.*$/, ''))}`.split('/')) {
        if (p === '..') parts.pop();
        else if (p !== '.' && p !== '') parts.push(p);
      }
      void ctl.openPage(parts.join('/'), { reveal: true });
    }
  };
  return (
    <>
      <div ref={box} class="record-text embed-body" onClick={follow} hidden={state !== 'shown'} />
      {state === 'loading' && <p class="record-note">Loading…</p>}
      {state === 'empty' && <p class="record-note">This page has no text yet.</p>}
      {state === 'none' && <p class="record-note">{row.workspace ? `This page is in the workspace “${row.workspace}”. Open it to read it.` : 'This is a folder without a page of its own, so it has no text.'}</p>}
      {state === 'failed' && <p class="record-note">The page could not be read.</p>}
    </>
  );
}

/** The record chosen in the active view: its properties (editable, as in the view) and its page text (read-only). */
export function PreviewPane({ ctl }: { ctl: Controller }): JSX.Element {
  const rec = ctl.record.value;
  const view = ctl.activeView.value;
  if (!rec || !view || rec.view.page !== (ctl.current.value?.path ?? null)) {
    return <p class="empty-note">Click a record in {view ? `the view “${view.label}”` : 'a view'} to see it here: its properties, which you can change{view?.data ? '' : ', and its page'}.</p>;
  }
  const { row } = rec;
  const data = rec.view.data;
  const crumbs = data ? [data.file] : row.workspace ? [row.workspace, ...breadcrumb(row.path)] : breadcrumb(row.path);
  return (
    <div class="record-preview" aria-label={`Preview of ${row.title}`}>
      <div class="record-head">
        <h2 class="record-title">{row.title}</h2>
        {crumbs.length > 0 && <div class="result-path">{crumbs.join(' › ')}</div>}
        {!data && <div class="record-actions">
          <button class="pill-button small suggested" data-preview-open onClick={() => openRow(ctl, row)}>Open</button>
          {!row.workspace && (
            <button class="icon-button small" title="Open in a new tab" aria-label="Open in a new tab" onClick={() => void ctl.openInNewTab(row.path)}>
              <Icon name={"external-link" as never} size={13} />
            </button>
          )}
        </div>}
      </div>
      <RecordProps ctl={ctl} config={rec.view.config} row={row} order={rec.view.columns} keys={data?.keys ?? ctl.facetKeys.value} update={rec.view.update as never} />
      {!data && <PageText ctl={ctl} row={row} />}
    </div>
  );
}

interface Hit {
  key: string;
  row: Row | null;
  title: string;
  path: string;
  /** what matched, with the matching words marked */
  parts: Array<{ text: string; match: boolean }>;
  /** where the record comes in the view, to turn to its page */
  index: number | null;
}

/** How many records of a view Find looks through for properties (the text is searched in the index, whatever the number). */
const MOST = 5000;

/** Marks each word of `words` in `text`. */
function marked(text: string, words: string[]): Array<{ text: string; match: boolean }> {
  const lower = text.toLowerCase();
  const on = new Array<boolean>(text.length).fill(false);
  for (const w of words) for (let i = lower.indexOf(w); i >= 0; i = lower.indexOf(w, i + 1)) for (let k = i; k < i + w.length; k++) on[k] = true;
  const out: Array<{ text: string; match: boolean }> = [];
  for (let i = 0; i < text.length; i++) {
    const last = out[out.length - 1];
    if (last && last.match === on[i]) last.text += text[i];
    else out.push({ text: text[i]!, match: on[i]! });
  }
  return out;
}

/** Every record of a view, in its order (looked through for titles and properties). */
async function allRecords(ctl: Controller, view: ActiveView): Promise<Row[]> {
  const all: Row[] = [];
  for (let off = 0; off < MOST; off += 1000) {
    const r = await ctl.queryRecords(view.data?.source, view.query, view.data?.sort, 1000, off);
    all.push(...(r.rows as Row[]));
    if (r.rows.length < 1000 || (r.total !== null && all.length >= r.total)) break;
  }
  return all;
}

/**
 * Find in the active view: words are looked for in the text, titles and properties of every record the view's query
 * matches (not only the page of it on screen). Filters such as `status:done` narrow it as in a search. Results only list:
 * a click chooses the record, shows it in Preview and brings it into sight in the view.
 */
export function FindPane({ ctl }: { ctl: Controller }): JSX.Element {
  const view = ctl.activeView.value;
  const [text, setText] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const tick = ctl.viewTick.value;
  // the records of the view, loaded once per view and change
  const records = useRef<{ view: string; query: string; tick: number; rows: Promise<Row[]> } | null>(null);
  const rowsOf = (v: ActiveView): Promise<Row[]> => {
    if (!records.current || records.current.query !== v.query || records.current.tick !== tick || records.current.view !== v.id) records.current = { view: v.id, query: v.query, tick, rows: allRecords(ctl, v) };
    return records.current.rows;
  };

  /** The records of a data file that match, with what matched, as a search gives pages. */
  const findInData = async (v: ActiveView, q: string): Promise<{ results: Array<{ path: string; title: string; snippet: string | null }>; errors: string[] }> => {
    const r = await ctl.queryRecords(v.data!.source, `${v.findQuery.trim() ? `(${v.findQuery}) ` : ''}${q}`, v.data!.sort, 200, 0);
    return { results: r.rows.map((x) => ({ path: x.path, title: x.title, snippet: Object.entries(x.attrs).filter(([, a]) => a.length > 0 && a[0]!.text !== x.title).map(([k, a]) => `${k}: ${a.map((y) => y.text).join(', ')}`).join(' · ') })), errors: r.errors };
  };
  useEffect(() => {
    const q = text.trim();
    if (!view || q === '' || (view.findQuery.trim() === '' && !view.data)) {
      setHits(null);
      setNotes([]);
      return;
    }
    let live = true;
    setBusy(true);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const all = await rowsOf(view);
          const order = new Map(all.map((r, i) => [rowKey(r), i]));
          const byPath = new Map(all.filter((r) => !r.workspace).map((r) => [r.path, r]));
          const found = view.data ? await findInData(view, q) : await ctl.ws.search(`(${view.findQuery}) ${q}`, { limit: 200 });
          const out: Hit[] = found.results.map((r) => ({
            key: r.path,
            row: byPath.get(r.path) ?? null,
            title: r.title,
            path: r.path,
            parts: view.data ? marked(r.snippet ?? '', q.toLowerCase().split(/\s+/).filter((w) => w && !/[:()]/.test(w))) : segments(r.snippet),
            index: order.get(r.path) ?? null,
          }));
          // plain words are looked for in titles and properties too (the index's text search covers the page text)
          if (!view.data && !/[:()]/.test(q)) {
            const words = q.toLowerCase().split(/\s+/).filter((w) => w && !/^(and|or|not)$/i.test(w) && !w.startsWith('-')).map((w) => w.replace(/^"|"$/g, ''));
            const seen = new Set(out.map((h) => h.key));
            for (const r of all) {
              const key = rowKey(r);
              if (seen.has(key) || words.length === 0) continue;
              const fields: Array<[string, string]> = [['title', r.title], ...Object.entries(r.attrs).map(([k, v]) => [k, v.map((x) => x.text).join(', ')] as [string, string])];
              const hay = fields.map(([, v]) => v.toLowerCase()).join('\n');
              if (!words.every((w) => hay.includes(w))) continue;
              const where = fields.filter(([, v]) => words.some((w) => v.toLowerCase().includes(w)) && v !== '');
              const shown = where.filter(([k]) => k !== 'title').map(([k, v]) => `${k}: ${v}`).join(' · ');
              out.push({ key, row: r, title: r.title, path: r.path, parts: shown ? marked(shown, words) : [], index: order.get(key) ?? null });
              seen.add(key);
            }
          }
          if (!live) return;
          // in the view's own order, so the list reads as the view does
          out.sort((a, b) => (a.index ?? Infinity) - (b.index ?? Infinity));
          setHits(out);
          setNotes(found.errors);
        } catch (e) {
          if (live) { setHits([]); setNotes([e instanceof Error ? e.message : String(e)]); }
        } finally {
          if (live) setBusy(false);
        }
      })();
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [text, view?.id, view?.findQuery, tick]);

  const pick = (h: Hit): void => {
    if (!view) return;
    if (!h.row && view.data) return;
    if (!h.row) return void ctl.openPage(h.path, { reveal: true });
    ctl.chooseRecord(view, h.row, h.key);
    ctl.revealRecord.value = { viewId: view.id, key: h.key, index: h.index };
  };
  const chosen = ctl.record.value?.viewId === view?.id ? ctl.record.value?.key : null;
  const list = useRef<HTMLUListElement>(null);
  const move = (e: KeyboardEvent, i: number): void => {
    const items = list.current?.querySelectorAll<HTMLButtonElement>('.find-hit');
    if (!items) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); items[Math.min(items.length - 1, i + 1)]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (i <= 0) input.current?.focus(); else items[i - 1]?.focus(); }
  };
  const label = useMemo(() => view?.label ?? '', [view?.label]);

  if (!view) return <p class="empty-note">Open a view, or click one on the page, to search its records here.</p>;
  return (
    <div class="find-pane">
      <p class="find-scope" title={view.findQuery}>In <strong>{label}</strong></p>
      <input
        ref={input}
        class="find-input"
        type="search"
        placeholder="Find in this view"
        aria-label={`Find in the view ${label}`}
        value={text}
        onInput={(e) => setText((e.currentTarget as HTMLInputElement).value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); list.current?.querySelector<HTMLButtonElement>('.find-hit')?.focus(); }
          else if (e.key === 'Enter' && hits?.[0]) pick(hits[0]);
          else if (e.key === 'Escape') setText('');
        }}
      />
      {notes.length > 0 && <p class="search-note warn">{notes.join(' ')}</p>}
      {hits === null ? (
        <p class="empty-note">Words are looked for in the text, titles and properties of every record of the view, not just those on screen. Filters such as <code>status:done</code> work as in search.</p>
      ) : hits.length === 0 && !busy ? (
        <p class="empty-note">No record of this view matches.</p>
      ) : (
        <>
          <p class="find-count" aria-live="polite">{busy ? 'Looking…' : `${hits.length}${hits.length >= 200 ? '+' : ''} ${hits.length === 1 ? 'record' : 'records'}`}</p>
          <ul class="results find-results" role="list" ref={list}>
            {hits.map((h, i) => (
              <li key={h.key}>
                <button class={`result find-hit ${chosen === h.key ? 'selected' : ''}`} data-find-hit={h.key} onClick={() => pick(h)} onDblClick={() => h.row && openRow(ctl, h.row)} onKeyDown={(e) => move(e as KeyboardEvent, i)} title="Click to show it in the view and in Preview; double-click to open it">
                  <span class="result-title"><span class="result-name">{h.title}</span></span>
                  {h.parts.length > 0 && (
                    <span class="result-snippet">
                      {h.parts.map((p, j) => (p.match ? <mark key={j}>{p.text}</mark> : <span key={j}>{p.text}</span>))}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
