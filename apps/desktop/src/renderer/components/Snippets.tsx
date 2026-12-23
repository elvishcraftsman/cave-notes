import { startEmbed } from '@cave-notes/editor';
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Controller, DialogSpec } from '../controller';
import { Modal } from './Dialogs';

type Spec = Extract<DialogSpec, { kind: 'snippet' }>;
interface Snippet { name: string; preview: string }

/**
 * Snippets: choose one to put in the page (shown from where it is kept, or copied in as plain text), or make a new one, from
 * the selected text or from text written here. “A page or section…” shows a page (or the part under one of its headings) instead.
 */
export function SnippetDialog({ ctl, d }: { ctl: Controller; d: Spec }): JSX.Element {
  const [list, setList] = useState<Snippet[] | null>(null);
  const [query, setQuery] = useState('');
  const [sel, setSel] = useState(0);
  const [making, setMaking] = useState(d.startNew);
  const [name, setName] = useState('');
  const [text, setText] = useState(d.text);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const nameBox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void ctl.ws.listSnippets().then((l) => setList(l), () => setList([]));
  }, []);
  useEffect(() => {
    (making ? nameBox : search).current?.focus();
  }, [making]);
  // as soon as the list is known to be empty, making one is all there is to do
  useEffect(() => {
    if (list?.length === 0 && !making) setMaking(true);
  }, [list]);

  const q = query.trim().toLowerCase();
  const shown = (list ?? []).filter((s) => !q || s.name.toLowerCase().includes(q) || s.preview.toLowerCase().includes(q));
  shown.sort((a, b) => Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q)) || a.name.localeCompare(b.name));
  const chosen = shown[Math.min(sel, shown.length - 1)];

  const run = async (act: () => Promise<string | null>): Promise<void> => {
    if (busy) return;
    setBusy(true);
    const err = await act();
    setBusy(false);
    if (err) setError(err);
    else if (ctl.dialog.value === d) ctl.dialog.value = null;
  };
  const put = (copy: boolean): void => {
    if (chosen) void run(() => ctl.putSnippet(d.view, d.from, d.to, chosen.name, copy));
  };
  const make = (): void => {
    if (!name.trim()) return setError('Enter a name.');
    if (!text.trim()) return setError('Write the text of the snippet.');
    void run(() => ctl.makeSnippet(d.view, d.from, d.to, name, text));
  };
  const pageOrSection = (): void => {
    ctl.closeDialog();
    startEmbed(d.view, d.from, d.to);
  };

  if (making) {
    return (
      <Modal title="New Snippet" onClose={() => ctl.closeDialog()} wide>
        <p class="dialog-body">A snippet is text kept once and shown in as many pages as you like; change it in one place and it changes everywhere. It is kept in the workspace’s settings folder, under <code>snippets</code>.</p>
        <label class="field">
          <span>Name</span>
          <input ref={nameBox} type="text" data-snippet-name value={name} spellcheck={false} placeholder="Such as sign-off" onInput={(e) => { setName((e.currentTarget as HTMLInputElement).value); setError(null); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); make(); } }} />
        </label>
        <label class="field">
          <span>Text (Markdown)</span>
          <textarea class="snippet-text" data-snippet-text value={text} rows={8} onInput={(e) => { setText((e.currentTarget as HTMLTextAreaElement).value); setError(null); }} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); make(); } }} />
        </label>
        {error && <p class="field-error" role="alert">{error}</p>}
        <div class="dialog-actions">
          {list && list.length > 0 && !d.startNew && <button class="pill-button" onClick={() => { setMaking(false); setError(null); }}>Back</button>}
          {!d.startNew && <button class="pill-button" data-snippet-page title="Show a page, or the part of it under one heading" onClick={pageOrSection}>A Page or Section…</button>}
          <span class="vb-spacer" />
          <button class="pill-button" onClick={() => ctl.closeDialog()}>Cancel</button>
          <button class="pill-button suggested" data-snippet-make disabled={busy} onClick={make}>{d.to > d.from ? 'Make Snippet' : 'Make and Insert'}</button>
        </div>
      </Modal>
    );
  }

  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setSel((n) => Math.max(0, Math.min(shown.length - 1, n + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      put(e.altKey);
    }
  };
  return (
    <Modal title="Insert a Snippet" onClose={() => ctl.closeDialog()} wide>
      <input ref={search} type="search" class="snippet-search" data-snippet-search placeholder="Find a snippet" aria-label="Find a snippet" value={query} spellcheck={false} onInput={(e) => { setQuery((e.currentTarget as HTMLInputElement).value); setSel(0); setError(null); }} onKeyDown={onKey} />
      <ul class="snippet-list" role="listbox" aria-label="Snippets">
        {list === null && <li class="snippet-none">Looking…</li>}
        {list !== null && shown.length === 0 && <li class="snippet-none">No snippet has that name.</li>}
        {shown.map((s, i) => (
          <li key={s.name} role="option" aria-selected={s === chosen} data-snippet={s.name} class={`snippet-item ${s === chosen ? 'selected' : ''}`} onClick={() => setSel(i)} onDblClick={() => { setSel(i); put(false); }}>
            <span class="snippet-name">{s.name}</span>
            <span class="snippet-preview">{s.preview || '(empty)'}</span>
          </li>
        ))}
      </ul>
      <p class="snippet-hint">Insert shows the snippet itself, so changing it changes every page that shows it. Insert as Copy (Alt+Enter) puts its text here, to change on this page only.</p>
      {error && <p class="field-error" role="alert">{error}</p>}
      <div class="dialog-actions snippet-actions">
        <button class="pill-button" data-snippet-new onClick={() => { setMaking(true); setError(null); }}>New Snippet…</button>
        <button class="pill-button" data-snippet-page title="Show a page, or the part of it under one heading" onClick={pageOrSection}>A Page or Section…</button>
        <span class="vb-spacer" />
        <button class="pill-button" data-snippet-copy disabled={!chosen || busy} onClick={() => put(true)}>Insert as Copy</button>
        <button class="pill-button suggested" data-snippet-insert disabled={!chosen || busy} onClick={() => put(false)}>Insert</button>
      </div>
    </Modal>
  );
}
