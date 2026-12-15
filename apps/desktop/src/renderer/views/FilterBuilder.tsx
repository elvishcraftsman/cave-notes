import { appendClause, clauseToToken, clausesOf, controlFor, defaultClause, opsFor, replaceClause, type Clause, type FieldInfo, type Op } from '@cave-notes/ui-views';
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../components/icons';

interface Props {
  query: string;
  fields: FieldInfo[];
  onChange: (query: string) => void;
  /** values seen for an attribute, for suggestions */
  loadValues: (field: string) => Promise<string[]>;
  /** how many pages a filter text matches (null when it cannot say); lets each row show what it does by itself */
  count?: (query: string) => Promise<number | null>;
  /** what the filters find: pages, or the records of a data file */
  noun?: 'page' | 'record';
}

const pagesText = (n: number, noun = 'page'): string => `${n.toLocaleString()} ${noun}${n === 1 ? '' : 's'}`;

/** Written example for the empty text field: what the rows above would be written as. */
export const FILTER_EXAMPLE = 'under:$this status:todo';

const fieldLabel = (f: FieldInfo): string => (f.builtin ? ({ title: 'Title', under: 'Under page', is: 'Page kind', 'links-to': 'Links to', 'linked-from': 'Linked from' } as Record<string, string>)[f.key] ?? f.key : f.label ?? f.key);

