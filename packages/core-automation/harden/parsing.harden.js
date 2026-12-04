/**
 * Fuzzing what a person types: the rules file and the `${…}` expressions. Whatever is written, the engine reports a
 * mistake in words; it never crashes, hangs, or throws one of JavaScript's own errors (TypeError, RangeError, …).
 * Not part of `npm test`: `npm run harden` (see README.md).
 */
import { test } from 'node:test';
import fc from 'fast-check';
import YAML from 'yaml';
import { parseAutomations, evaluate, render, FUNCTION_DOCS, parseCron, nextCron, parseDuration, parseDateValue, addDuration } from '../src/index.js';
import { harden } from './events.js';

/** A thrown error is fine if it is a plain Error with a message for the person; JavaScript's own errors mean a bug. */
function friendly(e, what) {
  if (!(e instanceof Error) || e.constructor !== Error || !e.message) {
    throw new Error(`${what} threw ${e?.constructor?.name ?? typeof e}: ${e?.message ?? e}`);
  }
}

/** Run `fn`; it must finish within `ms` (an endless loop on some input is a bug too). */
function quick(fn, what, ms = 250) {
  const t0 = performance.now();
  try {
    return fn();
  } finally {
    const took = performance.now() - t0;
    if (took > ms) throw new Error(`${what} took ${Math.round(took)} ms`);
  }
}

// ------------------------------------------------------------------ the rules file

const word = fc.constantFrom('id', 'on', 'do', 'where', 'if', 'let', 'runs', 'device', 'require', 'unless', 'change', 'to', 'from', 'schedule', 'at', 'offset', 'time', 'late', 'match', 'existing', 'created', 'modified', 'deleted', 'button', 'plugin', 'ask', 'set_property', 'remove_property', 'add_days', 'move_file', 'create_page', 'append_to_page', 'notify', 'log', 'stop', 'run_shell', 'run_js', 'update_pages', 'copy_tasks', 'settings', 'rules', 'tombstones', 'devices', 'max_depth', 'sync_delay', 'wake_delay', 'enabled', 'name', 'field', 'days', 'value', 'command', 'argv');
const scalar = fc.oneof(fc.string({ maxLength: 12 }), fc.integer(), fc.boolean(), fc.constant(null), fc.constantFrom('${today}', '${new.a}', 'type:task', '0 6 * * *', '* * * * *', '-1d', '09:00', '25:99', '3d', 'once', 'everywhere', '${', '}', '$${x}', '"'));
const value = fc.letrec((tie) => ({
  v: fc.oneof({ depthSize: 'small', withCrossShrink: true }, scalar, fc.array(tie('v'), { maxLength: 3 }), fc.dictionary(word, tie('v'), { maxKeys: 4 })),
})).v;
const rule = fc.record({ id: fc.oneof(fc.string({ maxLength: 6 }), fc.integer()), on: value, do: value, where: value, if: value }, { requiredKeys: [] });
const rulesDoc = fc.oneof(
  fc.record({ rules: fc.array(rule, { maxLength: 4 }), settings: value }, { requiredKeys: [] }),
  fc.array(rule, { maxLength: 4 }),
  value,
);

test('any rules file is read without crashing: rules or reported mistakes, never an exception', { timeout: 10 * 60_000 }, async () => {
  await harden(
    fc.oneof(rulesDoc.map((d) => YAML.stringify(d)), fc.string({ maxLength: 300 }), fc.constantFrom('rules:\n  - &a [*a]', '[[[[', 'rules: !!binary aGk=', '---\n---\n')),
    async (text) => {
      let out;
      try {
        out = quick(() => parseAutomations(text), 'reading the rules');
      } catch (e) {
        throw new Error(`parseAutomations threw on ${JSON.stringify(text).slice(0, 300)}: ${e.stack}`);
      }
      if (!Array.isArray(out.rules) || !Array.isArray(out.errors) || !Array.isArray(out.warnings)) throw new Error('parseAutomations returned something that is not { rules, errors, warnings }');
      for (const r of out.rules) {
        if (typeof r.id !== 'string' || !r.id) throw new Error(`a rule came out without an id from ${JSON.stringify(text).slice(0, 200)}`);
        if (!Array.isArray(r.triggers) || !Array.isArray(r.actions)) throw new Error(`rule ${r.id} came out without triggers or actions`);
      }
    },
    2000,
  );
});

// ------------------------------------------------------------------ expressions

const NAMES = [...new Set(FUNCTION_DOCS.map((f) => f.name))];
const atom = fc.oneof(
  fc.integer({ min: -1000, max: 1000 }).map(String),
  fc.double({ noNaN: false }).map(String),
  fc.string({ maxLength: 8 }).map((s) => JSON.stringify(s)),
  fc.constantFrom('today', 'now', 'this.title', 'this.due', 'this.a', 'this.missing', 'new.a', 'old.a', 'trigger.at', 'let.x', 'rule.id', 'null', 'true', 'false', '"2026-10-15"', '"1d"', '"-3w"', '"2026-02-30"', '""', 'this'),
);
const expr = fc.letrec((tie) => ({
  e: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    atom,
    fc.tuple(tie('e'), fc.constantFrom('+', '-', '*', '/', '%', '==', '!=', '<', '>=', '&&', '||', '??'), tie('e')).map(([a, op, b]) => `${a} ${op} ${b}`),
    fc.tuple(fc.constantFrom('!', '-'), tie('e')).map(([op, a]) => `${op}(${a})`),
    fc.tuple(fc.constantFrom(...NAMES), fc.array(tie('e'), { maxLength: 4 })).map(([f, args]) => `${f}(${args.join(', ')})`),
    tie('e').map((a) => `(${a})`),
    fc.tuple(tie('e'), tie('e'), tie('e')).map(([a, b, c]) => `${a} ? ${b} : ${c}`),
  ),
})).e;

