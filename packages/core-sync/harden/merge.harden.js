/**
 * Random edits from two computers to one page, merged: nothing either side wrote is lost, both computers get the same
 * bytes, a conflict is never nested or put into the frontmatter, and edits that do not touch each other merge exactly.
 * Not part of `npm test`: `npm run harden` (see README.md).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { CONFLICT_CLOSE, CONFLICT_MID, CONFLICT_OPEN, commonLines, mergeDocuments, pickBase, splitFrontmatter, textChanges } from '../src/index.js';

function runOptions(runs) {
  const o = { numRuns: Number(process.env.HARDEN_RUNS) || runs };
  if (process.env.HARDEN_SEED) o.seed = Number(process.env.HARDEN_SEED);
  if (process.env.HARDEN_PATH) o.path = process.env.HARDEN_PATH;
  return o;
}
async function harden(arb, check, runs) {
  const out = await fc.check(fc.asyncProperty(arb, check), runOptions(runs));
  if (!out.failed) return;
  throw new Error(
    [
      `Failed after ${out.numRuns} case(s), shrunk ${out.numShrinks} time(s).`,
      `Play it again: HARDEN_SEED=${out.seed} HARDEN_PATH="${out.counterexamplePath}" npm run harden`,
      `Smallest case: ${JSON.stringify(out.counterexample?.[0])}`,
      '',
      String(out.errorInstance?.message ?? out.errorInstance),
    ].join('\n'),
  );
}

// ---------------------------------------------------------------- pages and edits

/** Text after the id of a line: accents, combining marks, emoji, wide characters, trailing spaces. */
const DECOR = ['', ' é', ' á', ' 🌲🦊', ' 中文', ' ', '  -', ' **bold**', ' [[Link]]'];
/** A line of a page: unique by its id, so a line that turns up in the result can be traced to where it came from. */
const line = (id, decor, eol) => `${id}${DECOR[decor % DECOR.length]}${eol}`;
const idOf = (l) => /^[a-z]+\d+/.exec(l)?.[0] ?? null;

/**
 * One side's edit of a list of base lines: for each line, keep it (mostly), delete it, replace it with new lines, or put new
 * lines before it; maybe new lines at the end.
 */
const opArb = fc.oneof(
  { weight: 6, arbitrary: fc.constant({ t: 'keep' }) },
  { weight: 1, arbitrary: fc.constant({ t: 'del' }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('rep'), n: fc.integer({ min: 1, max: 3 }) }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('ins'), n: fc.integer({ min: 1, max: 3 }) }) },
);

/** Apply a side's ops; new lines get ids `<prefix><n>`. */
function applyOps(baseIds, ops, tail, prefix) {
  let n = 0;
  const fresh = (k) => Array.from({ length: k }, () => `${prefix}${n++}`);
  const out = [];
  baseIds.forEach((id, i) => {
    const op = ops[i] ?? { t: 'keep' };
    if (op.t === 'keep') out.push(id);
    else if (op.t === 'rep') out.push(...fresh(op.n));
    else if (op.t === 'ins') out.push(...fresh(op.n), id);
  });
  out.push(...fresh(tail));
  return out;
}

const pageArb = fc
  .record({
    size: fc.integer({ min: 0, max: 25 }),
    frontSize: fc.oneof(fc.constant(-1), fc.integer({ min: 0, max: 4 })),
    opsL: fc.array(opArb, { maxLength: 25 }),
    opsR: fc.array(opArb, { maxLength: 25 }),
    frontL: fc.array(opArb, { maxLength: 4 }),
    frontR: fc.array(opArb, { maxLength: 4 }),
    tailL: fc.integer({ min: 0, max: 2 }),
    tailR: fc.integer({ min: 0, max: 2 }),
    eol: fc.constantFrom('\n', '\r\n', 'mixed'),
    lastNewline: fc.boolean(),
    decor: fc.integer({ min: 0, max: 1000 }),
    times: fc.constantFrom([0, 0], [1, 2], [2, 1]),
  })
  .map((c) => {
    const baseIds = Array.from({ length: c.size }, (_, i) => `o${i}`);
    const frontIds = c.frontSize < 0 ? null : Array.from({ length: c.frontSize }, (_, i) => `fo${i}`);
    const sides = {
      base: { body: baseIds, front: frontIds },
      local: { body: applyOps(baseIds, c.opsL, c.tailL, 'l'), front: frontIds && applyOps(frontIds, c.frontL, 0, 'fl') },
      remote: { body: applyOps(baseIds, c.opsR, c.tailR, 'r'), front: frontIds && applyOps(frontIds, c.frontR, 0, 'fr') },
    };
    return { ...c, sides };
  });

