/** The header of a page (the YAML between `---` lines at its top), read and changed as text. Used by the service and by the app's windows. */
import YAML from 'yaml';
import type { AttrValue } from './api';

export const FRONTMATTER = /^---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)??(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

/** Set or remove one frontmatter key, leaving the rest of the file (comments, order, body) as it was. */
export function setFrontmatterValue(text: string, key: string, value: AttrValue | null): string {
  const bad = (): never => {
    throw Object.assign(new Error('The frontmatter of this page could not be read, so it was not changed.'), { code: 'BAD_FRONTMATTER' });
  };
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const m = FRONTMATTER.exec(text);
  if (!m) {
    if (value === null) return text;
    const doc = new YAML.Document({});
    doc.setIn(key.split('.'), value);
    return `---${eol}${withEol(doc.toString({ lineWidth: 0, flowCollectionPadding: false }).replace(/\n+$/, ''), eol)}${eol}---${eol}${text}`;
  }
  const doc = YAML.parseDocument(m[1] ?? '');
  if (doc.errors.length > 0) return bad();
  if (!YAML.isMap(doc.contents)) {
    if ((m[1] ?? '').trim() === '') doc.contents = doc.createNode({}) as never;
    else return bad();
  }
  const path = spelledAsInDoc(doc, key.split('.'));
  if (value === null) {
    // removing what is not there (also `a.b` where there is no `a`) leaves the page as it is
    let there = false;
    try {
      there = doc.hasIn(path);
    } catch {
      there = false;
    }
    if (!there) return text;
    doc.deleteIn(path);
  } else {
    try {
      doc.setIn(path, value);
    } catch {
      throw Object.assign(new Error(`“${key}” cannot be set: ${path.slice(0, -1).join('.')} holds a value, not properties.`), { code: 'BAD_PROPERTY' });
    }
  }
  const yaml = doc.toString({ lineWidth: 0, flowCollectionPadding: false }).replace(/\n+$/, '');
  const body = withEol(yaml === '{}' ? '' : yaml, eol); // the last property is gone: an empty header, not `{}`
  return `---${eol}${body ? body + eol : ''}---${eol}${text.slice(m[0].length)}`;
}

/** YAML is written with \n; a page that uses \r\n keeps \r\n in its header too. */
export const withEol = (yaml: string, eol: string): string => (eol === '\n' ? yaml : yaml.replace(/\r?\n/g, eol));

/**
 * Property names are not case-sensitive in Cave Notes: setting `status` on a page that says `Status: todo` changes that
 * line instead of adding a second `status:` beside it. Each part of the path takes the spelling the page already uses.
 */
export function spelledAsInDoc(doc: YAML.Document, path: string[]): string[] {
  const out: string[] = [];
  let node: unknown = doc.contents;
  for (const part of path) {
    let name = part;
    if (YAML.isMap(node) && !node.has(part)) {
      const hit = node.items.find((it) => YAML.isScalar(it.key) && String(it.key.value).toLowerCase() === part.toLowerCase());
      if (hit) name = String((hit.key as YAML.Scalar).value);
    }
    out.push(name);
    node = YAML.isMap(node) ? node.get(name, true) : undefined;
  }
  return out;
}

/** One line of a page's header, for a list of its properties. */
export interface HeaderEntry {
  key: string;
  value: unknown;
  /** what a one-line box can hold; not a block of nested properties such as `children:` */
  simple: boolean;
}

/** `[[Page]]` without quotes is a list in a list to YAML. */
const linkOf = (v: unknown): string | null => (Array.isArray(v) && v.length === 1 && Array.isArray(v[0]) && v[0].length === 1 && typeof v[0][0] === 'string' ? `[[${v[0][0]}]]` : null);

/** The text a one-line box shows for a value of the header, or null when it takes more than one line. */
export function headerText(v: unknown): string | null {
  const link = linkOf(v);
  if (link !== null) return link;
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) {
    const items = v.map((x) => (Array.isArray(x) ? linkOf([x]) ?? linkOf(x) : typeof x === 'object' && x !== null ? null : String(x ?? '')));
    return items.some((x) => x === null || x.includes(',')) ? null : `[${items.join(', ')}]`;
  }
  if (typeof v === 'object') return null;
  const s = String(v);
  return s.includes('\n') ? null : s;
}

/** The properties written in the header of a page's text, or null when the header cannot be read. */
export function headerEntries(text: string): HeaderEntry[] | null {
  const m = FRONTMATTER.exec(text);
  if (!m || (m[1] ?? '').trim() === '') return [];
  const doc = YAML.parseDocument(m[1]!, { logLevel: 'silent' });
  if (doc.errors.length > 0 || !YAML.isMap(doc.contents)) return doc.errors.length === 0 && doc.contents === null ? [] : null;
  return Object.entries(doc.toJS() as Record<string, unknown>).map(([key, value]) => ({ key, value, simple: headerText(value) !== null }));
}

/** What was typed for a property, as YAML would read it: a number, true or false, a list in brackets (or for a list property, with commas), else text. */
export function typedValue(text: string, as: { type?: string; list?: boolean } = {}): AttrValue {
  const t = text.trim();
  const bracketed = /^\[(?!\[)([\s\S]*)\]$/.exec(t) ?? (/^\[\[\[[\s\S]*\]\]\]$/.test(t) ? [t, t.slice(1, -1)] : null);
  if (bracketed || (as.list && t !== '')) return (bracketed ? bracketed[1]! : t).split(',').map((x) => x.trim()).filter(Boolean);
  if (as.type === 'string') return t;
  if (/^(true|false)$/i.test(t)) return t.toLowerCase() === 'true';
  if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(t) && String(Number(t)) === t) return Number(t);
  return t;
}
