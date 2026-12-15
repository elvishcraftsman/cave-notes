/**
 * Where to read more about an error in a view's settings or query, and, when the cure is obvious, a one-click fix.
 * `page` and `heading` name a page of the documentation and a heading on it (the Help window opens it there).
 */
import { VIEW_TYPES } from './config';
import { closestName } from './diagnose';

export interface ErrorHelp {
  page: string;
  heading: string;
  /** A fix that can be applied to the view's settings text: gives the new text, or null when it does not apply. */
  fix?: { label: string; apply: (source: string) => string | null };
}

const VIEWS = 'organizing/views.md';
const SAVED = 'organizing/saved-queries.md';

/** Help for an error that `parseViewSet` or `parseViewConfig` reported. */
export function helpForViewError(error: string): ErrorHelp {
  const text = error.replace(/^View \d+: /, '');
  const unknown = /^Unknown view type "(.*)"\./.exec(text);
  if (unknown) {
    const bad = unknown[1]!;
    const near = closestName(bad, VIEW_TYPES);
    return {
      page: VIEWS,
      heading: 'Views',
      ...(near
        ? {
            fix: {
              label: `Use “${near}”`,
              apply: (src: string) => {
                const esc = bad.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const re = new RegExp(`^(\\s*(?:-\\s+)?type:\\s*)["']?${esc}["']?\\s*$`, 'm');
                return re.test(src) ? src.replace(re, `$1${near}`) : null;
              },
            },
          }
        : {}),
    };
  }
  if (/^A view needs settings like/.test(text)) {
    return {
      page: VIEWS,
      heading: 'Views',
      fix: { label: 'Start from a table of the sub-pages', apply: (src) => (/\S/.test(src) && /:/.test(src) ? null : 'type: table\nquery: under:$this\n') },
    };
  }
  if (/^Several views are written as a list/.test(text) || /"views:"/.test(text)) return { page: VIEWS, heading: 'Several views in one block' };
  if (/"(columns|newFields|computed|formats|footer|colors|limit|pageSize|wrap|freeze)"/.test(text) || /colour rule/.test(text)) return { page: VIEWS, heading: 'View settings' };
  return { page: VIEWS, heading: 'View settings' };
}

/** Help for a data file that could not be shown. */
export const helpForData: ErrorHelp = { page: 'organizing/data-files.md', heading: 'Data files in views' };

/** Help for a note a query gave (a saved query that is missing or loops, a saved query of another workspace). */
export function helpForQueryNote(note: string): ErrorHelp | null {
  if (/saved query|saved:/i.test(note)) return { page: SAVED, heading: 'Saved queries' };
  if (/another workspace/i.test(note)) return { page: SAVED, heading: 'Relations that reach other workspaces' };
  return null;
}
