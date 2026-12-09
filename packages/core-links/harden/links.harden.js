/**
 * Moving and renaming pages, with pages written the hard way: names with brackets, accents, quotes, `&`, `%` and spaces;
 * links in headings, tables (with `\|` before an alias), quotes, footnotes, with titles and `<…>`; pictures in a page's
 * folder (which move with it); links in inline code and fenced code (which are not links); and links in the header
 * (`project: [[Plan]]`, `defaults: "[[Template]]"`, a list of them). After each move or rename:
 * - every link that found its page (or file) before finds the same one after, in the text and in the header;
 * - code is untouched, and every file still has the same links, in the same order and syntax;
 * - undo puts every byte back.
 * Not part of `npm test`: `npm run harden` (see README.md). HARDEN_RUNS for more cases.
 */
import test from 'node:test';
import fc from 'fast-check';
import { posix } from 'node:path';
import { parse } from '@cave-notes/core-md';
import { buildLookup, resolvePageLink } from '@cave-notes/core-index';
import { planMove, applyPlan, undo } from '../src/index.js';
import { setup, readAll } from '../test/helpers.js';

const NAMES = ['My (Page)', 'Café', "it's", 'a&b', 'x y', '100%', 'Notes', 'alpha'];
const enc = (s) => s.split('/').map((x) => encodeURIComponent(x).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29')).join('/');

/** A link to page `t` from a page at `from`, in one of many ways and places. */
function linkLine(kind, from, t) {
  const stem = posix.basename(t, '.md');
  const rel = posix.relative(posix.dirname(from), t);
  switch (kind) {
    case 0: return `See [[${stem}]].`;
    case 1: return `## About [[${stem}|it]]`;
    case 2: return `| a | [[${stem}\\|shown]] |`;
    case 3: return `> quoted [l](${enc(rel)})`;
    case 4: return `[^n]: note [l](<${rel}> "title")`;
    case 5: return `Inline \`[[${stem}]]\` is code.`;
    case 6: return `![pic](${enc(`${t.slice(0, -3)}/pic.png`)})`;
    case 7: return `Rooted [[/${t.slice(0, -3)}]] and [r](/${enc(t)}#top)`;
    default: return `- [ ] task [[${stem}#Heading]]`;
  }
}
const HEADER = (t) => {
  const stem = posix.basename(t, '.md');
  return [`rel: "[[${stem}]]"`, `project: [[${stem}]]`, `refs: ["[[${stem}]]", "[[Nowhere]]"]`, `children:\n  defaults: "[[${stem}]]"`];
};

/** The code of a text: fenced blocks and inline spans, in order. */
const codeOf = (text) => [...text.matchAll(/^```[\s\S]*?^```|`[^`\n]+`/gm)].map((m) => m[0]);
/** The links of a text as the parser sees them: syntax and kind, in order (what they point at may change). */
const shapeOf = (text) => parse(text).links.map((l) => `${l.syntax}:${l.kind}`).join(' ');
/** Wikilinks in a header, by the name they use. */
const headerLinks = (text) => {
  const h = /^---\n[\s\S]*?\n---\n/.exec(text)?.[0] ?? '';
  return [...h.matchAll(/\[\[([^\]|#]+)/g)].map((m) => m[1].trim());
};

const scenario = fc.record({
  pages: fc.array(fc.record({ name: fc.constantFrom(...NAMES), parent: fc.nat(6), top: fc.boolean() }), { minLength: 3, maxLength: 7 }),
  lines: fc.array(fc.record({ from: fc.nat(6), to: fc.nat(6), kind: fc.nat(8) }), { maxLength: 14 }),
  headers: fc.array(fc.record({ from: fc.nat(6), to: fc.nat(6), which: fc.nat(3) }), { maxLength: 5 }),
  op: fc.record({ page: fc.nat(6), rename: fc.boolean(), name: fc.constantFrom(...NAMES, 'Renamed Page', 'Neu'), parent: fc.nat(7) }),
});

test('moves and renames with hostile names and links in every place: links keep their pages, code and shape stay, undo restores', { timeout: 20 * 60_000 }, async (t) => {
  const runs = Number(process.env.HARDEN_RUNS) || 60;
  const out = await fc.check(
    fc.asyncProperty(scenario, async (s) => {
      // the tree: each page under an earlier one, or at the top
      const paths = [];
      for (const p of s.pages) {
        const parent = !p.top && paths.length ? paths[p.parent % paths.length] : null;
        const path = `${parent ? `${parent.slice(0, -3)}/` : ''}${p.name}.md`;
        if (!paths.some((q) => q.toLowerCase() === path.toLowerCase())) paths.push(path);
      }
      const body = Object.fromEntries(paths.map((p) => [p, []]));
      const head = Object.fromEntries(paths.map((p) => [p, []]));
      for (const l of s.lines) body[paths[l.from % paths.length]].push(linkLine(l.kind, paths[l.from % paths.length], paths[l.to % paths.length]));
      for (const h of s.headers) {
        const line = HEADER(paths[h.to % paths.length])[h.which];
        const at = head[paths[h.from % paths.length]];
        if (!at.some((x) => x.split(':')[0] === line.split(':')[0])) at.push(line);
      }
      const files = {};
      paths.forEach((p, i) => {
        files[p] = `---\nid: p${i}\n${head[p].map((x) => `${x}\n`).join('')}---\n# ${posix.basename(p, '.md')}\n\n${body[p].join('\n\n')}\n\n\`\`\`\n[[${posix.basename(p, '.md')}]] in code\n\`\`\`\n`;
        files[`${p.slice(0, -3)}/pic.png`] = 'PNG';
      });
      const env = await setup(t, files);
      const idOf = (path) => (path ? env.index.getPage(path)?.attributes.id?.[0].text ?? null : null);
      const snapshot = await readAll(env.root);
      const links = () => {
        const o = {};
        for (const r of env.index.allPageRows().filter((x) => !x.isVirtual)) {
          o[idOf(r.path)] = {
            text: env.index.links(r.path).filter((l) => l.kind === 'page' || l.kind === 'file').map((l) => (l.status === 'ok' ? (l.kind === 'page' ? idOf(l.resolvedPage) : `file:${(l.targetPath ?? '').split('/').pop()}@${idOf(`${posix.dirname(l.targetPath ?? '')}.md`)}`) : null)),
            header: null,
          };
        }
        return o;
      };
      const headerTargets = async () => {
        const o = {};
        const lookup = buildLookup(env.index.allPageRows());
        for (const r of env.index.allPageRows().filter((x) => !x.isVirtual)) {
          o[idOf(r.path)] = headerLinks(await env.w.read(r.path)).map((n) => {
            const hit = resolvePageLink({ syntax: 'wiki', target: n, fragment: null }, r.path, lookup.byPath.get(r.path), lookup);
            return hit.status === 'ok' ? idOf(hit.row.path) : null;
          });
        }
        return o;
      };
      const before = links();
      const beforeHead = await headerTargets();

      const from = paths[s.op.page % paths.length];
      const newParent = s.op.rename ? (posix.dirname(from) === '.' ? null : `${posix.dirname(from)}.md`) : s.op.parent >= paths.length ? null : paths[s.op.parent];
      let plan;
      try {
        plan = await planMove({ tree: env.tree, index: env.index, from, newParent, newName: s.op.rename ? s.op.name : undefined });
      } catch (e) {
        if (e.name === 'TreeError') return; // a move the tree refuses (into itself, onto a name that is taken)
        throw e;
      }
      if (plan.noop) return;
      await applyPlan(plan, { tree: env.tree, index: env.index });
      const after = links();
      const afterHead = await headerTargets();
      const problems = [];
      const warned = plan.warnings.length > 0;
      for (const [id, b] of Object.entries(before)) {
        b.text.forEach((target, i) => {
          if (target !== null && after[id]?.text[i] !== target) problems.push(`page ${id}, link ${i}: pointed at ${target}, now ${after[id]?.text[i]}`);
        });
        (beforeHead[id] ?? []).forEach((target, i) => {
          if (target !== null && afterHead[id]?.[i] !== target && !warned) problems.push(`page ${id}, header link ${i}: pointed at ${target}, now ${afterHead[id]?.[i]}`);
        });
      }
      const now = await readAll(env.root);
      const moved = new Map(plan.pageMoves.map((m) => [m.from, m.to]));
      for (const [p, text] of Object.entries(snapshot)) {
        if (text === null || !p.endsWith('.md')) continue;
        const q = moved.get(p) ?? [...moved].reduce((acc, [a, b]) => (acc.startsWith(`${a.slice(0, -3)}/`) ? `${b.slice(0, -3)}/${acc.slice(a.length - 2)}` : acc), p);
        const t2 = now[q];
        if (t2 === undefined) {
          problems.push(`${p} is gone (looked for it at ${q})`);
          continue;
        }
        if (JSON.stringify(codeOf(t2)) !== JSON.stringify(codeOf(text))) problems.push(`${p}: code changed`);
        if (shapeOf(t2) !== shapeOf(text)) problems.push(`${p}: links changed shape: ${shapeOf(text)} -> ${shapeOf(t2)}`);
      }
      await undo({ tree: env.tree, index: env.index });
      if (JSON.stringify(await readAll(env.root)) !== JSON.stringify(snapshot)) problems.push('undo did not put every byte back');
      if (problems.length) throw new Error(`${problems.join('\n')}\n(move ${from} -> parent ${newParent}, name ${s.op.rename ? s.op.name : '(same)'}; warnings ${JSON.stringify(plan.warnings)})\n${JSON.stringify(files, null, 1)}`);
    }),
    { numRuns: runs, ...(process.env.HARDEN_SEED ? { seed: Number(process.env.HARDEN_SEED), path: process.env.HARDEN_PATH } : {}) },
  );
  if (out.failed) throw new Error(`Failed after ${out.numRuns} case(s), shrunk ${out.numShrinks} time(s).\nPlay it again: HARDEN_SEED=${out.seed} HARDEN_PATH="${out.counterexamplePath}" npm run harden\n\n${out.errorInstance?.message ?? out.errorInstance}`);
});
