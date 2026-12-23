/** The settings a view file keeps in its front matter (`views:`, or the keys of a single view written there directly). */
const VIEW_SETTINGS = ['type', 'query', 'source', 'records', 'titleColumn', 'title', 'name', 'columns', 'sort', 'group', 'groupDir', 'limit', 'pageSize', 'date', 'cover', 'hideTitle', 'colors', 'computed', 'formats', 'footer', 'freeze', 'wrap', 'newFields', 'relationFiles', 'noDuplicateWarning', 'open'];

/** A view file's front matter without its view settings: what is left are the page's own properties. */
export function withoutViewSettings(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data ?? {};
  const out = { ...data };
  const single = !('views' in out) && !('view' in out) && ('query' in out || 'source' in out);
  delete out.views;
  delete out.view;
  // the kinds of properties the view describes for itself (see ui-views/viewSchema.ts)
  if (out.schema && typeof out.schema === 'object') delete out.schema;
  if (single) for (const k of VIEW_SETTINGS) delete out[k];
  return out;
}
