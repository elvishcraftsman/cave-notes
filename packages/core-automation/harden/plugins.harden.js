/**
 * Plugins, buttons and update_pages: the ways a person (or a page) starts a rule by hand, and the action that writes to
 * pages a query finds. Not part of `npm test`: `npm run harden` (see README.md).
 *
 * - runPlugin, given random text, selections, cursors and hostile answers, never throws, never writes to the workspace,
 *   gives back the text unchanged when it fails, and its text steps do what they say (trim_lines and heading_shift
 *   never touch a fenced code block's `#` lines; running a tidy twice changes nothing the second time).
 * - runButton refuses what it must (no such rule, switched off, not a button, another computer, no page) and otherwise
 *   changes only the properties the rule names, on the page holding the button.
 * - update_pages, with page values chosen to break the query (`Acme" -kind:x`, `x OR kind:person`, `a,b`, `>0`, `..`,
 *   empty), touches exactly the pages whose value matches, never the page that started it, at most `limit`, and only
 *   the properties it sets; run again it finds nothing to do.
 */
import { test } from 'node:test';
import fc from 'fast-check';
import { World, FakeWorkspace, makeEngine, splitFront } from '../test/helpers.js';
import { renderQuery } from '../src/expr.js';
import { parseQuery } from '../../core-index/src/query.js';
import { harden } from './events.js';

const fail = (problems, context) => {
  if (problems.length) throw new Error(`${problems.join('\n')}\n--- ${context}`);
};

// ------------------------------------------------------------------ hostile values

/** Text a page's title or property could hold, chosen to be read as query syntax if it is put into a query as it is. */
const HOSTILE = ['Acme', 'Acme Corp', 'Acme" -kind:person "', 'x OR kind:person', 'a,b', '>0', '<2026-01-01', 'a..z', '-Acme', 'kind:person', '(Acme)', 'back\\slash', 'quote"in', 'OR', 'Ünïcödé', '日本', 'emoji 🙂', ' padded ', 'tab\there', 'new\nline', '$this', '${this.title}', '""', "'single'"];
const hostile = fc.oneof({ weight: 3, arbitrary: fc.constantFrom(...HOSTILE) }, { weight: 1, arbitrary: fc.string({ minLength: 1, maxLength: 12 }) });

// ------------------------------------------------------------------ runPlugin

const LINES = ['# Title', '## Notes', '###### Six', '#nospace', 'text   ', 'text\t', '', '- [ ] task  ', '> quote ', 'tab\there'];
const CODE = ['```bash', '# a comment in code', 'echo hi   ', '```', '~~~', '## not a heading', '~~~'];
const textArb = fc
  .record({ parts: fc.array(fc.oneof({ weight: 6, arbitrary: fc.constantFrom(...LINES).map((l) => [l]) }, { weight: 1, arbitrary: fc.constant(CODE.slice(0, 4)) }, { weight: 1, arbitrary: fc.constant(CODE.slice(4)) }), { maxLength: 12 }), crlf: fc.boolean() })
  .map(({ parts, crlf }) => parts.flat().join(crlf ? '\r\n' : '\n'));
const answer = fc.oneof(fc.constant(undefined), fc.constant(null), fc.integer({ min: -10, max: 10 }), fc.constantFrom('2', '-1', 'x', '', '1e3', '__proto__'), fc.constant({ toString: 'x' }), fc.constant([1, 2]), fc.double());
const cursor = fc.oneof(fc.constant(null), fc.integer({ min: -5, max: 400 }), fc.constantFrom(Number.NaN, Infinity, '3', 2.5));

const PLUGINS = `
  - id: tidy
    on: { plugin: "Tidy" }
    do:
      - transform_text: { steps: [ trim_lines ] }
  - id: shift
    on: { plugin: "Shift headings" }
    ask:
      by: { type: number, default: 1, min: -6, max: 6 }
    do:
      - transform_text: { steps: [ { heading_shift: { by: "\${ask.by}" } } ] }
  - id: swap
    on: { plugin: "Swap" }
    ask:
      find: { type: text, default: "x" }
    do:
      - transform_text: { steps: [ { regex: { find: "\${ask.find}", replace: "y" } } ] }
`;

