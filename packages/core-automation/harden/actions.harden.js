/**
 * The actions that change a page's text, given random Markdown pages (frontmatter or not, \n or \r\n, headings, nested
 * tasks, tasks and headings inside code blocks): each one changes only what it says, keeps the frontmatter and the
 * line endings, never writes into a code block, and finds its work done when it runs again (two computers may both
 * run it). Also: what a script hands back, and what reaches a shell command, when page values are hostile.
 * Not part of `npm test`: `npm run harden` (see README.md).
 */
import { test } from 'node:test';
import fc from 'fast-check';
import YAML from 'yaml';
import { World, FakeWorkspace, makeEngine } from '../test/helpers.js';
import { harden } from './events.js';

// ------------------------------------------------------------------ random Markdown pages

const LINES = ['# Title', '## Notes', '## Tasks', '### Sub', 'Some text.', '', '', '- [ ] water plants', '- [ ] call Bob', '  - [ ] buy soil', '    more about soil', '- [x] done already', '* [ ] star task', '- [ ] Notes', '- item', '> quote', 'tab\there', '## Tasks #', 'trailing   '];
const CODE = ['```', '- [ ] not a task, in code', '# not a heading, in code', '## Notes', '```'];
const body = fc.array(fc.oneof({ weight: 8, arbitrary: fc.constantFrom(...LINES).map((l) => [l]) }, { weight: 1, arbitrary: fc.constant(CODE) }), { maxLength: 14 }).map((parts) => parts.flat());
const front = fc.oneof(fc.constant(null), fc.constant('type: task\nlist: [a, b]'), fc.constant('title: "x: y"\n# a comment\nn: 1'));
const page = fc.record({ front, lines: body, crlf: fc.boolean(), endNl: fc.boolean() }).map(({ front: f, lines, crlf, endNl }) => {
  const eol = crlf ? '\r\n' : '\n';
  const text = [...(f ? ['---', ...f.split('\n'), '---'] : []), ...lines].join(eol);
  return endNl ? text + eol : text;
});