function ValueControl({ field, clause, onChange, loadValues }: { field: FieldInfo; clause: Clause; onChange: (values: string[]) => void; loadValues: Props['loadValues'] }): JSX.Element | null {
  const control = controlFor(field, clause.op);
  const [suggest, setSuggest] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    if (control === 'text' && !field.builtin) void loadValues(field.key).then((v) => live && setSuggest(v.slice(0, 50)));
    return () => {
      live = false;
    };
  }, [field.key, control]);

  const v = clause.values;
  const listId = `fb-${field.key}`;
  switch (control) {
    case 'none':
      return null;
    case 'choice': {
      const opts = field.type === 'bool' ? ['true', 'false'] : field.values ?? [];
      return (
        <select class="fb-value" aria-label="Value" value={v[0] ?? ''} onChange={(e) => onChange([(e.currentTarget as HTMLSelectElement).value].filter(Boolean))}>
          <option value="">Choose…</option>
          {opts.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      );
    }
    case 'multi':
      return (
        <div class="fb-multi" role="group" aria-label="Values">
          {(field.values ?? []).map((o) => {
            const on = v.includes(o);
            return (
              <button key={o} class={`facet-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onChange(on ? v.filter((x) => x !== o) : [...v, o])}>
                {o}
              </button>
            );
          })}
        </div>
      );
    case 'date':
    case 'number':
      return <input class="fb-value" type={control} aria-label="Value" value={v[0] ?? ''} onChange={(e) => onChange([(e.currentTarget as HTMLInputElement).value].filter(Boolean))} />;
    case 'date-range':
    case 'number-range': {
      const t = control === 'date-range' ? 'date' : 'number';
      return (
        <span class="fb-range">
          <input class="fb-value" type={t} aria-label="From" value={v[0] ?? ''} onChange={(e) => onChange([(e.currentTarget as HTMLInputElement).value, v[1] ?? ''])} />
          <span class="fb-and">and</span>
          <input class="fb-value" type={t} aria-label="To" value={v[1] ?? ''} onChange={(e) => onChange([v[0] ?? '', (e.currentTarget as HTMLInputElement).value])} />
        </span>
      );
    }
    default:
      return (
        <>
          <input
            class="fb-value"
            type="text"
            aria-label="Value"
            list={listId}
            placeholder={['under', 'over', 'parent', 'children'].includes(field.key) ? '$this or a page' : 'value'}
            value={v[0] ?? ''}
            spellcheck={false}
            onChange={(e) => onChange([(e.currentTarget as HTMLInputElement).value.trim()].filter(Boolean))}
          />
          <datalist id={listId}>{suggest.map((s) => <option key={s} value={s} />)}</datalist>
        </>
      );
  }
}

function Row({ fields, clause, onChange, onRemove, loadValues, count, noun }: { noun?: string; fields: FieldInfo[]; clause: Clause; onChange: (c: Clause) => void; onRemove: () => void; loadValues: Props['loadValues']; count?: number | null }): JSX.Element {
  const field = fields.find((f) => f.key === clause.field) ?? { key: clause.field, type: 'string' };
  const ops = opsFor(field);
  return (
    <div class="fb-row">
      <select class="fb-field" aria-label="Property" value={clause.field} onChange={(e) => onChange(defaultClause(fields.find((f) => f.key === (e.currentTarget as HTMLSelectElement).value)!))}>
        {!fields.some((f) => f.key === clause.field) && <option value={clause.field}>{clause.field}</option>}
        {fields.map((f) => <option key={f.key} value={f.key}>{fieldLabel(f)}</option>)}
      </select>
      <select
        class="fb-op"
        aria-label="Condition"
        value={clause.op}
        onChange={(e) => {
          const op = (e.currentTarget as HTMLSelectElement).value as Op;
          const keep = controlFor(field, op) === controlFor(field, clause.op) ? clause.values : [];
          onChange({ ...clause, op, values: keep });
        }}
      >
        {ops.map((o) => <option key={o.op} value={o.op}>{o.label}</option>)}
      </select>
      <ValueControl field={field} clause={clause} onChange={(values) => onChange({ ...clause, values })} loadValues={loadValues} />
      {count !== undefined && count !== null && <span class="fb-count" data-fb-count title={`How many ${noun ?? 'page'}s match this filter by itself`}>{pagesText(count, noun)}</span>}
      <button class="icon-button small" aria-label="Remove filter" title="Remove filter" onClick={onRemove}>
        <Icon name="close" size={12} />
      </button>
    </div>
  );
}

/**
 * Typed filter controls over a query string: each row is a property, a condition and a value
 * input that fits the property (dropdowns for enums, date pickers, number boxes, tag text).
 * The query text stays the single source of truth, so anything written by hand still shows up.
 */
export function FilterBuilder({ query, fields, onChange, loadValues, count, noun }: Props): JSX.Element {
  const rows = clausesOf(query);
  const [drafts, setDrafts] = useState<Clause[]>([]);
  // the text of the filters, editable: the rows and the text are two views of the same string
  const [text, setText] = useState(query);
  const typing = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    if (!typing.current) setText(query);
  }, [query]);
  const commit = (value: string): void => {
    clearTimeout(timer.current);
    typing.current = false;
    if (value.trim() !== query.trim()) onChange(value.trim());
  };
  // how many pages each filter matches by itself, and all together
  const tokens = rows.map((r) => r.token.raw);
  const countKey = `${tokens.join('\u0000')}\u0001${query}`;
  const [counts, setCounts] = useState<{ key: string; each: Array<number | null>; all: number | null } | null>(null);
  useEffect(() => {
    if (!count) return;
    let live = true;
    const t = setTimeout(() => {
      void Promise.all([Promise.all(tokens.map((tk) => count(tk))), tokens.length > 1 ? count(query) : Promise.resolve(null)]).then(([each, all]) => {
        if (live) setCounts({ key: countKey, each, all });
      });
    }, 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [countKey]);
  const shown = counts && counts.key === countKey ? counts : null;

  const edit = (i: number, next: Clause): void => {
    const row = rows[i]!;
    if (clauseToToken(next)) onChange(replaceClause(query, row.token, next));
    else {
      // an unfinished change (new property, value cleared): park it as a draft instead of losing the row
      onChange(replaceClause(query, row.token, null));
      setDrafts((d) => [...d, next]);
    }
  };
  const editDraft = (i: number, next: Clause): void => {
    if (clauseToToken(next)) {
      setDrafts((d) => d.filter((_, j) => j !== i));
      onChange(appendClause(query, next));
    } else setDrafts((d) => d.map((c, j) => (j === i ? next : c)));
  };

  return (
    <div class="filter-builder">
      {rows.length === 0 && drafts.length === 0 && <p class="empty-note small">No filters yet. Add one to narrow the {noun ?? 'page'}s.</p>}
      {rows.map((r, i) => (
        <Row key={`${i}-${r.clause.field}`} fields={fields} clause={r.clause} onChange={(c) => edit(i, c)} onRemove={() => onChange(replaceClause(query, r.token, null))} loadValues={loadValues} count={shown?.each[i]} noun={noun} />
      ))}
      {drafts.map((c, i) => (
        <Row key={`d${i}-${c.field}`} fields={fields} clause={c} onChange={(n) => editDraft(i, n)} onRemove={() => setDrafts((d) => d.filter((_, j) => j !== i))} loadValues={loadValues} />
      ))}
      <select
        class="fb-add"
        aria-label="Add filter"
        value=""
        onChange={(e) => {
          const f = fields.find((x) => x.key === (e.currentTarget as HTMLSelectElement).value);
          (e.currentTarget as HTMLSelectElement).value = '';
          if (!f) return;
          const c = defaultClause(f);
          if (clauseToToken(c)) onChange(appendClause(query, c));
          else setDrafts((d) => [...d, c]);
        }}
      >
        <option value="">+ Add filter…</option>
        {fields.map((f) => <option key={f.key} value={f.key}>{fieldLabel(f)}</option>)}
      </select>
      {shown && shown.all !== null && <p class="fb-total" data-fb-total>All the filters together: {pagesText(shown.all, noun)}</p>}
      <label class="fb-text">
        <span class="fb-text-label">The same filters as text</span>
        <input
          class="fb-text-input"
          type="text"
          aria-label="Filter text"
          placeholder={noun === 'record' ? 'for example year:>2020 -has:rating' : `for example ${FILTER_EXAMPLE}`}
          value={text}
          spellcheck={false}
          onInput={(e) => {
            typing.current = true;
            const v = (e.currentTarget as HTMLInputElement).value;
            setText(v);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => commit(v), 600);
          }}
          onChange={(e) => commit((e.currentTarget as HTMLInputElement).value)}
          onBlur={(e) => commit((e.currentTarget as HTMLInputElement).value)}
        />
        <span class="fb-text-hint">Rows and text change each other. <code>$this</code> means this page.</span>
      </label>
    </div>
  );
}
