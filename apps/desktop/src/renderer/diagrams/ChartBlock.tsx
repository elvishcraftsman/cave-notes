import type { ViewBlockApi } from '@cave-notes/editor';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Controller } from '../controller';
import { Icon } from '../components/icons';
import { FloatingMenu, MenuItem } from '../components/Overlays';
import { drawChart } from './chart';
import type { ChartError } from './chartSpec';

/** A ```vega-lite block drawn as its chart. Edit (or a double-click) shows its text. */
export function ChartBlock({ ctl, source, api }: { ctl: Controller; source: string; api: ViewBlockApi }) {
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<ChartError | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const page = ctl.current.value?.path ?? null;
  useEffect(() => (box.current ? drawChart(ctl, box.current, source, page, setError) : undefined), [source, page]);
  return (
    <div
      class={`mm-block chart-block${error ? ' mm-has-error' : ''}`}
      data-chart
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <div class="mm-tools">
        <button class="mm-tool" data-chart-edit title="Edit the chart's text" aria-label="Edit" onClick={() => api.edit()}>
          <Icon name="code" size={14} />
        </button>
      </div>
      <div ref={box} class="mm-diagram chart" onDblClick={() => api.edit()} />
      {error && (
        <div class="mm-error" role="alert" title={error.line ? 'Click to fix this line' : 'Click to fix the chart'} onClick={() => api.edit(error.line)}>
          <Icon name="warning" size={14} />
          <div class="mm-error-text"><span>{error.message}</span></div>
        </div>
      )}
      {menu && (
        <FloatingMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
          <MenuItem icon="code" label="Edit Chart as Text" onClick={() => { setMenu(null); api.edit(); }} />
          {!api.readOnly && (
            <MenuItem icon="trash" label="Delete Chart" destructive onClick={() => {
              setMenu(null);
              api.remove();
              ctl.toast('Chart deleted.', { label: 'Undo', run: () => ctl.undoEdit() });
            }} />
          )}
        </FloatingMenu>
      )}
    </div>
  );
}