/** The lines of fenced code blocks, in order (the fences too). */
function codeOf(text) {
  const out = [];
  let fence = null;
  for (const l of text.split(/\r?\n/)) {
    const m = /^ {0,3}(`{3,}|~{3,})/.exec(l);
    if (fence) {
      out.push(l);
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length) fence = null;
    } else if (m) {
      out.push(l);
      fence = m[1];
    }
  }
  return out;
}

test('runPlugin: hostile answers and cursors, any text: no throw, no writes, failures leave the text, code blocks keep their # lines', { timeout: 10 * 60_000 }, async () => {
  await harden(
    fc.tuple(fc.constantFrom('tidy', 'shift', 'swap', 'nope'), textArb, fc.boolean(), fc.dictionary(fc.constantFrom('by', 'find', '__proto__', 'constructor'), answer), cursor),
    async ([id, text, selection, answers, cur]) => {
      const w = new World();
      const ws = new FakeWorkspace(w, { 'P.md': '# P\n' });
      const { engine } = await makeEngine(w, ws, `rules:${PLUGINS}`);
      const problems = [];
      let r;
      try {
        r = await engine.runPlugin(id, { path: 'P.md', text, selection, answers, cursor: cur });
      } catch (e) {
        fail([`runPlugin threw: ${e.stack}`], JSON.stringify({ id, text, answers }));
      }
      if (!['done', 'failed', 'skipped', 'refused'].includes(r.status)) problems.push(`status ${r.status}`);
      if (typeof r.text !== 'string') problems.push(`text is ${typeof r.text}`);
      if (r.changed !== (r.text !== text)) problems.push('changed does not say whether the text changed');
      if ((r.status === 'failed' || r.status === 'refused') && r.text !== text) problems.push(`${r.status}, yet the text changed`);
      if (id === 'nope' && r.status !== 'refused') problems.push('an unknown plugin was not refused');
      if (ws.text('P.md') !== '# P\n' || ws.paths().length !== 1) problems.push('a plugin wrote to the workspace');
      if (Object.prototype.polluted !== undefined || {}.by !== undefined) problems.push('answers polluted Object.prototype');
      if (r.status === 'done' && (id === 'tidy' || id === 'shift')) {
        const before = codeOf(text);
        const after = codeOf(r.text);
        if (id === 'shift' && JSON.stringify(before) !== JSON.stringify(after)) problems.push(`heading_shift changed a code block:\n${before.join('|')}\n${after.join('|')}`);
        if (r.text.split(/\r?\n/).length !== text.split(/\r?\n/).length) problems.push('the number of lines changed');
        if (text.includes('\r\n') && /(^|[^\r])\n/.test(r.text)) problems.push('\\r\\n line endings were lost');
      }
      if (id === 'tidy' && r.status === 'done') {
        const again = await engine.runPlugin('tidy', { path: 'P.md', text: r.text });
        if (again.changed) problems.push('tidying twice changed the text the second time');
      }
      fail(problems, JSON.stringify({ id, text, selection, answers, cur, out: r.text, status: r.status, detail: r.detail }));
    },
    400,
  );
});

// ------------------------------------------------------------------ runButton

test('runButton: refuses what it must, and otherwise changes only the named properties of the page holding the button', { timeout: 10 * 60_000 }, async () => {
  const rules = (enabled, device) => `rules:
  - id: done
    ${enabled ? '' : 'enabled: false\n    '}${device ? `device: ${device}\n    ` : ''}where: kind:task
    on: button
    do:
      - set_property: { status: done, closed_by: "\${this.title}" }
  - id: change
    where: kind:task
    on: { change: status }
    do: [ { log: "changed" } ]
`;
  await harden(
    fc.record({ id: fc.constantFrom('done', 'change', 'missing'), enabled: fc.boolean(), device: fc.constantFrom(null, 'other'), path: fc.constantFrom('T.md', 'N.md', null, 'Gone.md', '../T.md'), title: hostile, status: fc.constantFrom('todo', 'done') }),
    async ({ id, enabled, device, path, title, status }) => {
      const w = new World();
      const files = {
        'T.md': `---\nkind: task\nstatus: ${status}\nkeep: 1\n---\n# ${title.replace(/\n/g, ' ')}\n\nBody text.\n`,
        'N.md': '---\nkind: note\n---\n# N\n',
        'Other.md': '---\nkind: task\nstatus: todo\n---\n# Other\n',
      };
      const ws = new FakeWorkspace(w, files);
      const { engine } = await makeEngine(w, ws, rules(enabled, device));
      const problems = [];
      let r;
      try {
        r = await engine.runButton(id, path);
      } catch (e) {
        fail([`runButton threw: ${e.stack}`], JSON.stringify({ id, path }));
      }
      const mustRefuse = id !== 'done' || !enabled || device === 'other' || path === null;
      if (mustRefuse && r.status !== 'refused') problems.push(`expected refused, got ${r.status} (${r.detail})`);
      for (const p of ['N.md', 'Other.md']) if (ws.text(p) !== files[p]) problems.push(`${p} changed`);
      const t = ws.text('T.md');
      if (mustRefuse || path !== 'T.md') {
        if (t !== files['T.md']) problems.push('T.md changed though the button was not for it');
      } else {
        const { front, body } = splitFront(t);
        const want = splitFront(files['T.md']);
        if (body !== want.body) problems.push('the body of the page changed');
        if (front.keep !== 1 || front.kind !== 'task') problems.push('a property the rule does not name changed');
        if (front.status !== 'done') problems.push(`status is ${front.status}`);
        for (const k of Object.keys(front)) if (!['kind', 'status', 'keep', 'closed_by'].includes(k)) problems.push(`a property appeared: ${k}`);
      }
      if (ws.paths().join() !== 'N.md,Other.md,T.md') problems.push(`pages changed: ${ws.paths()}`);
      fail(problems, JSON.stringify({ id, enabled, device, path, title, status, result: r }));
    },
    300,
  );
});

