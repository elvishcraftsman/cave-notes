/**
 * Data files in views: the records of a CSV, JSON or YAML file shown, filtered and edited like pages (`source:` in a view
 * block). Reading and writing the formats is core-data's; the query language over records is core-index's (records.js). This
 * finds the file, keeps it parsed while it does not change, and makes sure an edit lands on the record it was meant for.
 */
import { DataError, columnKey, readData, type DataTable, type DataValue } from '@cave-notes/core-data';
import { compileRecords, sortRecords, type DataRecord } from '@cave-notes/core-index/records';
import { pageFolder, parentPage } from '@cave-notes/core-tree';
import { fs, host as machine, path, sha1, utf8Bytes } from '@cave-notes/platform';
import type { AttrValue, AttributeKey, DataColumnInfo, DataEdit, DataQueryOptions, DataSource, DataView, ViewRow } from './api';

/** A file bigger than this is not read into a view. */
const MOST_BYTES = 20 * 1024 * 1024;
const KEPT = 12;

export interface DataHost {
  root: string;
  /** refuses a path that leads out of the workspace (through a link) */
  confine(rel: string): Promise<void>;
  /** what the workspace's schema says about attributes: a column of the same name offers the same choices */
  attributeKeys(): AttributeKey[];
  /** the app wrote the file: whatever shows it looks again */
  changed(rel: string): void;
}

interface Loaded {
  file: string;
  key: string;
  source: DataSource;
  text: string;
  hash: string;
  mtimeMs: number;
  /** names this reading of the file: the number of a record means something only together with it */
  epoch: string;
  table: DataTable;
  columns: DataColumnInfo[];
  records: Array<DataRecord & { index: number }>;
  readOnly: string | null;
}

const PREFIX = 'data:';
/** A record as rows name it: `data:<file>#<epoch>.<number>`. */
const rowId = (l: Loaded, index: number): string => `${PREFIX}${l.file}#${l.epoch}.${index}`;

const STALE = 'The file was changed since this was shown. It has been read again: please make the change once more.';

export class DataFiles {
  private loaded = new Map<string, Loaded>();
  private edits: Promise<unknown> = Promise.resolve();
  private seq = 0;
  private readonly born = Date.now().toString(36);

  constructor(private readonly host: DataHost) {}

  /** The file a view names, relative to the workspace: beside the page or in its folder, else from the top of the workspace. */
  async find(source: string, page: string | null): Promise<string> {
    const said = source.trim().replace(/^!?\[\[(.+?)(?:\|[^\]]*)?\]\]$/, '$1').trim();
    const name = said.replace(/^\/+/, '').replace(/^\.\//, '');
    if (name === '') throw new DataError('Say which file to show, for example  source: books.csv');
    const tries: string[] = [];
    if (page && !said.startsWith('/')) {
      const up = parentPage(page);
      tries.push(path.posix.join(up === null ? '' : pageFolder(up), name), path.posix.join(pageFolder(page), name));
    }
    tries.push(path.posix.normalize(name));
    for (const rel of tries) {
      if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
      const st = await fs.stat(this.abs(rel)).catch(() => null);
      if (!st?.isFile()) continue;
      await this.host.confine(rel);
      return rel;
    }
    throw new DataError(`There is no file “${name}” beside this page or at the top of the workspace.`);
  }

  private abs(rel: string): string {
    return path.join(this.host.root, ...rel.split('/'));
  }

