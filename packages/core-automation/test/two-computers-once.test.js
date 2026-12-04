import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World, FakeWorkspace, makeEngine, changedAs } from './helpers.js';

// Found by the hardening run (harden/): two computers, one synced folder.

test('a computer that looks again before acting sees what another one did a moment ago (not its copy from seconds before)', async () => {
  const world = new World(new Date(2026, 9, 15, 8, 58));
  const ws = new FakeWorkspace(world, { 'T.md': `---\ntype: task\ndue: 2026-10-15\n---\n# T\n` });
  const rules = `
settings: { devices: [desktop, laptop] }
rules:
  - id: remind
    where: type:task
    on: { at: due, time: "09:00" }
    do: [ { set_property: { reminded: "\${today}" } }, { notify: "due" } ]
`;
  const notes = [];
  const desktop = await makeEngine(world, ws, rules, { id: 'desktop', host: { notes } });
  const laptop = await makeEngine(world, ws, rules, { id: 'laptop', host: { notes } });
  await desktop.engine.tick();
  await laptop.engine.tick();
  // 9:00: the laptop sees the date arrive and, second in order, waits its turn; the desktop's timer is late
  world.at(2026, 10, 15, 9, 0);
  await laptop.engine.tick();
  assert.equal(notes.length, 0);
  // 9:01: the laptop has just read the other computers' files; then the desktop's late tick acts, then the laptop's turn comes
  world.advance(60_000);
  await laptop.engine.devices();
  await desktop.engine.tick();
  assert.equal(notes.length, 1, 'the desktop acts');
  await laptop.engine.tick();
  assert.equal(notes.length, 1, 'the laptop sees that the desktop already did it');
  assert.match(laptop.engine.log(1)[0].detail, /already done by desktop/);
});

test('rules that set each other off stop after max_depth, also when two computers take turns', async () => {
  const world = new World(new Date(2026, 9, 15, 8, 0));
  const page = `---\na: x\n---\n# N\n`;
  const ws = new FakeWorkspace(world, { 'N.md': page });
  const rules = `
settings: { devices: [desktop, laptop] }
rules:
  - id: pingA
    on: { change: a }
    do: [ { set_property: { b: "\${new.a}-b" } } ]
  - id: pingB
    on: { change: b }
    do: [ { set_property: { a: "\${new.b}-a" } } ]
`;
  const desktop = await makeEngine(world, ws, rules, { id: 'desktop' });
  const laptop = await makeEngine(world, ws, rules, { id: 'laptop' });
  await desktop.engine.tick();
  await laptop.engine.tick();
  // the person changes `a` on the desktop; each computer then sees the other's writes arrive by sync
  ws.set('N.md', page.replace('a: x', 'a: y'));
  const seen = { desktop: ws.text('N.md'), laptop: page };
  const sync = async () => {
    for (let round = 0; round < 20; round++) {
      let any = false;
      for (const [id, e] of [['desktop', desktop], ['laptop', laptop]]) {
        const now = ws.text('N.md');
        if (seen[id] === now) continue;
        any = true;
        seen[id] = now;
        await changedAs(e.engine, 'external', 'N.md');
      }
      if (!any) return;
    }
  };
  await changedAs(desktop.engine, 'local', 'N.md');
  seen.desktop = ws.text('N.md');
  await sync();
  for (let i = 0; i < 30; i++) {
    world.advance(30_000);
    await desktop.engine.tick();
    await laptop.engine.tick();
    await sync();
  }
  const runs = [...desktop.host.logs, ...laptop.host.logs].filter((l) => l.status === 'done');
  assert.ok(runs.length <= 3, `the chain went ${runs.length} steps deep (max_depth is 3): ${runs.map((r) => r.rule).join(' → ')}`);
  assert.ok([...desktop.host.logs, ...laptop.host.logs].some((l) => /chain of rules/.test(l.detail)), 'the log says the chain was stopped');
});

test('two computers that wake up at the same moment still take turns: the order is settled when the wait for sync is over', async () => {
  const world = new World(new Date(2026, 9, 15, 8, 0));
  const ws = new FakeWorkspace(world, { 'T.md': `---\ntype: task\ndue: 2026-10-15\n---\n# T\n` });
  // each computer has its own copy of the devices folder; `relay` is sync bringing the other's file over
  const view = { get t() { return world.t; }, devices: new Map() };
  const wsLaptop = new FakeWorkspace(view);
  wsLaptop.pages = ws.pages;
  const relay = () => {
    for (const [id, d] of world.devices) if (id === 'desktop') view.devices.set(id, JSON.parse(JSON.stringify(d)));
    for (const [id, d] of view.devices) if (id === 'laptop') world.devices.set(id, JSON.parse(JSON.stringify(d)));
  };
  const rules = `
settings: { devices: [desktop, laptop] }
rules:
  - id: remind
    where: type:task
    on: { at: due, time: "09:00" }
    do: [ { set_property: { reminded: "\${today}" } }, { notify: "due" } ]
`;
  const notes = [];
  const desktop = await makeEngine(world, ws, rules, { id: 'desktop', host: { notes } });
  const laptop = await makeEngine(world, wsLaptop, rules, { id: 'laptop', host: { notes } });
  const both = async () => {
    await desktop.engine.tick();
    await laptop.engine.tick();
    relay();
  };
  for (let i = 0; i < 4; i++) {
    world.advance(30_000);
    await both();
  }
  // both asleep from 8:02 to 9:30, then woken together: each still thinks the other is away when the date is seen
  world.at(2026, 10, 15, 9, 30);
  await both();
  for (let i = 0; i < 10; i++) {
    world.advance(30_000);
    await both();
  }
  assert.equal(notes.length, 1, `reminded ${notes.length} times`);
});

