/** fast-check generators for the scenarios `Sim` plays (see sim.js). */
import fc from 'fast-check';
import { RULE_IDS } from './sim.js';

const dt = fc.constantFrom(0, 1_000, 10_000, 45_000, 90_000);
const dev = fc.nat(1);
const page = fc.nat(12);

const edit = fc.oneof(
  fc.record({ t: fc.constant('edit'), dt, dev, page, outside: fc.boolean(), prop: fc.constant('complete'), value: fc.boolean() }),
  fc.record({ t: fc.constant('edit'), dt, dev, page, outside: fc.boolean(), prop: fc.constant('status'), value: fc.constantFrom('todo', 'done') }),
  fc.record({ t: fc.constant('edit'), dt, dev, page, outside: fc.boolean(), prop: fc.constant('a'), value: fc.constantFrom('x', 'y', 'z') }),
  // `due`: days from now (the simulation writes it as a date)
  fc.record({ t: fc.constant('edit'), dt, dev, page, outside: fc.boolean(), prop: fc.constant('due'), value: fc.integer({ min: -2, max: 2 }) }),
  fc.record({ t: fc.constant('edit'), dt, dev, page, outside: fc.boolean(), prop: fc.constant('snooze'), value: fc.constant(true) }),
);

// the person changes one property back and forth several times, about every 40 s (a task ticked and unticked, a status flipped)
const burst = fc.record({ t: fc.constant('burst'), dev, page, outside: fc.boolean(), prop: fc.constantFrom('complete', 'status', 'a', 'snooze'), times: fc.integer({ min: 2, max: 9 }), every: fc.constantFrom(31_000, 45_000, 70_000) });

export const event = fc.oneof(
  { weight: 6, arbitrary: edit },
  { weight: 2, arbitrary: burst },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('create'), dt, dev, outside: fc.boolean() }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant('delete'), dt, dev, page, inApp: fc.boolean() }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant('resurrect'), dt, which: fc.nat(5) }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('move'), dt, dev, page }) },
  { weight: 4, arbitrary: fc.record({ t: fc.constant('awake'), ticks: fc.integer({ min: 1, max: 20 }) }) },
  // asleep (or closed) for a while: past the 3-minute gap that counts as waking up, up to past a due date's `late`
  { weight: 2, arbitrary: fc.record({ t: fc.constant('sleep'), ms: fc.constantFrom(4 * 60_000, 50 * 60_000, 5 * 3600_000, 26 * 3600_000, 4 * 86_400_000) }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('restart'), dev }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('reload'), dev }) },
);

/** HARDEN_EXCLUDE=pingB,touch leaves rules out of the pool (to look past a known failure). */
const EXCLUDE = new Set((process.env.HARDEN_EXCLUDE ?? '').split(',').map((x) => x.trim()).filter(Boolean));
const POOL = RULE_IDS.filter((r) => !EXCLUDE.has(r));

export const config = (devices) =>
  fc.record({
    rules: fc.subarray(POOL, { minLength: 1 }),
    devices: fc.constant(devices),
    tombstones: fc.boolean(),
  });

export const scenario = (devices, maxEvents = 30) => fc.tuple(config(devices), fc.array(event, { maxLength: maxEvents }));

/** How many scenarios to try: HARDEN_RUNS, or a default. HARDEN_SEED (and HARDEN_PATH) replay a failure that was printed. */
export function runOptions(defaultRuns) {
  const o = { numRuns: Number(process.env.HARDEN_RUNS) || defaultRuns };
  if (process.env.HARDEN_SEED) o.seed = Number(process.env.HARDEN_SEED);
  if (process.env.HARDEN_PATH) o.path = process.env.HARDEN_PATH;
  return o;
}

/**
 * Try `runs` random cases of `arb` against `check` (async; throws on a problem). On a failure, the smallest failing case
 * fast-check found is printed with the problem and the seed that plays it again.
 */
export async function harden(arb, check, runs) {
  const opts = runOptions(runs);
  const out = await fc.check(fc.asyncProperty(arb, check), opts);
  if (!out.failed) return;
  const lines = [
    `Failed after ${out.numRuns} case(s), shrunk ${out.numShrinks} time(s).`,
    `Play it again: HARDEN_SEED=${out.seed} HARDEN_PATH="${out.counterexamplePath}" npm run harden`,
    `Smallest case: ${JSON.stringify(out.counterexample?.[0])}`,
    '',
    String(out.errorInstance?.message ?? out.errorInstance ?? 'no message'),
  ];
  throw new Error(lines.join('\n'));
}
