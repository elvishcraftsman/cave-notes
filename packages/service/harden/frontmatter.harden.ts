/**
 * The app's own frontmatter writer (`setFrontmatterValue`), which rules, views and the property editor use to change one
 * property of a page. Random pages (no header, an empty one, comments, CRLF, lists, nested maps, `...` as the end) get random
 * changes, with values chosen to look like other things (`"true"`, `"007"`, `"a: b"`, `"---"`, new lines, `#`).
 * Not part of `npm test`: `npm run harden` here or at the repository root (see README.md).
 */
import { expect, test } from 'vitest';
import fc from 'fast-check';
import YAML from 'yaml';
import { setFrontmatterValue } from '../src/service';

const FM = /^---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)??(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
const runs = Number(process.env.HARDEN_RUNS) || 1500;
const opts = { numRuns: runs, ...(process.env.HARDEN_SEED ? { seed: Number(process.env.HARDEN_SEED), path: process.env.HARDEN_PATH } : {}) };

const HEADERS = [
  null,
  '',
  'status: todo',
  'status: todo # what it is now\ntags: [a, b]\n# a comment line\ndue: 2026-12-01',
  'Status: Todo\ntitle: "x: y"',
  'nested:\n  a: 1\n  b: two\nlist:\n  - one\n  - two',
  'multi: |\n  line one\n  line two\nafter: 1',
  "quoted: 'single'\nn: 007\nyes: yes",
];
const BODIES = ['', '# Title\n', '# Title\n\nText with --- inside.\n---\nmore\n', 'no newline at the end', '\n\n# After blank lines\n'];
const KEYS = ['status', 'Status', 'due', 'tags', 'new', 'nested.a', 'nested.c', 'title', 'multi', 'with-dash', 'under_score'];
const VALUES: Array<string | number | boolean | string[] | null> = [
  'done', 'true', 'false', 'null', '007', '1e3', '2026-12-08', 'a: b', '- item', '#not a comment', 'x # y', '---', '...', 'two\nlines', 'ends with ---\n---', ' padded ', '', "it's", 'say "hi"', '[x]', '{a: 1}', '日本語', '🙂', '\\back', '%tag', '@at', '`tick`', '*star', '&anchor', '!tag', '|pipe', '>gt',
  3, 0, -2.5, true, false, ['a', 'b'], ['x: y', '- z'], [], null,
];

const page = fc.record({ header: fc.constantFrom(...HEADERS), body: fc.constantFrom(...BODIES), crlf: fc.boolean(), dots: fc.boolean() }).map(({ header, body, crlf, dots }) => {
  const eol = crlf ? '\r\n' : '\n';
  const fix = (s: string): string => s.replace(/\n/g, eol);
  return header === null ? fix(body) : fix(`---\n${header}${header ? '\n' : ''}${dots ? '...' : '---'}\n${body}`);
});
const change = fc.tuple(fc.constantFrom(...KEYS), fc.constantFrom(...VALUES));

/** The YAML of the header as data, or null when there is none. */
function headerOf(text: string): Record<string, unknown> | null {
  const m = FM.exec(text);
  if (!m) return null;
  const doc = YAML.parseDocument(m[1] ?? '');
  if (doc.errors.length) throw new Error(`the header does not read as YAML any more: ${doc.errors[0]!.message}`);
  return (doc.toJS() ?? {}) as Record<string, unknown>;
}
const bodyOf = (text: string): string => {
  const m = FM.exec(text);
  return m ? text.slice(m[0].length) : text;
};
/** A value by its path, names compared without regard to capitals (as Cave Notes reads them). */
const getIn = (o: unknown, path: string[]): unknown =>
  path.reduce<unknown>((x, k) => {
    if (!x || typeof x !== 'object') return undefined;
    const hit = Object.keys(x).find((n) => n.toLowerCase() === k.toLowerCase());
    return hit === undefined ? undefined : (x as Record<string, unknown>)[hit];
  }, o);

test('setFrontmatterValue: the value reads back exactly, nothing else in the page changes, and doing it again changes nothing', () => {
  fc.assert(
    fc.property(page, fc.array(change, { minLength: 1, maxLength: 4 }), (original, changes) => {
      let text = original;
      const problems: string[] = [];
      for (const [key, value] of changes) {
        const before = text;
        const beforeHeader = headerOf(before) ?? {};
        let after: string;
        try {
          after = setFrontmatterValue(before, key, value as never);
        } catch (e) {
          problems.push(`threw: ${(e as Error).message}`);
          break;
        }
        const header = headerOf(after);
        const path = key.split('.');
        if (value === null) {
          if (header && getIn(header, path) !== undefined) problems.push(`${key} is still there after removing it`);
        } else {
          if (!header) problems.push(`no header after setting ${key}`);
          else if (JSON.stringify(getIn(header, path)) !== JSON.stringify(value)) problems.push(`${key} reads back as ${JSON.stringify(getIn(header, path))}, not ${JSON.stringify(value)}`);
        }
        // every other top-level property keeps its value
        for (const [k, v] of Object.entries(beforeHeader)) {
          if (k.toLowerCase() === path[0]!.toLowerCase()) continue;
          if (JSON.stringify(header?.[k]) !== JSON.stringify(v)) problems.push(`${k} changed from ${JSON.stringify(v)} to ${JSON.stringify(header?.[k])}`);
        }
        // the same name in other capitals is the same property in Cave Notes: there must not be two of it
        if (header) {
          const names = Object.keys(header).map((k) => k.toLowerCase());
          const had = Object.keys(beforeHeader).map((k) => k.toLowerCase());
          for (const n of new Set(names)) if (names.filter((x) => x === n).length > 1 && had.filter((x) => x === n).length < 2) problems.push(`two properties called ${n} in different capitals`);
        }
        if (bodyOf(after) !== bodyOf(before)) problems.push(`the body changed: ${JSON.stringify(bodyOf(before))} -> ${JSON.stringify(bodyOf(after))}`);
        if (before.includes('\r\n') && !/(^|[^\r])\n/.test(before) && /(^|[^\r])\n/.test(after)) problems.push('the page used \\r\\n, and the header now has bare \\n');
        if (setFrontmatterValue(after, key, value as never) !== after) problems.push(`setting ${key} again changed the page`);
        if (problems.length) {
          problems.push(`--- ${JSON.stringify(before)}\n+++ ${JSON.stringify(after)}`);
          break;
        }
        text = after;
      }
      if (problems.length) throw new Error(`${problems.join('\n')}\n(page ${JSON.stringify(original)}, changes ${JSON.stringify(changes)})`);
    }),
    opts,
  );
  expect(true).toBe(true);
});

test('setFrontmatterValue: a header that is not YAML is refused in words and left as it is', () => {
  const BAD = ['---\nstatus: [unclosed\n---\n# T\n', '---\n- a list\n- not a map\n---\n', '---\nkey: value\n  bad indent: 1\n---\n', '---\n"unterminated: x\n---\n'];
  fc.assert(
    fc.property(fc.constantFrom(...BAD), change, (text, [key, value]) => {
      try {
        setFrontmatterValue(text, key, value as never);
      } catch (e) {
        if ((e as { code?: string }).code !== 'BAD_FRONTMATTER') throw new Error(`threw ${(e as Error).message}`);
        return;
      }
      throw new Error(`changed an unreadable header: ${JSON.stringify(text)}`);
    }),
    { numRuns: 200 },
  );
});