test('a run that was waiting its turn when the computer went to sleep takes its turn again after waking (found by the hardening run)', async () => {
  const world = new World(new Date(2026, 9, 15, 8, 0));
  const ws = new FakeWorkspace(world, { 'T.md': `---\ntype: task\ncomplete: false\n---\n# T\n` });
  // each computer has its own copy of the devices folder; `relay` is sync bringing the other's file over
  const view = { get t() { return world.t; }, devices: new Map() };
  const wsLaptop = new FakeWorkspace(view);
  wsLaptop.pages = ws.pages;
  const relay = () => {
    for (const [id, d] of world.devices) if (id === 'desktop') view.devices.set(id, JSON.parse(JSON.stringify(d)));
    for (const [id, d] of view.devices) if (id === 'laptop') world.devices.set(id, JSON.parse(JSON.stringify(d)));
  };
  const rules = `
settings: { devices: [desktop, laptop] }
rules:
  - id: stamp
    where: type:task
    on: { change: complete, to: true }
    do: [ { set_property: { completed_at: "\${today}" } }, { notify: "done" } ]
`;
  const notes = [];
  const desktop = await makeEngine(world, ws, rules, { id: 'desktop', host: { notes } });
  const laptop = await makeEngine(world, wsLaptop, rules, { id: 'laptop', host: { notes } });
  const both = async () => {
    await desktop.engine.tick();
    await laptop.engine.tick();
    relay();
  };
  await both();
  world.advance(15_000);
  await both();
  // ticked on a phone: both computers see it arrive and wait their turns, then both go to sleep before acting
  ws.set('T.md', ws.text('T.md').replace('complete: false', 'complete: true'));
  await changedAs(desktop.engine, 'external', 'T.md');
  await changedAs(laptop.engine, 'external', 'T.md');
  assert.equal(notes.length, 0);
  world.advance(5 * 3600_000);
  // they wake together; the turns they took are long past
  for (let i = 0; i < 12; i++) {
    await both();
    world.advance(30_000);
  }
  assert.equal(notes.length, 1, `acted ${notes.length} times`);
});

test('a computer coming out of its wait for sync goes after one that was awake all along (found by the hardening run)', async () => {
  const world = new World(new Date(2026, 9, 15, 8, 0));
  const ws = new FakeWorkspace(world, { 'T.md': `---\ntype: task\ndue: 2026-10-20\n---\n# T\n` });
  const view = { get t() { return world.t; }, devices: new Map() };
  const wsLaptop = new FakeWorkspace(view);
  wsLaptop.pages = ws.pages;
  const relay = () => {
    for (const [id, d] of world.devices) if (id === 'desktop') view.devices.set(id, JSON.parse(JSON.stringify(d)));
    for (const [id, d] of view.devices) if (id === 'laptop') world.devices.set(id, JSON.parse(JSON.stringify(d)));
  };
  const rules = `
settings: { devices: [desktop, laptop] }
rules:
  - id: remind
    where: type:task
    on: { at: due, time: "09:00" }
    do: [ { set_property: { reminded: "\${today}" } }, { notify: "due" } ]
`;
  const notes = [];
  const desktop = await makeEngine(world, ws, rules, { id: 'desktop', host: { notes } });
  const laptop = await makeEngine(world, wsLaptop, rules, { id: 'laptop', host: { notes } });
  const tick = async (...who) => {
    for (const e of who) await e.engine.tick();
    relay();
  };
  for (let i = 0; i < 3; i++) {
    world.advance(30_000);
    await tick(desktop, laptop);
  }
  // the desktop sleeps for four and a half minutes while the laptop works on
  for (let i = 0; i < 9; i++) {
    world.advance(30_000);
    await tick(laptop);
  }
  // the desktop wakes up (and waits two minutes for sync); half a minute later the due date is changed to yesterday, so the
  // laptop's turn for it (a minute after its once-a-minute look at dates sees it) comes just as the desktop's wait ends
  await tick(desktop);
  world.advance(30_000);
  await tick(laptop, desktop);
  ws.set('T.md', ws.text('T.md').replace('2026-10-20', '2026-10-14'));
  for (let i = 0; i < 12; i++) {
    world.advance(30_000);
    await tick(laptop, desktop);
  }
  assert.equal(notes.length, 1, `reminded ${notes.length} times`);
});

test("the person's edit of one page does not make another page that starts to match count as theirs (found by the hardening run)", async () => {
  const world = new World(new Date(2026, 9, 15, 8, 0));
  const ws = new FakeWorkspace(world, { 'Other.md': `---\ntype: note\n---\n# O\n` });
  world.devices.set('laptop', { id: 'laptop', name: 'laptop', seen: world.t, fired: {} }); // the laptop is about
  const { engine } = await makeEngine(world, ws, `
settings: { devices: [desktop, laptop] }
rules:
  - id: give-id
    where: type:task -has:id
    on: { match: true, existing: true }
    do: [ { set_property: { id: "\${new_id()}" } } ]
`, { id: 'desktop' });
  world.advance(5_000);
  // in one batch: a task made on the laptop arrives by sync, and the person edits another page here
  ws.set('New.md', `---\ntype: task\n---\n# New\n`);
  ws.set('Other.md', `---\ntype: note\nx: 1\n---\n# O\n`);
  await engine.onChanges([{ path: 'New.md', kind: 'created', origin: 'external' }, { path: 'Other.md', kind: 'modified', origin: 'local' }]);
  assert.equal(ws.front('New.md').id, undefined, 'the laptop, where the task was made, goes first');
  assert.equal(engine.state.pending.length, 1);
});