// ------------------------------------------------------------------ update_pages

test('renderQuery: a value from a page is one value of the query, never more syntax', { timeout: 10 * 60_000 }, async () => {
  await harden(
    fc.tuple(hostile, fc.constantFrom('kind:person org:"${this.title}"', 'kind:person org:${this.title}', '${this.title} kind:person', 'kind:person (org:${this.title})')),
    async ([title, template]) => {
      let q;
      try {
        q = renderQuery(template, { this: { title } });
      } catch (e) {
        if (title.trim() === '' && /is empty/.test(e.message)) return; // refused, as it should be
        if (e.name !== 'Error') throw new Error(`threw ${e.name}: ${e.message}`);
        throw new Error(`refused a value it can quote: ${e.message} (${JSON.stringify(title)}, ${template})`);
      }
      if (title.trim() === '') throw new Error(`an empty value was put into ${JSON.stringify(q)}`);
      // a group the template itself writes, `( … )`, is looked inside
      const flat = (list) => list.flatMap((t) => (t.type === 'group' && template.includes('(') ? flat(t.children) : [t]));
      const terms = flat(parseQuery(q).terms);
      const attr = terms.filter((t) => t.type === 'attr');
      const kind = attr.find((t) => t.key === 'kind');
      const problems = [];
      if (!kind || kind.negated || JSON.stringify(kind.values) !== '["person"]') problems.push('kind:person was changed');
      if (template.startsWith('${')) {
        const text = terms.filter((t) => t.type === 'text');
        if (attr.length !== 1 || text.length !== 1 || text[0].negated || text[0].value !== title) problems.push(`the title did not stay one word of text: ${JSON.stringify(terms)}`);
      } else {
        const org = attr.filter((t) => t.key === 'org');
        if (attr.length !== 2 || org.length !== 1) problems.push(`terms were added or lost: ${JSON.stringify(terms)}`);
        else if (org[0].negated || org[0].kind !== 'any' || JSON.stringify(org[0].values) !== JSON.stringify([title])) problems.push(`org is not exactly the title: ${JSON.stringify(org[0])}`);
      }
      if (terms.some((t) => t.type === 'or' || t.type === 'group' || t.type === 'not') && !template.includes('(')) problems.push(`grouping appeared: ${JSON.stringify(terms)}`);
      fail(problems, `${template} with ${JSON.stringify(title)} -> ${q}`);
    },
    1500,
  );
});

