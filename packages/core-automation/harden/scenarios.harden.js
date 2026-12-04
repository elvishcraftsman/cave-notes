/**
 * Random scenarios against the invariants in sim.js: one computer, two computers, and the same scenario played twice.
 * Not part of `npm test`: `npm run harden` (see README.md).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { Sim } from './sim.js';
import { scenario, harden } from './events.js';

const play = async ([config, events]) => {
  const sim = await new Sim(config).run(events);
  if (sim.violations.length) {
    throw new Error(`${sim.violations.length} problem(s) with rules [${config.rules.join(', ')}]${config.tombstones ? ' and tombstones' : ''}:\n  ${sim.violations.join('\n  ')}`);
  }
  return sim;
};

test('one computer: rules only do what they say, stop when they should, and never lose a schedule', { timeout: 30 * 60_000 }, async () => {
  await harden(scenario(1), async (s) => void (await play(s)), 1000);
});

test('two computers on one synced workspace: the same, and a schedule or date is acted on once', { timeout: 30 * 60_000 }, async () => {
  await harden(scenario(2), async (s) => void (await play(s)), 1000);
});

test('the same scenario gives the same result every time (nothing depends on the real clock or on chance)', { timeout: 30 * 60_000 }, async () => {
  await harden(
    fc.oneof(scenario(1, 20), scenario(2, 20)),
    async ([config, events]) => {
      const a = await new Sim(config).run(events);
      const b = await new Sim(config).run(events);
      assert.equal(a.fingerprint(), b.fingerprint());
    },
    300,
  );
});

// Cases the random runs found, kept so they are played every time.
test('found before: a computer restarting in the middle of a chain of rules still stops the chain at max_depth', async () => {
  await play([
    { rules: ['pingA', 'pingB', 'snooze'], devices: 2, tombstones: false },
    [
      { t: 'edit', dt: 45000, dev: 1, page: 0, outside: false, prop: 'a', value: 'x' },
      { t: 'restart', dev: 1 },
      { t: 'burst', dev: 0, page: 1, outside: false, prop: 'complete', times: 2, every: 31000 },
    ],
  ]);
});