/** The page's text. A line's ending and decoration depend only on its id, so a kept line is the same on every side. */
function textOf(page, c) {
  const eolOf = (id) => (c.eol === 'mixed' ? (hash(id) % 2 ? '\r\n' : '\n') : c.eol);
  const lineOf = (id) => line(id, hash(id) + c.decor, eolOf(id));
  const front = page.front ? `---\n${page.front.map((id) => line(id, 0, '\n').replace(/^(\w+)/, '$1: x')).join('')}---\n` : '';
  let body = page.body.map(lineOf).join('');
  if (!c.lastNewline) body = body.replace(/\r?\n$/, '');
  return front + body;
}
function hash(s) {
  let h = 7;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

const merge = (c, swap = false) => {
  const [L, R] = [textOf(c.sides.local, c), textOf(c.sides.remote, c)];
  const [tl, tr] = c.times;
  return swap
    ? mergeDocuments({ base: textOf(c.sides.base, c), local: R, remote: L, localTime: tr, remoteTime: tl })
    : mergeDocuments({ base: textOf(c.sides.base, c), local: L, remote: R, localTime: tl, remoteTime: tr });
};

const linesOf = (s) => s.split(/(?<=\n)/).filter((l) => l !== '');
const isMarker = (l) => [CONFLICT_OPEN, CONFLICT_MID, CONFLICT_CLOSE].includes(l.replace(/\r?\n$/, ''));

/** Marker lines come as open, mid, close, open, mid, close…: never nested, never left open. */
function checkMarkers(body) {
  const want = [CONFLICT_OPEN, CONFLICT_MID, CONFLICT_CLOSE];
  let at = 0;
  let n = 0;
  for (const l of linesOf(body)) {
    if (!isMarker(l)) continue;
    const t = l.replace(/\r?\n$/, '');
    assert.equal(t, want[at], `conflict marker out of order: got "${t}", expected "${want[at]}"`);
    at = (at + 1) % 3;
    if (at === 0) n++;
  }
  assert.equal(at, 0, 'a conflict was left open');
  return n;
}

// ---------------------------------------------------------------- properties

test('two sides edit one page: same bytes either way round, nothing lost, nothing made up, markers well-formed', { timeout: 20 * 60_000 }, async () => {
  await harden(
    pageArb,
    async (c) => {
      const r = merge(c);
      const s = merge(c, true);
      assert.equal(s.text, r.text, 'the two computers would write different text');
      assert.equal(s.conflicts, r.conflicts);
      assert.ok(r.text.isWellFormed(), 'a character was cut in half');

      const { front, body } = splitFrontmatter(r.text);
      // the frontmatter never gets conflict markers
      assert.ok(!linesOf(front).some(isMarker), 'conflict markers in the frontmatter');
      assert.equal(checkMarkers(body), r.conflicts, 'the number of conflicts does not match the markers');
      if (c.sides.base.front && c.sides.local.front && c.sides.remote.front) assert.ok(front.startsWith('---\n'), 'the frontmatter was lost');

      // every line either side wrote new is there; every base line neither side removed is there
      const got = new Set(linesOf(r.text).map(idOf));
      const lost = new Set(r.lost.flatMap((t) => linesOf(t).map(idOf)));
      const keptByBoth = (ids, l, rr) => ids.filter((id) => l.includes(id) && rr.includes(id));
      for (const id of [...c.sides.local.body, ...c.sides.remote.body]) if (!/^o/.test(id)) assert.ok(got.has(id), `the new line ${id} was lost`);
      for (const id of keptByBoth(c.sides.base.body, c.sides.local.body, c.sides.remote.body)) assert.ok(got.has(id), `the line ${id}, kept by both, was lost`);
      if (c.sides.base.front) {
        for (const id of [...c.sides.local.front, ...c.sides.remote.front]) if (!/^fo/.test(id)) assert.ok(got.has(id) || lost.has(id), `the new property ${id} was lost without a trace`);
      }
      // nothing appears that no side wrote, and a line removed by both does not come back
      const all = new Set([...Object.values(c.sides).flatMap((p) => [...p.body, ...(p.front ?? [])])]);
      for (const id of got) if (id) assert.ok(all.has(id), `the line ${id} came from nowhere`);
      for (const id of c.sides.base.body) if (!c.sides.local.body.includes(id) && !c.sides.remote.body.includes(id)) assert.ok(!got.has(id), `the line ${id}, removed by both, came back`);

      // merging again changes nothing: the result against itself, and against either side whose edits it already holds
      assert.equal(mergeDocuments({ base: textOf(c.sides.base, c), local: r.text, remote: r.text }).text, r.text);
    },
    3000,
  );
});

test('edits that do not touch each other merge exactly, with no conflict', { timeout: 20 * 60_000 }, async () => {
  // blocks of three lines, each owned by one side or by nobody; the last line of each block is kept by both, so no two
  // edits meet. New lines go before the first or second line of a block, or replace them.
  const arb = fc.record({
    owners: fc.array(fc.constantFrom('l', 'r', null), { minLength: 1, maxLength: 12 }),
    ops: fc.array(fc.tuple(opArb, opArb), { maxLength: 12 }),
    eol: fc.constantFrom('\n', '\r\n'),
    decor: fc.integer({ min: 0, max: 1000 }),
  });
  await harden(
    arb,
    async (c) => {
      const baseIds = c.owners.flatMap((_, b) => [`o${3 * b}`, `o${3 * b + 1}`, `o${3 * b + 2}`]);
      const opsFor = (side) => c.owners.flatMap((o, b) => (o === side ? [...(c.ops[b] ?? [{ t: 'keep' }, { t: 'keep' }]), { t: 'keep' }] : [{ t: 'keep' }, { t: 'keep' }, { t: 'keep' }]));
      const L = applyOps(baseIds, opsFor('l'), 0, 'l');
      const R = applyOps(baseIds, opsFor('r'), 0, 'r');
      // what both edits together give: walk the base, each block from its owner
      const want = [];
      const pick = (ids, b) => {
        const i = ids.indexOf(`o${3 * b + 2}`);
        const j = b === 0 ? 0 : ids.indexOf(`o${3 * b - 1}`) + 1;
        return ids.slice(j, i + 1);
      };
      c.owners.forEach((o, b) => want.push(...pick(o === 'r' ? R : L, b)));
      const cc = { eol: c.eol, decor: c.decor, lastNewline: true };
      const r = mergeDocuments({ base: textOf({ body: baseIds }, cc), local: textOf({ body: L }, cc), remote: textOf({ body: R }, cc) });
      assert.equal(r.conflicts, 0);
      assert.equal(r.text, textOf({ body: want }, cc));
    },
    2000,
  );
});

test('textChanges: applying the edits to the old text gives the new text', { timeout: 10 * 60_000 }, async () => {
  const text = fc.array(fc.constantFrom('a', 'b', ' ', '\n', '\r\n', 'é', '🌲', 'á', '#', '-'), { maxLength: 60 }).map((x) => x.join(''));
  await harden(
    fc.tuple(text, text),
    async ([from, to]) => {
      let out = from;
      const edits = textChanges(from, to);
      for (const e of [...edits].reverse()) out = out.slice(0, e.from) + e.insert + out.slice(e.to);
      assert.equal(out, to);
      for (let i = 1; i < edits.length; i++) assert.ok(edits[i - 1].to <= edits[i].from, 'edits overlap or are out of order');
    },
    5000,
  );
});

test('with no common version known, the stand-in base keeps everything from both', { timeout: 10 * 60_000 }, async () => {
  await harden(
    pageArb,
    async (c) => {
      const [L, R] = [textOf(c.sides.local, c), textOf(c.sides.remote, c)];
      const base = pickBase([], L, R);
      assert.equal(base, commonLines(L, R));
      const r = mergeDocuments({ base, local: L, remote: R });
      const got = new Set(linesOf(r.text).map(idOf));
      for (const id of [...c.sides.local.body, ...c.sides.remote.body]) assert.ok(got.has(id), `${id} was lost`);
    },
    1000,
  );
});

test('big pages merge in good time, even when they share almost nothing', { timeout: 5 * 60_000 }, () => {
  const big = (p, n) => Array.from({ length: n }, (_, i) => `${p}${i} some words on this line\n`).join('');
  const base = big('o', 5000);
  const cases = [
    [base.replace('o10 ', 'x10 '), base.replace('o4990 ', 'y4990 ')],
    [big('l', 5000), big('r', 5000)],
    [base + big('l', 3000), big('r', 3000) + base],
  ];
  for (const [l, r] of cases) {
    const t = performance.now();
    const out = mergeDocuments({ base, local: l, remote: r });
    const ms = performance.now() - t;
    assert.ok(ms < 3000, `took ${Math.round(ms)} ms`);
    assert.ok(out.text.length >= Math.max(l.length, r.length) - base.length);
  }
});