test('update_pages: hostile titles reach exactly the pages they name, never the rest', { timeout: 10 * 60_000 }, async () => {
  await harden(
    fc.record({ title: hostile, orgs: fc.array(fc.oneof(hostile, fc.constantFrom('Acme', 'Other')), { minLength: 1, maxLength: 6 }), limit: fc.integer({ min: 1, max: 8 }) }),
    async ({ title, orgs, limit }) => {
      const w = new World();
      const y = (s) => JSON.stringify(s);
      const files = { 'Org.md': `---\nkind: org\nlabel: ${y(title)}\nstatus: closed\n---\n# Org\n` };
      orgs.forEach((o, i) => (files[`P${i}.md`] = `---\nkind: person\norg: ${y(o)}\n---\n# P${i}\n\nnotes\n`));
      const ws = new FakeWorkspace(w, files);
      // the fake host matches a query by the real query language's terms (attr "any" values, negation), nothing else
      const { engine, host } = await makeEngine(w, ws, `rules:
  - id: r
    where: kind:org
    on: button
    do:
      - update_pages:
          where: kind:person org:"\${this.label}"
          set: { org_status: "\${this.status}" }
          limit: ${limit}
`);
      host.search = async (query) => {
        const terms = parseQuery(query).terms;
        const paths = [];
        for (const p of ws.paths()) {
          const { front } = splitFront(ws.text(p));
          const ok = terms.every((t) => {
            if (t.type !== 'attr' || t.kind !== 'any') return false; // anything else is a sign the query was broken into
            const have = front[t.key];
            const hit = have !== undefined && t.values.some((v) => String(have).toLowerCase() === v.toLowerCase());
            return t.negated ? !hit : hit;
          });
          if (ok) paths.push(p);
        }
        return { paths, errors: [] };
      };
      const problems = [];
      const r1 = await engine.runButton('r', 'Org.md');
      const want = orgs.map((o, i) => [`P${i}.md`, o]).filter(([, o]) => o.toLowerCase() === title.toLowerCase()).map(([p]) => p);
      const changed = ws.paths().filter((p) => ws.text(p) !== files[p]);
      if (title.trim() === '') {
        if (changed.length) problems.push(`an empty name changed ${changed}`);
        if (r1.status !== 'failed') problems.push(`an empty name should fail the run, got ${r1.status}`);
      } else {
        if (changed.includes('Org.md')) problems.push('the page that started it was changed');
        for (const p of changed) if (!want.includes(p)) problems.push(`${p} (org ${JSON.stringify(files[p])}) was changed`);
        if (changed.length !== Math.min(want.length, limit)) problems.push(`changed ${changed.length} pages, expected ${Math.min(want.length, limit)} of ${want.length}`);
        for (const p of changed) {
          const a = splitFront(ws.text(p));
          const b = splitFront(files[p]);
          if (a.body !== b.body) problems.push(`${p}: the body changed`);
          if (a.front.org_status !== 'closed' || a.front.org !== b.front.org || a.front.kind !== 'person' || Object.keys(a.front).length !== 3) problems.push(`${p}: properties ${JSON.stringify(a.front)}`);
        }
        const r2 = await engine.runButton('r', 'Org.md');
        if (want.length <= limit && r2.status !== 'skipped') problems.push(`run again: ${r2.status} (${r2.detail})`);
      }
      fail(problems, JSON.stringify({ title, orgs, limit, r1 }));
    },
    600,
  );
});
