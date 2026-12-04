/**
 * Two computers, each with its own copy, and sync that takes seconds (sync-sim.js): the waits after waking up and
 * between computers, tombstones that travel, and what must still happen once.
 * Not part of `npm test`: `npm run harden` (see README.md).
 */
import { test } from 'node:test';
import fc from 'fast-check';
import { SyncSim } from './sync-sim.js';
import { RULE_IDS } from './sim.js';
import { harden } from './events.js';

const EXCLUDE = new Set((process.env.HARDEN_EXCLUDE ?? '').split(',').map((x) => x.trim()).filter(Boolean));
// moving pages is left out here: a move reaches the other computer as a deletion and a new page, which sync-sim does not pair up
const POOL = RULE_IDS.filter((r) => !EXCLUDE.has(r) && r !== 'archive');

const dt = fc.constantFrom(0, 1_000, 10_000, 45_000, 90_000);
const dev = fc.nat(1);
const page = fc.nat(12);
const edit = fc.oneof(
  fc.record({ t: fc.constant('edit'), dt, dev, page, prop: fc.constant('complete'), value: fc.boolean() }),
  fc.record({ t: fc.constant('edit'), dt, dev, page, prop: fc.constant('a'), value: fc.constantFrom('x', 'y', 'z') }),
  fc.record({ t: fc.constant('edit'), dt, dev, page, prop: fc.constant('due'), value: fc.integer({ min: -2, max: 2 }) }),
  fc.record({ t: fc.constant('edit'), dt, dev, page, prop: fc.constant('snooze'), value: fc.constant(true) }),
);
const event = fc.oneof(
  { weight: 6, arbitrary: edit },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('create'), dt, dev }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant('delete'), dt, dev, page, inApp: fc.boolean() }) },
  { weight: 4, arbitrary: fc.record({ t: fc.constant('awake'), ticks: fc.integer({ min: 1, max: 12 }) }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant('sleep'), dev, ms: fc.constantFrom(4 * 60_000, 15 * 60_000, 3 * 3600_000, 26 * 3600_000), otherAwake: fc.boolean() }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('restart'), dev }) },
);
const scenario = fc.tuple(
  fc.record({ rules: fc.subarray(POOL, { minLength: 1 }), tombstones: fc.boolean(), seed: fc.integer({ min: 1, max: 2 ** 31 - 1 }) }),
  fc.array(event, { maxLength: 25 }),
);

test('two computers with sync that takes seconds: waits after waking, tombstones that travel, once is once', { timeout: 30 * 60_000 }, async () => {
  await harden(
    scenario,
    async ([config, events]) => {
      const sim = await new SyncSim(config).run(events);
      if (sim.violations.length) throw new Error(`${sim.violations.length} problem(s) with rules [${config.rules.join(', ')}]${config.tombstones ? ' and tombstones' : ''}:\n  ${sim.violations.join('\n  ')}`);
    },
    500,
  );
});
