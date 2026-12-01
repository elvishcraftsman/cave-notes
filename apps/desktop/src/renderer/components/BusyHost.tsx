import type { JSX } from 'preact';
import type { Controller } from '../controller';

/** A small dialog with a progress circle, while something keeps the window busy (see `Controller.withBusy`). */
export function BusyHost({ ctl }: { ctl: Controller }): JSX.Element | null {
  const b = ctl.busy.value;
  if (!b) return null;
  const R = 22;
  const C = 2 * Math.PI * R;
  const known = b.fraction !== null;
  // a page is already on screen (another workspace is being opened behind it): the card says so, but you can keep working
  const quick = !!ctl.quick.value;
  const passive = !!ctl.current.value?.exists || quick;
  const pct = known ? Math.round(Math.max(0, Math.min(1, b.fraction!)) * 100) : null;
  return (
    <div class={`busy-overlay ${passive ? 'passive' : ''}`} role={passive ? 'status' : 'alertdialog'} aria-modal={passive ? undefined : 'true'} aria-label={b.label} aria-live="polite">
      <div class="busy-card">
        <svg class={`busy-ring ${known ? '' : 'indeterminate'}`} width="56" height="56" viewBox="0 0 56 56" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}>
          <circle class="busy-track" cx="28" cy="28" r={R} fill="none" stroke-width="5" />
          <circle class="busy-arc" cx="28" cy="28" r={R} fill="none" stroke-width="5" stroke-linecap="round" stroke-dasharray={`${known ? C * (pct! / 100) : C * 0.28} ${C}`} transform="rotate(-90 28 28)" />
        </svg>
        <div class="busy-text">
          <div class="busy-label">{b.label}</div>
          {pct !== null && <div class="busy-pct">{pct}%</div>}
          {quick && <div class="busy-warning">You can type, but this is plain text only: links, embedded content and views are not shown, and changes are saved straight to the file. Nothing else works until the workspace has opened.</div>}
        </div>
      </div>
    </div>
  );
}
