import { describe, expect, it } from 'vitest';
import { parseViewSet } from '../src/config';
import { helpForQueryNote, helpForViewError } from '../src/errorHelp';

const errorOf = (src: string): string => {
  const r = parseViewSet(src);
  if (r.ok) throw new Error('expected an error');
  return r.error;
};

describe('help for errors in a view', () => {
  it('points at the Views section and offers the nearest type for a misspelt one', () => {
    const src = 'type: tabel\nquery: under:$this\n';
    const h = helpForViewError(errorOf(src));
    expect(h).toMatchObject({ page: 'organizing/queries.md', heading: 'Views' });
    expect(h.fix?.label).toBe('Use “table”');
    expect(h.fix!.apply(src)).toBe('type: table\nquery: under:$this\n');
    expect(h.fix!.apply('type: other\n')).toBeNull();
  });
  it('fixes the type of the second of several views, too', () => {
    const src = 'views:\n  - type: table\n    query: a\n  - type: kanbn\n    query: b\n';
    const h = helpForViewError(errorOf(src));
    expect(h.fix!.apply(src)).toBe('views:\n  - type: table\n    query: a\n  - type: kanban\n    query: b\n');
  });
  it('offers a table to start from only when there is nothing written yet', () => {
    const h = helpForViewError('A view needs settings like "type: table" and "query: ...".');
    expect(h.fix!.apply('')).toBe('type: table\nquery: under:$this\n');
    expect(h.fix!.apply('just words: here')).toBeNull();
  });
  it('sends other settings errors to the view settings', () => {
    expect(helpForViewError('"limit" should be a number, like 100.')).toMatchObject({ heading: 'View settings' });
    expect(helpForViewError('"columns" should be a list, like [title, status, due].').fix).toBeUndefined();
  });
  it('sends notes about saved queries to their section', () => {
    expect(helpForQueryNote('There is no saved query named "x".')).toMatchObject({ heading: 'Saved queries' });
    expect(helpForQueryNote('something else')).toBeNull();
  });
});