  /** The text of a file of the workspace, found as `find` does. Text that is not UTF-8 is read as Windows wrote it, and then not changed. */
  async read(rel: string): Promise<{ text: string; hash: string; mtimeMs: number; readOnly: string | null }> {
    const st = await fs.stat(this.abs(rel));
    if (st.size > MOST_BYTES) throw new DataError(`“${rel}” is too large to show (more than ${MOST_BYTES / 1024 / 1024} MB).`);
    const bytes = new Uint8Array(await fs.readFile(this.abs(rel)));
    const hash = sha1(bytes);
    try {
      return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes), hash, mtimeMs: st.mtimeMs, readOnly: null };
    } catch {
      return { text: new TextDecoder('windows-1252').decode(bytes), hash, mtimeMs: st.mtimeMs, readOnly: 'This file is not saved as UTF-8, so it can be shown but not changed here. Save it as UTF-8 to change it.' };
    }
  }

  private parse(src: DataSource, file: string, key: string, r: Awaited<ReturnType<DataFiles['read']>>, epoch: string): Loaded {
    const table = readData(r.text, { file, ...(src.records ? { records: src.records } : {}), ...(src.title ? { title: src.title } : {}) });
    const declared = new Map(this.host.attributeKeys().filter((k) => k.values?.length).map((k) => [columnKey(k.key), k.values!]));
    const columns = table.columns.map((c): DataColumnInfo => {
      const seen = new Set<string>();
      let choices = declared.get(columnKey(c.name));
      let filled = false;
      for (const row of table.rows) {
        for (const v of row.cells[c.name]!) {
          filled = true;
          if (choices && !choices.includes(v.text)) choices = undefined; // the same name for something else
          if (c.type === 'string' && seen.size < 50) seen.add(v.text);
        }
      }
      return { ...c, key: columnKey(c.name), seen: [...seen], ...(choices && filled && !c.fixed ? { values: choices } : {}) };
    });
    const title = table.titleColumn;
    const records = table.rows.map((row, index) => ({ index, attrs: row.cells, title: (title ? row.cells[title]!.map((v) => v.text).join(', ') : '') || `Record ${index + 1}` }));
    return { file, key, source: src, text: r.text, hash: r.hash, mtimeMs: r.mtimeMs, epoch, table, columns, records, readOnly: r.readOnly };
  }

  private remember(l: Loaded): Loaded {
    this.loaded.delete(l.key);
    this.loaded.set(l.key, l);
    if (this.loaded.size > KEPT) this.loaded.delete(this.loaded.keys().next().value!);
    return l;
  }

  private async load(src: DataSource): Promise<Loaded> {
    const file = await this.find(src.source, src.page);
    const key = JSON.stringify([file, src.records ?? '', src.title ?? '']);
    const r = await this.read(file);
    const have = this.loaded.get(key);
    return this.remember(have && have.hash === r.hash ? have : this.parse(src, file, key, r, `${this.born}${(++this.seq).toString(36)}`));
  }

  private static nameOf(l: Loaded): (key: string) => string | null {
    return (key) => (l.columns.find((c) => c.name.toLowerCase() === key.toLowerCase()) ?? l.columns.find((c) => c.key === columnKey(key)))?.name ?? null;
  }

  async query(src: DataSource, query: string, opts: DataQueryOptions = {}): Promise<DataView | { ok: false; error: string }> {
    let l: Loaded;
    try {
      l = await this.load(src);
    } catch (e) {
      if (e instanceof DataError) return { ok: false, error: e.message };
      throw e;
    }
    const nameOf = DataFiles.nameOf(l);
    const q = compileRecords(query, { nameOf });
    const errors = [...q.errors];
    const sort = (opts.sort ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const found = sortRecords(l.records.filter(q.test), sort.length > 0 ? sort : q.sort, nameOf, errors);
    const offset = Math.max(0, opts.offset ?? 0);
    const colors = (opts.colors ?? []).map((c) => ({ color: c.color, ...compileRecords(c.when, { nameOf }) }));
    for (const c of colors) errors.push(...c.errors);
    const rows = found.slice(offset, offset + Math.max(1, Math.min(5000, opts.limit ?? 200))).map((r): ViewRow => {
      const color = colors.find((c) => c.test(r))?.color;
      return { path: rowId(l, r.index), title: r.title, isVirtual: false, mtimeMs: l.mtimeMs, attrs: r.attrs, record: true, ...(color ? { color } : {}) };
    });
    return { ok: true, rows, total: found.length, errors: [...new Set(errors)], file: l.file, columns: l.columns, titleColumn: l.table.titleColumn, readOnly: l.readOnly };
  }

  // ---------------------------------------------------------------- changing

  private at(row: string): { l: Loaded; index: number } {
    const m = /^data:.*#([^.#]+)\.(\d+)$/s.exec(row);
    const l = m ? [...this.loaded.values()].find((x) => x.epoch === m[1]) : undefined;
    if (!m || !l) throw new DataError(STALE);
    return { l, index: Number(m[2]) };
  }

  /**
   * One edit after another: each reads the file, changes it and writes it whole. The number of a record holds as long as nobody
   * else changed the file and no record was taken out; after either, rows shown before are refused (`STALE`).
   */
  private edit(of: () => Promise<Loaded> | Loaded, change: (l: Loaded) => string, shifts = false): Promise<DataEdit> {
    const run = async (): Promise<DataEdit> => {
      try {
        const l = await of();
        const now = await this.read(l.file);
        if (now.hash !== l.hash) {
          this.loaded.delete(l.key);
          this.host.changed(l.file);
          throw new DataError(STALE);
        }
        if (l.readOnly) throw new DataError(l.readOnly);
        const after = change(l);
        if (after === l.text) return { ok: true, file: l.file, before: after, after };
        await this.write(l.file, after);
        const r = await this.read(l.file);
        this.loaded.delete(l.key);
        this.remember(this.parse(l.source, l.file, l.key, r, shifts ? `${this.born}${(++this.seq).toString(36)}` : l.epoch));
        this.host.changed(l.file);
        return { ok: true, file: l.file, before: l.text, after };
      } catch (e) {
        if (e instanceof DataError) return { ok: false, error: e.message };
        throw e;
      }
    };
    const next = this.edits.then(run, run);
    this.edits = next.catch(() => undefined);
    return next;
  }

  private async write(rel: string, text: string): Promise<void> {
    await this.host.confine(rel);
    const file = this.abs(rel);
    const mode = (await fs.stat(file)).mode & 0o7777;
    const tmp = `${file}.cave-tmp-${machine.pid()}`;
    await fs.writeFile(tmp, utf8Bytes(text), { mode });
    await fs.rename(tmp, file);
  }

  setCell(row: string, column: string | null, value: AttrValue | null): Promise<DataEdit> {
    let at: { l: Loaded; index: number };
    return this.edit(() => (at = this.at(row)).l, (l) => l.table.setCell(at.index, column === null ? l.table.titleColumn ?? '' : DataFiles.nameOf(l)(column) ?? column, value as DataValue));
  }

  add(src: DataSource, values: Record<string, AttrValue | null>): Promise<DataEdit> {
    return this.edit(() => this.load(src), (l) => l.table.addRow(values as Record<string, DataValue>));
  }

  remove(row: string): Promise<DataEdit> {
    let at: { l: Loaded; index: number };
    return this.edit(() => (at = this.at(row)).l, (l) => l.table.deleteRow(at.index), true);
  }

  /** Put the file's text back as it was before an edit (or after it), if it is now as that edit left it. */
  restore(file: string, expected: string, text: string): Promise<DataEdit> {
    const run = async (): Promise<DataEdit> => {
      const now = await this.read(file);
      if (now.text !== expected) return { ok: false, error: 'The file was changed since, so that change cannot be undone.' };
      await this.write(file, text);
      this.host.changed(file);
      return { ok: true, file, before: expected, after: text };
    };
    const next = this.edits.then(run, run);
    this.edits = next.catch(() => undefined);
    return next;
  }

  /** A record as an expression sees it (`this.pages`, `this["Release Date"]`, `this.release_date`). */
  record(row: string): Record<string, unknown> {
    const { l, index } = this.at(row);
    const rec = l.records[index];
    if (!rec) throw new DataError(STALE);
    const out: Record<string, unknown> = { title: rec.title };
    for (const c of l.columns) {
      const vs = rec.attrs[c.name]!;
      out[c.name.toLowerCase()] = out[c.key] = vs.length === 0 ? null : vs.length === 1 ? vs[0] : vs;
    }
    return out;
  }
}
