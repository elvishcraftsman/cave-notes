/**
 * The property editor's own writer: `${=this.name}` boxes write what is typed into the page's header with
 * `setFrontmatterValue` (packages/editor/src/attrInputs.ts), which edits lines rather than rewriting the YAML, so the rest of
 * the header stays exactly as written. Random headers and typed values check that the header still reads as YAML, the value
 * reads back as typed (in the box, and as data for the index), nothing else changes, and typing the same again does nothing.
 * Not part of `npm test`: `npm run harden` (see README.md).
 */
import { expect, test } from 'vitest';
import fc from 'fast-check';
import YAML from 'yaml';
import { EditorState } from '@codemirror/state';
import { frontmatterValue, inputKey, setFrontmatterValue } from '../src/attrInputs';

const runs = Number(process.env.HARDEN_RUNS) || 2000;
const opts = { numRuns: runs, ...(process.env.HARDEN_SEED ? { seed: Number(process.env.HARDEN_SEED), path: process.env.HARDEN_PATH } : {}) };

const HEADERS = [
  null,
  '',
  'cash: 12.50',
  'Cash: 3 # a comment\ntags: [a, b]\n# a comment line\ndue: 2026-12-01',
  'list:\n  - one\n  - two\nafter: x',
  'block: |\n  line one\n  line two\ncash: 1',
  'children:\n  cash: 5\n  status: todo\nstatus: open',
  '"opening cash": 100\nurl: http://example.com/a:b',
  "quoted: 'it''s'\nempty:\nnote: \"x: y\"",
  'list2:\n- a\n- b\ncash: 2',
  'cash  : 1\ntags: [a,\n  b]\nx: 1',
  "'single key': 2\n\"esc\\\"q\": 3",
  'nested:\n  deep:\n    cash: 9\ncash: 1',
  'text: >\n  folded\n  more\n\nafter: 2',
  'map: {a: 1, b: 2}\nCASH: 4',
];
const BODIES = ['', '# Title\n', 'Spent ${=this.cash} so far.\n\n---\n\nmore\n'];
const KEYS = ['cash', 'Cash', 'status', 'tags', 'new', 'opening cash', 'url', 'list', 'block', 'empty', 'note', 'a:b', '#hash', "it's", 'with-dash', ' lead', 'single key', 'esc"q', 'text', 'map', 'CASH', 'x'];
const TYPED = ['5', '12.50', '-3', '.5', '007', '1e3', 'true', 'no', 'null', '~', '', '   ', 'done', 'two words', 'a: b', 'x # y', '#tag', '- item', '[x]', '{a}', '"quoted"', "it's", '---', '...', '%', '@', '`', '*star', '&a', '!t', '|', '>', 'line\nbreak', 'tab\there', '日本', '🙂', '${=this.cash}', 'trailing  '];

const page = fc.record({ header: fc.constantFrom(...HEADERS), body: fc.constantFrom(...BODIES) }).map(({ header, body }) => (header === null ? body : `---\n${header}${header ? '\n' : ''}---\n${body}`));

const FM = /^---[ \t]*\n(?:([\s\S]*?)\n)??(?:---|\.\.\.)[ \t]*(?:\n|$)/;
function header(text: string): Record<string, unknown> | null {
  const m = FM.exec(text);
  if (!m) return null;
  const doc = YAML.parseDocument(m[1] ?? '', { uniqueKeys: true });
  if (doc.errors.length) throw new Error(`the header does not read as YAML: ${doc.errors[0]!.message}`);
  return (doc.toJS() ?? {}) as Record<string, unknown>;
}
const body = (text: string): string => {
  const m = FM.exec(text);
  return m ? text.slice(m[0].length) : text;
};
const lookup = (h: Record<string, unknown> | null, key: string): [string | undefined, unknown] => {
  const k = h ? Object.keys(h).find((x) => x.toLowerCase() === key.toLowerCase()) : undefined;
  return [k, k === undefined ? undefined : h![k]];
};
/** What the index should read for a typed value: a number typed as a number, else the text (spaces at the ends trimmed). */
function expected(typed: string): unknown {
  const t = typed.replace(/[\r\n\t]+/g, ' ').trim();
  if (t === '') return null;
  if (/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(t)) return Number(t);
  return t;
}

const apply = (text: string, key: string, typed: string): string => {
  const s = EditorState.create({ doc: text });
  return s.update({ changes: setFrontmatterValue(s, key, typed) }).state.doc.toString();
};

test('a typed value: the header still reads, the value reads back as typed, nothing else changes, the same again does nothing', () => {
  fc.assert(
    fc.property(page, fc.array(fc.tuple(fc.constantFrom(...KEYS), fc.constantFrom(...TYPED)), { minLength: 1, maxLength: 4 }), (original, steps) => {
      let text = original;
      for (const [key, typed] of steps) {
        const before = text;
        let h0: Record<string, unknown> | null;
        try {
          h0 = header(before);
        } catch {
          return; // a header that was already broken is not this writer's doing
        }
        const after = apply(before, key, typed);
        const problems: string[] = [];
        let h: Record<string, unknown> | null = null;
        try {
          h = header(after);
        } catch (e) {
          problems.push((e as Error).message);
        }
        if (!h) problems.push('there is no header after writing');
        else {
          const [k, v] = lookup(h, key);
          if (k === undefined) problems.push(`${key} is not in the header`);
          else if (JSON.stringify(v) !== JSON.stringify(expected(typed))) problems.push(`${key} reads as ${JSON.stringify(v)}, typed ${JSON.stringify(typed)}`);
          for (const [ok, ov] of Object.entries(h0 ?? {})) {
            if (ok.toLowerCase() === key.toLowerCase()) continue;
            if (JSON.stringify(h[ok]) !== JSON.stringify(ov)) problems.push(`${ok} changed from ${JSON.stringify(ov)} to ${JSON.stringify(h[ok])}`);
          }
          const names = Object.keys(h).map((x) => x.toLowerCase());
          if (names.filter((x) => x === key.toLowerCase()).length > 1) problems.push(`${key} is in the header twice`);
        }
        const shown = frontmatterValue(EditorState.create({ doc: after }).doc, key);
        const t = typed.replace(/[\r\n\t]+/g, ' ').trim();
        if (shown !== t && !(t.startsWith('${=') && shown === '')) problems.push(`the box shows ${JSON.stringify(shown)}, typed ${JSON.stringify(typed)}`);
        if (body(after) !== body(before)) problems.push('the body changed');
        if (apply(after, key, typed) !== after && shown === t) problems.push('typing the same again changed the page');
        if (problems.length) throw new Error(`${problems.join('\n')}\n--- ${JSON.stringify(before)}\n+++ ${JSON.stringify(after)}\n(key ${JSON.stringify(key)}, typed ${JSON.stringify(typed)})`);
        text = after;
      }
    }),
    opts,
  );
  expect(true).toBe(true);
});

test('inputKey: only `=this.name` and `=this["name"]` are inputs', () => {
  fc.assert(
    fc.property(fc.string({ maxLength: 30 }), (s) => {
      const k = inputKey(s);
      if (k === null) return;
      if (!/^\s*=\s*this/.test(s)) throw new Error(`${JSON.stringify(s)} became an input for ${JSON.stringify(k)}`);
      if (k === '' || /[\r\n]/.test(k)) throw new Error(`${JSON.stringify(s)} names ${JSON.stringify(k)}`);
    }),
    { numRuns: 5000 },
  );
});
