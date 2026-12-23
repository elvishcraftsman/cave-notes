import { headerText, typedValue } from '@cave-notes/service/frontmatter';
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { AttributeKey } from '../../shared/api';
import type { Controller } from '../controller';
import { Modal } from './Dialogs';
import { Icon } from './icons';

/**
 * The button at the top of a canvas or a view file for the properties of the page. Such a page has no text on screen to write
 * them in, so they are listed in a dialog; they are written in the header of the file, as on any page.
 */
export function PagePropsButton({ ctl }: { ctl: Controller }): JSX.Element | null {
  void ctl.saveState.value; // drawn again as the page is changed and saved
  void ctl.canvasTick.value;
  const cur = ctl.current.value;
  if (!cur?.exists || !ctl.hasPropsButton(cur.path)) return null;
  const count = ctl.pageProperties()?.length ?? null;
  return (
    <button class="corner-button page-props-button" data-page-props title="The properties of this page: order, icon, status and any of your own" onClick={() => (ctl.dialog.value = { kind: 'page-props', path: cur.path })}>
      <Icon name="tag" size={14} /> <span>{count === null ? 'Properties' : count === 0 ? 'Add properties' : `Properties · ${count}`}</span>
    </button>
  );
}

/** One property: a box that suits its kind (as the workspace's schema has it, or as the value looks). A change is made when the box is left. */
function ValueBox({ name, value, info, onSave }: { name: string; value: unknown; info: AttributeKey | undefined; onSave: (text: string) => void }): JSX.Element {
  const text = headerText(value) ?? '';
  const bare = info?.list ? text.replace(/^\[(?!\[)(.*)\]$/, '$1') : text;
  if ((typeof value === 'boolean' || (info?.type === 'bool' && /^(true|false)?$/i.test(text))) && !info?.list) {
    return <input type="checkbox" aria-label={name} checked={text.toLowerCase() === 'true'} onChange={(e) => onSave(String((e.currentTarget as HTMLInputElement).checked))} />;
  }
  if (info?.values?.length && !info.list) {
    return (
      <select aria-label={name} value={text} onChange={(e) => onSave((e.currentTarget as HTMLSelectElement).value)}>
        {!info.values.includes(text) && <option value={text}>{text || '—'}</option>}
        {info.values.map((v) => <option key={v} value={v}>{v}</option>)}
      </select>
    );
  }
  const date = info?.type === 'date' && !info.list && /^(\d{4}-\d{2}-\d{2})?$/.test(text);
  return (
    <input
      key={bare}
      type={date ? 'date' : 'text'}
      aria-label={name}
      defaultValue={bare}
      spellcheck={false}
      onBlur={(e) => { const v = (e.currentTarget as HTMLInputElement).value; if (v.trim() !== bare) onSave(v); }}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.currentTarget as HTMLInputElement).blur(); } }}
    />
  );
}

export function PagePropsDialog({ ctl, path }: { ctl: Controller; path: string }): JSX.Element {
  const [, redraw] = useState(0);
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const nameBox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void ctl.ensureFacetKeys();
    nameBox.current?.focus();
  }, []);
  const list = ctl.current.value?.path === path ? ctl.pageProperties() : [];
  const keys = ctl.facetKeys.value;
  const infoOf = (k: string): AttributeKey | undefined => { const i = keys.find((x) => x.key.toLowerCase() === k.trim().toLowerCase()); return i?.declared ? i : undefined; };
  const kind = (k: string): { type?: string; list?: boolean } => { const i = infoOf(k); return i ? { type: i.type, ...(i.list ? { list: true } : {}) } : {}; };
  const set = (k: string, v: Parameters<Controller['setOwnProperty']>[2]): boolean => {
    const err = ctl.setOwnProperty(path, k, v);
    setError(err);
    redraw((n) => n + 1);
    return err === null;
  };
  const add = (): boolean => {
    const k = name.trim();
    if (!k) { setError('Enter a name.'); return false; }
    if (list?.some((x) => x.key.toLowerCase() === k.toLowerCase())) { setError(`This page has “${k}” already: change it above.`); return false; }
    if (!set(k, typedValue(value, kind(k)))) return false;
    setName('');
    setValue('');
    nameBox.current?.focus();
    return true;
  };
  const onEnter = (e: KeyboardEvent): void => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    add();
  };
  const title = (path.split('/').pop() ?? path).replace(/\.[^.]+$/, '');
  const choices = infoOf(name)?.values;
  const suggestions = [...new Set(['order', 'icon', 'title', 'aliases', 'hidden', ...keys.map((k) => k.key)])].filter((k) => !list?.some((x) => x.key.toLowerCase() === k.toLowerCase()) && !['filename', 'filetype'].includes(k));
  return (
    <Modal title={`Properties of “${title}”`} onClose={() => ctl.closeDialog()}>
      {list === null ? (
        <p class="field-error" role="alert">The properties at the top of this file cannot be read. Correct them in its text.</p>
      ) : (
        <>
          {list.length > 0 && (
            <table class="page-props">
              <tbody>
                {list.map((p) => (
                  <tr key={p.key} data-prop={p.key}>
                    <th scope="row">{p.key}</th>
                    <td>{p.simple ? <ValueBox name={p.key} value={p.value} info={infoOf(p.key)} onSave={(t) => set(p.key, typedValue(t, kind(p.key)))} /> : <span class="page-props-more">several lines: edit as text</span>}</td>
                    <td><button class="icon-button small" aria-label={`Remove ${p.key}`} title="Remove" onClick={() => set(p.key, null)}><Icon name="close" size={12} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div class="page-props-add">
            <input ref={nameBox} type="text" data-prop-name list="page-props-names" placeholder="Name, such as order" aria-label="Name of a new property" value={name} spellcheck={false} onInput={(e) => { setName((e.currentTarget as HTMLInputElement).value); setError(null); }} onKeyDown={onEnter} />
            <input type="text" data-prop-value list="page-props-values" placeholder="Value" aria-label="Its value" value={value} spellcheck={false} onInput={(e) => setValue((e.currentTarget as HTMLInputElement).value)} onKeyDown={onEnter} />
            <button class="pill-button small" data-prop-add onClick={add}>Add</button>
            <datalist id="page-props-names">{suggestions.map((k) => <option key={k} value={k} />)}</datalist>
            <datalist id="page-props-values">{(choices ?? []).map((v) => <option key={v} value={v} />)}</datalist>
          </div>
        </>
      )}
      {error && <p class="field-error" role="alert">{error}</p>}
      <div class="dialog-actions">
        <button class="pill-button" data-props-text onClick={() => { ctl.closeDialog(); ctl.pageHeaderAsText(); }}>Edit as Text</button>
        <button class="pill-button suggested" data-props-done onClick={() => { if ((name.trim() || value.trim()) && !add()) return; ctl.closeDialog(); }}>Done</button>
      </div>
    </Modal>
  );
}