/** The frontmatter block as written (null without one). */
const frontOf = (text) => /^---\r?\n[\s\S]*?\r?\n---(?=\r?\n|$)/.exec(text)?.[0] ?? null;
/** The line numbers inside fenced code blocks (the fence lines included). */
function codeLines(text) {
  const out = new Set();
  let open = false;
  text.split(/\r?\n/).forEach((l, i) => {
    if (/^\s{0,3}(```|~~~)/.test(l)) {
      out.add(i);
      open = !open;
    } else if (open) out.add(i);
  });
  return out;
}
const lines = (text) => text.split(/\r?\n/);
/** What was added: the lines of `after` that are not in `before` (by count). */
function added(before, after) {
  const left = new Map();
  for (const l of lines(before)) left.set(l, (left.get(l) ?? 0) + 1);
  const out = [];
  lines(after).forEach((l, i) => {
    const k = left.get(l) ?? 0;
    if (k > 0) left.set(l, k - 1);
    else out.push({ line: l, at: i });
  });
  return out;
}
function sameEol(what, before, after, problems) {
  if (before.includes('\r\n') && /(^|[^\r])\n/.test(after)) problems.push(`${what}: the page used \\r\\n, but a bare \\n was written`);
  if (!before.includes('\r\n') && before.includes('\n') && after.includes('\r\n')) problems.push(`${what}: the page used \\n, but \\r\\n was written`);
}

async function engineWith(files, ruleYaml) {
  const w = new World();
  const ws = new FakeWorkspace(w, files);
  const { engine, host } = await makeEngine(w, ws, `rules:\n${ruleYaml}`);
  if (engine.problems.some((p) => p.level === 'error')) throw new Error(`the test's rule does not load: ${engine.problems.map((p) => p.message).join('; ')}`);
  return { w, ws, engine, host };
}
const run = async (engine, path) => (await engine.runNow('r', { dry: false, path }))[0];
const fail = (problems, context) => {
  if (problems.length) throw new Error(`${problems.join('\n')}\n--- ${context}`);
};

// ------------------------------------------------------------------ append_to_page

test('append_to_page: adds once, under the right heading, never into code, keeps the frontmatter and line endings', { timeout: 10 * 60_000 }, async () => {
  const text = fc.constantFrom('- [ ] new task', 'A new paragraph.', '- [ ] water plants', 'two\nlines', '#tag and (parens) [x] *stars*');
  const heading = fc.constantFrom(null, 'Notes', 'Tasks', 'Missing', 'Sub', 'a.b*c (d)');
  await harden(
    fc.tuple(page, text, heading),
    async ([pageText, add, h]) => {
      const { ws, engine } = await engineWith({ 'P.md': pageText }, `  - id: r\n    on: button\n    do: [ { append_to_page: ${JSON.stringify({ text: add, ...(h ? { heading: h } : {}) })} } ]\n`);
      const r1 = await run(engine, 'P.md');
      const once = ws.text('P.md');
      await run(engine, 'P.md');
      const twice = ws.text('P.md');
      const problems = [];
      if (r1.status === 'failed') problems.push(`failed: ${r1.detail}`);
      if (twice !== once) problems.push('a second run changed the page again');
      if (frontOf(once) !== frontOf(pageText)) problems.push('the frontmatter changed');
      sameEol('append', pageText, once, problems);
      const lf = (t) => t.replace(/\r\n/g, '\n');
      if (!lf(once).includes(add.trim())) problems.push('the text is not there');
      const code = codeLines(once);
      for (const a of added(pageText, once)) if (code.has(a.at) && a.line.trim() !== '') problems.push(`"${a.line}" was written inside a code block (line ${a.at + 1})`);
      if (h && !lf(pageText).includes(add.trim())) {
        // it is under the heading it names: after a heading line with that name (outside code), before the next one at its level or above
        const ls = lines(once);
        const first = ls.findIndex((l, i) => l.includes(add.split('\n')[0]) && !lines(pageText).includes(l) || (l.includes(add.split('\n')[0]) && i >= 0 && false));
        const at = first >= 0 ? first : ls.findIndex((l) => l.includes(add.split('\n')[0]));
        // walking up from the text: sub-sections of the heading (deeper headings) may come between, nothing else
        let k = at;
        let deepest = 7;
        let name = null;
        for (; k >= 0; k--) {
          if (code.has(k)) continue;
          const m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(ls[k]);
          if (!m) continue;
          if (m[1].length >= deepest) continue; // a sibling of a section already passed: part of the same parent
          name = m[2];
          if (name.toLowerCase() === h.toLowerCase()) break;
          deepest = m[1].length;
        }
        if (k < 0) problems.push(`the text is not under a heading "${h}" (nearest: ${name === null ? 'none' : `"${name}"`})`);
      }
      fail(problems, JSON.stringify({ pageText, add, heading: h, result: once }));
    },
    1500,
  );
});

// ------------------------------------------------------------------ copy_tasks

test('copy_tasks: carries every open task once, nothing from code blocks, and changes nothing else', { timeout: 10 * 60_000 }, async () => {
  await harden(
    fc.tuple(page, page, fc.constantFrom('copy', 'move'), fc.constantFrom(null, 'Tasks', 'Notes')),
    async ([src, dst, mode, h]) => {
      const { ws, engine } = await engineWith({ 'Src.md': src, 'Dst.md': dst }, `  - id: r\n    on: button\n    do: [ { copy_tasks: ${JSON.stringify({ from: 'Src', to: 'Dst', mode, ...(h ? { heading: h } : {}) })} } ]\n`);
      const r1 = await run(engine, 'Src.md');
      const s1 = ws.text('Src.md');
      const d1 = ws.text('Dst.md');
      await run(engine, 'Src.md');
      const problems = [];
      if (r1.status === 'failed') problems.push(`failed: ${r1.detail}`);
      if (ws.text('Dst.md') !== d1) problems.push('a second run changed the target again');
      if (ws.text('Src.md') !== s1) problems.push('a second run changed the source again');
      if (frontOf(d1) !== frontOf(dst)) problems.push("the target's frontmatter changed");
      if (frontOf(s1) !== frontOf(src)) problems.push("the source's frontmatter changed");
      sameEol('target', dst, d1, problems);
      sameEol('source', src, s1, problems);
      const srcCode = codeLines(src);
      const open = lines(src).map((l, i) => ({ l, i })).filter(({ l, i }) => /^\s*[-*+]\s+\[ \]\s+\S/.test(l) && !srcCode.has(i));
      for (const { l } of open) if (!d1.includes(l.trim())) problems.push(`the open task "${l.trim()}" was not carried over`);
      const inCode = lines(src).filter((l, i) => srcCode.has(i) && /\[ \]/.test(l));
      for (const a of added(dst, d1)) if (inCode.includes(a.line)) problems.push(`"${a.line.trim()}" was carried over from inside a code block`);
      const dCode = codeLines(d1);
      for (const a of added(dst, d1)) if (dCode.has(a.at) && a.line.trim() !== '') problems.push(`"${a.line}" was written inside a code block of the target`);
      if (mode === 'copy' && s1 !== src) problems.push('mode copy changed the source');
      if (mode === 'move') {
        const a = lines(src);
        const b = lines(s1);
        if (a.length !== b.length) problems.push('mode move changed the number of lines of the source');
        else a.forEach((l, i) => {
          const isOpen = open.some((o) => o.i === i);
          if (isOpen && b[i] !== l.replace('[ ]', '[>]')) problems.push(`mode move: line ${i + 1} should be marked [>]: ${JSON.stringify(b[i])}`);
          if (!isOpen && b[i] !== l) problems.push(`mode move changed line ${i + 1}, which is not an open task: ${JSON.stringify(l)} → ${JSON.stringify(b[i])}`);
        });
      }
      fail(problems, JSON.stringify({ src, dst, mode, heading: h, source: s1, target: d1 }));
    },
    1500,
  );
});

// ------------------------------------------------------------------ what a script hands back

const ANSWERS = [
  `return { props: JSON.parse('{"__proto__": {"polluted": "yes"}}') }`,
  `return JSON.parse('{"__proto__": {"polluted": "yes"}, "text": "new text"}')`,
  `return { props: { constructor: { prototype: { polluted: 'yes' } } } }`,
  `return { props: { toString: 'x', hasOwnProperty: 1, valueOf: null } }`,
  `return { props: { 'a\\nb': 1, '': 2, '---': 3, ' spaced ': 4, 'x: y': 5 } }`,
  `return { props: { a: { deep: { er: [1, { x: 2 }] } } } }`,
  `return { text: 12 }`,
  `return { text: null, props: null }`,
  `return { nope: 1 }`,
  `return 'x'.repeat(5e6)`,
  `return [1, 2, 3]`,
  `return { props: { a: 1e400, b: -0, c: NaN } }`,
];

test('whatever a script hands back, the engine refuses it in words or writes plain data: nothing on this side is polluted', { timeout: 10 * 60_000 }, async () => {
  const proto = Object.getOwnPropertyNames(Object.prototype).sort().join();
  for (const code of ANSWERS) {
    const { ws, engine } = await engineWith({ 'P.md': `---\na: x\n---\n# P\n` }, `  - id: r\n    on: button\n    do: [ { run_js: { code: ${JSON.stringify(code)}, timeout: 2000 } } ]\n`);
    let r;
    try {
      r = await run(engine, 'P.md');
    } catch (e) {
      throw new Error(`${code}: the engine threw: ${e.stack}`);
    }
    const problems = [];
    if (!r || !['done', 'failed', 'skipped'].includes(r.status)) problems.push(`answered ${JSON.stringify(r)}`);
    if (Object.getOwnPropertyNames(Object.prototype).sort().join() !== proto || ({}).polluted !== undefined) problems.push('Object.prototype was polluted');
    const text = ws.text('P.md');
    const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
    if (!m) problems.push(`the page has no readable frontmatter any more: ${JSON.stringify(text.slice(0, 200))}`);
    else {
      try {
        const f = YAML.parse(m[1]);
        if (f && Object.getPrototypeOf(f) !== Object.prototype) problems.push('the frontmatter object got a strange prototype');
        if (f && Object.prototype.hasOwnProperty.call(f, '__proto__')) problems.push('a property called __proto__ was written');
      } catch (e) {
        problems.push(`the frontmatter is not valid YAML any more: ${e.message}`);
      }
    }
    fail(problems, `${code}\nresult: ${JSON.stringify(r?.detail)}\npage: ${JSON.stringify(text.slice(0, 300))}`);
  }
});

// ------------------------------------------------------------------ what reaches a shell command

const hostile = fc.oneof(
  fc.constantFrom('$(touch /tmp/pwned)', '`id`', '"; rm -rf ~; echo "', "'; rm -rf ~; echo '", '| cat /etc/passwd', '&& curl evil', '\n rm -rf ~', '$HOME', '${HOME}', '%PATH%', '../../etc', '-rf', '--help', 'a b c', ' ', '\u0000x', '${this.a}'),
  fc.string({ maxLength: 20 }),
);

test('run_shell: the command line is exactly what the rule says; page values reach it only as environment variables, and argv keeps its shape', { timeout: 10 * 60_000 }, async () => {
  const COMMAND = 'echo "$CAVE_ATTR_A" ${this.a}';
  await harden(
    fc.tuple(hostile, hostile),
    async ([a, b]) => {
      const pageText = `---\n${YAML.stringify({ a, b }).trimEnd()}\n---\n# P\n`;
      const rule = `  - id: r\n    on: button\n    do:\n      - run_shell: { command: ${JSON.stringify(COMMAND)} }\n      - run_shell: { argv: ["printf", "%s|", "\${this.a}", "x\${this.b}y"] }\n`;
      const { engine, host } = await engineWith({ 'P.md': pageText }, rule);
      await run(engine, 'P.md');
      const problems = [];
      const [one, two] = host.shells;
      if (!one || !two) problems.push(`expected two shell runs, got ${host.shells.length}`);
      else {
        if (one.command !== COMMAND) problems.push(`the command line was changed to ${JSON.stringify(one.command)}`);
        if (one.template?.command !== COMMAND) problems.push('the command shown for approval is not the one written');
        if (!Array.isArray(two.argv) || two.argv.length !== 4) problems.push(`argv has ${two.argv?.length} parts, not 4: ${JSON.stringify(two.argv)}`);
        for (const s of [one, two]) {
          for (const [k, v] of Object.entries(s.env ?? {})) {
            if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) problems.push(`an environment variable has the name ${JSON.stringify(k)}`);
            if (typeof v !== 'string') problems.push(`environment variable ${k} is not text: ${typeof v}`);
          }
        }
      }
      fail(problems, JSON.stringify({ a, b, shells: host.shells.map((s) => ({ command: s.command, argv: s.argv })) }));
    },
    500,
  );
});