const vars = () => ({
  today: parseDateValue('2026-10-15'),
  now: parseDateValue('2026-10-15 08:30'),
  this: { title: 'One', path: 'Tasks/T1.md', due: '2026-10-16', a: 'x', n: 3, tags: ['a', 'b'] },
  new: { a: 'y' },
  old: { a: 'x' },
  trigger: { kind: 'change', at: 0 },
  let: { x: 1 },
  rule: { id: 'r' },
});

test('any expression gives a value or a mistake in words, quickly', { timeout: 10 * 60_000 }, async () => {
  await harden(
    fc.oneof({ weight: 4, arbitrary: expr }, { weight: 1, arbitrary: fc.string({ maxLength: 40 }) }),
    async (src) => {
      try {
        quick(() => evaluate(src, vars()), `evaluate(${src})`);
      } catch (e) {
        if (/took \d+ ms/.test(e.message)) throw e;
        friendly(e, `evaluate(${JSON.stringify(src)})`);
      }
    },
    5000,
  );
});

const odd = fc.constantFrom('null', '""', '" "', '"abc"', '0', '-1', '1.5', '1e308', '-1e308', '0/0', '1/0', 'true', '"2026-10-15"', '"2026-02-30"', '"2026-10-15 25:00"', '"1d"', '"-1d"', '"0d"', '"x d"', 'today', 'now', 'this', 'this.tags', 'this.missing', '"status: done"', '"[[Page]]"', '"${x}"');

test('every function, given odd arguments, gives a value or a mistake in words', { timeout: 10 * 60_000 }, async () => {
  await harden(
    fc.tuple(fc.constantFrom(...NAMES), fc.array(odd, { maxLength: 4 })).map(([f, args]) => `${f}(${args.join(', ')})`),
    async (src) => {
      try {
        quick(() => evaluate(src, vars()), `evaluate(${src})`);
      } catch (e) {
        if (/took \d+ ms/.test(e.message)) throw e;
        friendly(e, `evaluate(${JSON.stringify(src)})`);
      }
    },
    20000,
  );
});

test('any template (text with ${…} in it) renders or reports a mistake in words', { timeout: 10 * 60_000 }, async () => {
  const piece = fc.oneof(fc.string({ maxLength: 10 }), expr.map((e) => `\${${e}}`), fc.constantFrom('${', '}', '$', '$${today}', '${{}}'));
  await harden(
    fc.array(piece, { maxLength: 5 }).map((p) => p.join('')),
    async (src) => {
      try {
        quick(() => render(src, vars()), `render(${src})`);
      } catch (e) {
        if (/took \d+ ms/.test(e.message)) throw e;
        friendly(e, `render(${JSON.stringify(src)})`);
      }
    },
    3000,
  );
});

// ------------------------------------------------------------------ dates, durations and schedules

const cronField = fc.oneof(fc.constant('*'), fc.integer({ min: -2, max: 62 }).map(String), fc.constantFrom('*/5', '1-5', '1,15', '0-23/2', 'MON', 'jan', '7', 'L', '?', ''));
const cron = fc.array(cronField, { minLength: 4, maxLength: 6 }).map((f) => f.join(' '));

test('any schedule is read or refused in words, and its next moment is always later', { timeout: 10 * 60_000 }, async () => {
  await harden(
    fc.tuple(cron, fc.integer({ min: Date.UTC(2020, 0, 1), max: Date.UTC(2035, 0, 1) })),
    async ([src, t]) => {
      let parsed;
      try {
        parsed = quick(() => parseCron(src), `parseCron(${src})`);
      } catch (e) {
        friendly(e, `parseCron(${JSON.stringify(src)})`);
        return;
      }
      if (!parsed) return;
      const from = new Date(t);
      const next = quick(() => nextCron(parsed, from), `nextCron(${src})`);
      if (next && !(next.getTime() > from.getTime())) throw new Error(`nextCron("${src}", ${from.toISOString()}) gave ${next.toISOString()}, not later`);
    },
    3000,
  );
});

test('durations added to a date move it the right way, and adding then taking away comes back (for days and weeks)', { timeout: 10 * 60_000 }, async () => {
  await harden(
    fc.tuple(fc.integer({ min: Date.UTC(2020, 0, 1), max: Date.UTC(2035, 0, 1) }), fc.integer({ min: 1, max: 400 }), fc.constantFrom('d', 'w')),
    async ([t, n, unit]) => {
      const d = new Date(t);
      const base = parseDateValue(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
      const fwd = addDuration(base, parseDuration(`${n}${unit}`));
      const back = addDuration(fwd, parseDuration(`-${n}${unit}`));
      if (String(back) !== String(base)) throw new Error(`${base} + ${n}${unit} - ${n}${unit} = ${back}`);
      if (!(String(fwd) > String(base))) throw new Error(`${base} + ${n}${unit} = ${fwd}, not later`);
    },
    3000,
  );
});
