import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Modal } from '../components/Dialogs';
import { Icon } from '../components/icons';
import type { Controller, DialogSpec } from '../controller';

/** Where the rows of a view come from, as chosen in the dialog below. */
export type RowsChoice =
  | { kind: 'pages' }
  /** a data file the workspace has, by its path from the top */
  | { kind: 'have'; path: string }
  /** a file picked on this computer */
  | { kind: 'file'; file: File }
  /** a CSV file made now, with these columns */
  | { kind: 'new'; columns: string[] };

export type ViewRowsSpec = Extract<DialogSpec, { kind: 'view-rows' }>;

/** The files a view can show (the service checks again when one is copied in). */
export const DATA_FILE_ACCEPT = '.csv,.tsv,.json,.jsonl,.ndjson,.yaml,.yml';

/**
 * New View, and changing what an existing view shows: its sub-pages, or the records of a CSV (or other data) file, which can
 * be one the workspace has, one from this computer, or a new one.
 */
export function ViewRowsDialog({ ctl, d }: { ctl: Controller; d: ViewRowsSpec }): JSX.Element {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<RowsChoice['kind']>(d.current !== null ? 'have' : d.name ? 'pages' : 'file');
  const [have, setHave] = useState<string[] | null>(null);
  const [path, setPath] = useState(d.current ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [columns, setColumns] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nameBox = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const columnsBox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    nameBox.current?.focus();
    void ctl.dataFilePaths().then((files) => {
      setHave(files);
      setPath((p) => p || files[0] || '');
    });
  }, []);
  const choose = (k: RowsChoice['kind']): void => {
    setKind(k);
    setError(null);
  };
  const take = (f: File | undefined): void => {
    if (!f) return;
    setFile(f);
    choose('file');
    // the file's name is a good name for the view, until another is typed
    if (d.name) setName((n) => n.trim() || f.name.replace(/\.[^.]+$/, ''));
  };
  const submit = async (): Promise<void> => {
    if (busy) return;
    if (d.name && !name.trim()) return setError('Enter a name.');
    let rows: RowsChoice;
    if (kind === 'have') {
      if (!path) return setError('Choose a file.');
      rows = { kind, path };
    } else if (kind === 'file') {
      if (!file) return setError('Choose a file first.');
      rows = { kind, file };
    } else if (kind === 'new') {
      const cols = columns.split(',').map((c) => c.trim()).filter(Boolean);
      if (cols.length === 0) return setError('Write at least one column name.');
      if (new Set(cols.map((c) => c.toLowerCase())).size < cols.length) return setError('Two columns have the same name.');
      rows = { kind, columns: cols };
    } else rows = { kind };
    setBusy(true);
    const err = await d.submit(name.trim(), rows);
    setBusy(false);
    if (err) setError(err);
    else if (ctl.dialog.value === d) ctl.dialog.value = null;
  };
  const onEnter = (e: KeyboardEvent): void => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    void submit();
  };
  const option = (k: RowsChoice['kind'], label: string, detail: string, more?: JSX.Element, off = false): JSX.Element => (
    <div class={`rows-option ${kind === k ? 'on' : ''}`}>
      <label>
        <input type="radio" name="view-rows" value={k} checked={kind === k} disabled={off} onChange={() => { choose(k); if (k === 'new') setTimeout(() => columnsBox.current?.focus(), 0); }} />
        <span><span>{label}</span><small>{detail}</small></span>
      </label>
      {kind === k && more}
    </div>
  );
  return (
    <Modal title={d.title} onClose={() => ctl.closeDialog()}>
      {d.body && <p class="dialog-body">{d.body}</p>}
      {d.name && (
        <label class="field">
          <span>Name</span>
          <input ref={nameBox} type="text" data-view-name value={name} spellcheck={false} onInput={(e) => { setName((e.currentTarget as HTMLInputElement).value); setError(null); }} onKeyDown={onEnter} />
        </label>
      )}
      <fieldset
        class="rows-choice"
        onDragOver={(e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); }}
        onDrop={(e) => { const f = e.dataTransfer?.files?.[0]; if (!f) return; e.preventDefault(); e.stopPropagation(); take(f); }}
      >
        <legend>What it shows</legend>
        {option('pages', 'Pages', d.name ? 'The pages you make under this view' : 'The pages under this one')}
        {option('file', 'A CSV file from this computer', 'Copied beside your notes, unless it is in this workspace already', (
          <div class="rows-more">
            <button type="button" class="pill-button small" data-pick-file onClick={() => picker.current?.click()}><Icon name="upload" size={12} /> {file ? 'Choose another…' : 'Choose a file…'}</button>
            <span class="rows-file">{file ? file.name : 'or drop one here'}</span>
          </div>
        ))}
        {option('have', 'A file in this workspace', have?.length === 0 ? 'There are no CSV or other data files in it yet' : 'CSV, TSV, JSON or YAML', (
          <div class="rows-more">
            <select aria-label="File" data-have-file value={path} onChange={(e) => { setPath((e.currentTarget as HTMLSelectElement).value); setError(null); }}>
              {path && !have?.includes(path) && <option value={path}>{path}</option>}
              {(have ?? []).map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          </div>
        ), have?.length === 0 && !path)}
        {option('new', 'A new CSV file', 'An empty one, to fill in from the view', (
          <label class="rows-more">
            <span class="rows-file">Columns</span>
            <input ref={columnsBox} type="text" data-new-columns placeholder="title, group, date" value={columns} spellcheck={false} onInput={(e) => { setColumns((e.currentTarget as HTMLInputElement).value); setError(null); }} onKeyDown={onEnter} />
          </label>
        ))}
        <input ref={picker} type="file" accept={DATA_FILE_ACCEPT} hidden data-rows-file onChange={(e) => { const el = e.currentTarget as HTMLInputElement; take(el.files?.[0]); el.value = ''; }} />
      </fieldset>
      {error && <p class="field-error" role="alert">{error}</p>}
      <div class="dialog-actions">
        <button class="pill-button" onClick={() => ctl.closeDialog()}>Cancel</button>
        <button class="pill-button suggested" data-rows-ok disabled={busy} onClick={() => void submit()}>{d.confirm}</button>
      </div>
    </Modal>
  );
}
