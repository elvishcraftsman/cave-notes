import type { ViewBlockApi } from '@cave-notes/editor';
import { canvasFromFlowchart, serializeCanvas } from '@cave-notes/ui-canvas';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Controller } from '../controller';
import { Icon } from '../components/icons';
import { FloatingMenu, MenuItem } from '../components/Overlays';
import { drawMermaid, isFlowchart, measureFlowchart, mermaidError } from './mermaid';
import type { DiagramError } from './mermaidErrors';

/** The name offered for a canvas made from a diagram on a page: the page's name and “diagram”. */
function canvasName(ctl: Controller): string {
  const path = ctl.current.value?.path ?? '';
  const stem = path.split('/').pop()?.replace(/\.[^.]+$/, '') ?? '';
  return stem ? `${stem} diagram` : 'Diagram';
}

/** Make a flowchart into a new canvas, laid out as Mermaid drew it. */
export async function convertToCanvas(ctl: Controller, source: string): Promise<void> {
  try {
    const chart = await measureFlowchart(source);
    if (!chart.nodes.length) {
      ctl.toast('The diagram has no boxes to put on a canvas.');
      return;
    }
    const content = serializeCanvas(canvasFromFlowchart(chart));
    await ctl.newCanvas(undefined, { content, name: canvasName(ctl), title: 'Convert to Canvas' });
  } catch (e) {
    ctl.toast(`The diagram could not be made into a canvas: ${mermaidError(e, source)}`);
  }
}

/** A ```mermaid block drawn as its diagram. Clicking it (or Edit) shows the text; a flowchart can be made into a canvas. */
export function MermaidBlock({ ctl, source, api }: { ctl: Controller; source: string; api: ViewBlockApi }) {
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<DiagramError | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const flow = isFlowchart(source);

  useEffect(() => {
    setError(null);
    if (!box.current) return;
    if (!source.trim()) {
      setError({ message: 'The diagram is empty. Click to write one.', detail: '' });
      return;
    }
    return drawMermaid(box.current, source, setError);
  }, [source]);

  const convert = (): void => {
    setMenu(null);
    void convertToCanvas(ctl, source);
  };

  return (
    <div
      class={`mm-block${error ? ' mm-has-error' : ''}`}
      data-mermaid
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <div class="mm-tools">
        {flow && !error && (
          <button class="mm-tool" data-mermaid-convert title="Convert to Canvas: a canvas laid out like this diagram, to arrange by hand" aria-label="Convert to Canvas" onClick={convert}>
            <Icon name="canvas" size={14} />
          </button>
        )}
        <button class="mm-tool" data-mermaid-edit title="Edit the diagram's text" aria-label="Edit" onClick={() => api.edit()}>
          <Icon name="code" size={14} />
        </button>
      </div>
      <div ref={box} class="mm-diagram" onDblClick={() => api.edit()} />
      {error && (
        <div class="mm-error" title={error.line ? 'Click to fix this line' : 'Click to fix the diagram'} onClick={() => api.edit(error.line)}>
          <Icon name="warning" size={14} />
          <div class="mm-error-text">
            <span>{error.message}</span>
            {error.fix && error.fixLines && (
              // the lines as Mermaid reads them, and a button that writes them into the page (Undo takes it back)
              <div class="mm-fix" onClick={(e) => e.stopPropagation()}>
                <pre>{error.fixLines.join('\n')}</pre>
                {!api.readOnly && (
                  <button type="button" class="pill-button small suggested" data-mermaid-fix onClick={() => api.updateSource(error.fix!)}>Use this</button>
                )}
              </div>
            )}
            {error.detail && error.detail !== error.message && (
              // Mermaid's own words, for whoever knows them: open on request, and a click there does not jump to the text
              <details class="mm-error-detail" onClick={(e) => e.stopPropagation()}>
                <summary>Mermaid’s message</summary>
                <pre>{error.detail}</pre>
              </details>
            )}
          </div>
        </div>
      )}
      {menu && (
        <FloatingMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
          <MenuItem icon="code" label="Edit Diagram as Text" onClick={() => { setMenu(null); api.edit(); }} />
          {flow && <MenuItem icon="canvas" label="Convert to Canvas…" onClick={convert} />}
          {!api.readOnly && (
            <MenuItem icon="trash" label="Delete Diagram" destructive onClick={() => {
              setMenu(null);
              api.remove();
              ctl.toast('Diagram deleted.', { label: 'Undo', run: () => ctl.undoEdit() });
            }} />
          )}
        </FloatingMenu>
      )}
    </div>
  );
}
