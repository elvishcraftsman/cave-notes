import { helpForViewError } from '@cave-notes/ui-views';
import type { JSX } from 'preact';
import { Icon } from '../components/icons';

/**
 * A view whose settings cannot be read: the message (with the line, when the YAML parser gave one), a button that applies the
 * obvious fix when there is one, a link to the exact place in the documentation, and the way to edit the settings.
 */
export function ViewError({ message, source, onFix, onEdit, onLearn }: { message: string; source: string; onFix: (text: string) => void; onEdit: () => void; onLearn: (page: string, heading: string) => void }): JSX.Element {
  const help = helpForViewError(message);
  const fixed = help.fix ? help.fix.apply(source) : null;
  return (
    <div class="view-block error" data-view-error>
      <Icon name="warning" size={14} />
      <span class="view-error-msg">{message}</span>
      <span class="view-error-actions">
        {help.fix && fixed !== null && <button type="button" class="pill-button small suggested" data-fix onClick={() => onFix(fixed)}>{help.fix.label}</button>}
        <button type="button" class="pill-button small" data-learn onClick={() => onLearn(help.page, help.heading)}>Learn more</button>
        <button type="button" class="pill-button small" onClick={onEdit}>Edit settings</button>
      </span>
    </div>
  );
}
