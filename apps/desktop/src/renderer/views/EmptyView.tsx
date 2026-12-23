import type { EmptyExplanation, Fix } from '@cave-notes/ui-views';
import type { JSX } from 'preact';

/**
 * What a view shows when no page matches: why, the filter it is about, and a button for each fix that is at hand
 * (add a page, correct a misspelt property, drop a filter that cannot match, open the filters).
 */
export function EmptyView({ explanation, onFix, onUseFile }: { explanation: EmptyExplanation; onFix: (fix: Fix) => void; /** a view file: it can show a data file in place of pages */ onUseFile?: () => void }): JSX.Element {
  return (
    <div class="vb-empty" data-empty role="status">
      <p class="vb-empty-msg">{explanation.message}</p>
      {explanation.code !== '' && <code class="vb-empty-code">{explanation.code}</code>}
      <div class="vb-empty-actions">
        {explanation.fixes.map((f, i) => (
          <button key={`${f.kind}${i}`} type="button" class={`pill-button small${f.kind === 'add-page' || f.kind === 'rename-key' ? ' suggested' : ''}`} data-fix={f.kind} onClick={() => onFix(f)}>
            {f.label}
          </button>
        ))}
        {onUseFile && <button type="button" class="pill-button small" data-use-file onClick={onUseFile}>Show a CSV file instead…</button>}
      </div>
    </div>
  );
}
