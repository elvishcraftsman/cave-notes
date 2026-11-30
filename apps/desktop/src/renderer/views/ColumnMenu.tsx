import { FOOTER_NAMES, FORMAT_NAMES, setColumnOption, setComputedColumn, type ViewConfig } from '@cave-notes/ui-views';
import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import type { Controller } from '../controller';
import { FloatingMenu, MenuItem } from '../components/Overlays';
import type { BodyProps } from './bodies';

const FORMAT_CHOICES: Array<{ value: string; label: string }> = [
  { value: 'currency', label: 'Money' },
  { value: 'percent', label: 'Percent' },
  { value: 'number:2', label: 'Number, 2 decimals' },
  { value: 'rating', label: 'Rating (stars)' },
  { value: 'progress', label: 'Progress bar' },
  { value: 'url', label: 'Web link' },
  { value: 'email', label: 'Email address' },
];
const FOOTER_LABELS: Record<string, string> = { sum: 'Sum', avg: 'Average', min: 'Smallest', max: 'Largest', median: 'Median', count: 'Count', filled: 'How many are filled', empty: 'How many are empty', unique: 'How many different', percent: 'Percent filled' };

export interface ColumnMenuProps {
  ctl: Controller;
  config: ViewConfig;
  /** the columns shown, in order */
  cols: string[];
  column: string;
  x: number;
  y: number;
  update: BodyProps['update'];
  edit: BodyProps['edit'];
  onClose: () => void;
}

/**
 * The menu of a column header: every setting of a column that is otherwise written in the view's settings text (sort, group, hide,
 * format, summary, freezing, wrapping, formula columns). The text stays underneath, for those who like it.
 */
export function ColumnMenu({ ctl, config, cols, column, x, y, update, edit, onClose }: ColumnMenuProps): JSX.Element {
  const [page, setPage] = useState<'main' | 'format' | 'summary'>('main');
  const key = column.toLowerCase();
  const at = cols.indexOf(column);
  const done = (fn: () => void) => () => { fn(); onClose(); };
  const sortKey = (config.sort ?? '').split(',')[0]?.trim() ?? '';
  const sortedAsc = sortKey.toLowerCase() === key;
  const sortedDesc = sortKey.toLowerCase() === `-${key}`;
  const isComputed = (config.computed ?? []).some((c) => c.name.toLowerCase() === key);
  const format = config.formats?.[key];
  const summary = config.footer?.[key];
  const freeze = config.freeze ?? 0;
  const tick = (on: boolean): string => (on ? '✓ ' : '');

  if (page === 'format') {
    return (
      <FloatingMenu x={x} y={y} onClose={onClose}>
        <MenuItem label="‹ Back" onClick={() => setPage('main')} />
        <div class="menu-separator" role="separator" />
        {FORMAT_CHOICES.filter((f) => (FORMAT_NAMES as readonly string[]).includes(f.value.split(':')[0]!)).map((f) => (
          <MenuItem key={f.value} label={`${tick(format === f.value)}${f.label}`} onClick={done(() => edit((src, i) => setColumnOption(src, i, 'formats', column, f.value)))} />
        ))}
        {format && <MenuItem label="Plain (no format)" onClick={done(() => edit((src, i) => setColumnOption(src, i, 'formats', column, null)))} />}
      </FloatingMenu>
    );
  }
  if (page === 'summary') {
    return (
      <FloatingMenu x={x} y={y} onClose={onClose}>
        <MenuItem label="‹ Back" onClick={() => setPage('main')} />
        <div class="menu-separator" role="separator" />
        {FOOTER_NAMES.map((n) => (
          <MenuItem key={n} label={`${tick(summary === n)}${FOOTER_LABELS[n] ?? n}`} onClick={done(() => edit((src, i) => setColumnOption(src, i, 'footer', column, n)))} />
        ))}
        {summary && <MenuItem label="No summary" onClick={done(() => edit((src, i) => setColumnOption(src, i, 'footer', column, null)))} />}
      </FloatingMenu>
    );
  }
  return (
    <FloatingMenu x={x} y={y} onClose={onClose}>
      <MenuItem icon="sort" label={`${tick(sortedAsc)}Sort ascending`} onClick={done(() => update({ sort: column }))} />
      <MenuItem icon="sort" label={`${tick(sortedDesc)}Sort descending`} onClick={done(() => update({ sort: `-${column}` }))} />
      {(sortedAsc || sortedDesc) && <MenuItem label="Clear the sort" onClick={done(() => update({ sort: null }))} />}
      <div class="menu-separator" role="separator" />
      {config.group === column ? (
        <MenuItem label="Stop grouping" onClick={done(() => update({ group: null }))} />
      ) : (
        <MenuItem label="Group by this property" onClick={done(() => update({ group: column }))} />
      )}
      <MenuItem label="Hide this column" disabled={cols.length < 2} onClick={done(() => update({ columns: cols.filter((c) => c !== column) }))} />
      <div class="menu-separator" role="separator" />
      <MenuItem label={`Format${format ? `: ${format}` : ''}…`} onClick={() => setPage('format')} />
      <MenuItem label={`Summary under the column${summary ? `: ${summary}` : ''}…`} onClick={() => setPage('summary')} />
      <div class="menu-separator" role="separator" />
      {at >= 0 && at < 3 && freeze !== at + 1 && <MenuItem label="Freeze the columns up to here" onClick={done(() => update({ freeze: at + 1 }))} />}
      {freeze > 0 && <MenuItem label="Unfreeze the columns" onClick={done(() => update({ freeze: null }))} />}
      <MenuItem label={`${tick(config.wrap === true)}Wrap long text`} onClick={done(() => update({ wrap: config.wrap ? null : true }))} />
      <div class="menu-separator" role="separator" />
      <MenuItem label="Add a formula column…" onClick={done(() => ctl.askFormulaColumn((name, expr) => edit((src, i) => setComputedColumn(src, i, name, expr))))} />
      {isComputed && <MenuItem label="Remove this formula column" destructive onClick={done(() => edit((src, i) => setComputedColumn(src, i, column, null)))} />}
    </FloatingMenu>
  );
}
