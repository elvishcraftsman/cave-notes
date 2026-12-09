/**
 * The `files:` block: attributes of files that are not notes, written into a page's header by `setFileEntryText` (setting
 * attributes on a picture or a PDF, moving it, relations to it) and read back by `readFileEntry`. Random headers with and
 * without a `files:` block (entries as maps, flow maps, empty, other files' entries, other properties, `\r\n`), and random
 * changes to one file's attributes.
 * Not part of `npm test`: `npm run harden` (see README.md).
 */
import { expect, test } from 'vitest';
import fc from 'fast-check';
import YAML from 'yaml';
import { readFileEntry, setFileEntryText } from '../src/service';

const runs = Number(process.env.HARDEN_RUNS) || 2000;
const opts = { numRuns: runs, ...(process.env.HARDEN_SEED ? { seed: Number(process.env.HARDEN_SEED), path: process.env.HARDEN_PATH } : {}) };
const FM = /^---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)??(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

const HEADERS = [
  null,
  '',
  'status: todo',
  'files:\n  map.png:\n    status: done\n    tags: [a, b]\n  other.pdf:\n    status: todo',
  'files:\n  /Trip/map.png: {Status: Done}\nkeep: 1',
  'files:\n  map.png:\nkeep: 2',
  'files:\n  Trip/map.png:\n    rating: 3\n  map.png:\n    rating: 4',
  'files: {}\n# a comment\ndue: 2026-12-01',
  'files:\n  "name: with colon.png":\n    x: 1',
];
const NAMES: string[][] = [['map.png', '/Trip/map.png', 'Trip/map.png'], ['/Trip/map.png', 'Trip/map.png'], ['name: with colon.png', '/name: with colon.png'], ['new.jpg', '/new.jpg']];
const KEYS = ['status', 'Status', 'tags', 'rating', 'new_one', 'x'];
const VALUES: unknown[] = ['done', 'true', '007', 'a: b', '---', 'two\nlines', ' padded ', 3, true, ['p', 'q'], null];

const page = fc.record({ header: fc.constantFrom(...HEADERS), body: fc.constantFrom('', '# T\n', '# T\n\n---\nmore\n'), crlf: fc.boolean() }).map(({ header, body, crlf }) => {
  const t = header === null ? body : `---\n${header}${header ? '\n' : ''}---\n${body}`;
  return crlf ? t.replace(/\n/g, '\r\n') : t;
});
// one change names each attribute once (`status` and `Status` in one change would contradict each other)
const attrs = fc
  .dictionary(fc.constantFrom(...KEYS), fc.constantFrom(...VALUES), { minKeys: 1, maxKeys: 3 })
  .map((d) => Object.fromEntries(Object.entries(d).filter(([k], i, all) => all.findIndex(([x]) => x.toLowerCase() === k.toLowerCase()) === i)));

const headerOf = (text: string): Record<string, unknown> => {
  const m = FM.exec(text);
  if (!m) return {};
  const d = YAML.parseDocument(m[1] ?? '', { uniqueKeys: true });
  if (d.errors.length) throw new Error(`the header does not read as YAML: ${d.errors[0]!.message}`);
  return (d.toJS() ?? {}) as Record<string, unknown>;
};
const bodyOf = (text: string): string => {
  const m = FM.exec(text);
  return m ? text.slice(m[0].length) : text;
};
const ci = (o: Record<string, unknown> | null, k: string): unknown => {
  const hit = o ? Object.keys(o).find((x) => x.toLowerCase() === k.toLowerCase()) : undefined;
  return hit === undefined ? undefined : o![hit];
};

test('setFileEntryText: the attributes read back, other files and properties and the body stay, and the same again does nothing', () => {
  fc.assert(
    fc.property(page, fc.constantFrom(...NAMES), fc.array(attrs, { minLength: 1, maxLength: 3 }), (original, names, changes) => {
      let text = original;
      for (const change of changes) {
        const before = text;
        const h0 = headerOf(before);
        let after: string;
        try {
          after = setFileEntryText(before, names, change);
        } catch (e) {
          throw new Error(`threw ${(e as Error).message}\n(page ${JSON.stringify(before)}, names ${JSON.stringify(names)}, attrs ${JSON.stringify(change)})`);
        }
        const problems: string[] = [];
        let h: Record<string, unknown> = {};
        try {
          h = headerOf(after);
        } catch (e) {
          problems.push((e as Error).message);
        }
        const entry = readFileEntry(after, names);
        for (const [k, v] of Object.entries(change)) {
          if (v === null) {
            if (ci(entry, k) !== undefined) problems.push(`${k} is still there after removing it`);
          } else if (JSON.stringify(ci(entry, k)) !== JSON.stringify(v)) problems.push(`${k} reads back as ${JSON.stringify(ci(entry, k))}, not ${JSON.stringify(v)}`);
        }
        if (entry) {
          const ks = Object.keys(entry).map((k) => k.toLowerCase());
          if (new Set(ks).size !== ks.length) problems.push(`an attribute is in the entry twice in other capitals: ${Object.keys(entry)}`);
        }
        // the other files' entries, and the other properties of the page, stay as they were
        const files0 = (h0.files ?? {}) as Record<string, unknown>;
        const files1 = (h.files ?? {}) as Record<string, unknown>;
        const mine = names.find((n) => n in files0) ?? names[0]!;
        for (const [n, v] of Object.entries(files0)) if (n !== mine && !names.includes(n) && JSON.stringify(files1[n]) !== JSON.stringify(v)) problems.push(`the entry of ${n} changed`);
        for (const [k, v] of Object.entries(h0)) if (k !== 'files' && JSON.stringify(h[k]) !== JSON.stringify(v)) problems.push(`${k} changed`);
        if (bodyOf(after) !== bodyOf(before)) problems.push('the body changed');
        if (before.includes('\r\n') && /(^|[^\r])\n/.test(after)) problems.push('a \\r\\n page got a bare \\n');
        if (setFileEntryText(after, names, change) !== after) problems.push('the same change again changed the page');
        if (problems.length) throw new Error(`${problems.join('\n')}\n--- ${JSON.stringify(before)}\n+++ ${JSON.stringify(after)}\n(names ${JSON.stringify(names)}, attrs ${JSON.stringify(change)})`);
        text = after;
      }
    }),
    opts,
  );
  expect(true).toBe(true);
});
