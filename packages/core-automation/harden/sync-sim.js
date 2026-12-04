/**
 * A second pretend world, closer to real sync: each computer has its own copy of the workspace, and a change made on
 * one reaches the other some seconds later (pages and the `.cave-notes/devices` files alike). A computer can sleep while
 * the other works on, and when it wakes up what happened meanwhile reaches it only gradually, as with a real sync
 * service. A deletion loses against an edit made elsewhere after it (the edited copy comes back), as most sync services
 * do.
 *
 * This is where the waits that protect against slow sync (`wake_delay` after waking, `sync_delay` between computers)
 * can be tested; sim.js, where both computers share one folder, cannot see them.
 *
 * Not part of `npm test`: run it with `npm run harden` (see README.md).
 */
import { FakeWorkspace, makeHost, splitFront, joinFront } from '../test/helpers.js';
import { AutomationEngine } from '../src/index.js';
import { RULES, rulesText, START, initialFiles, dateText } from './sim.js';

const lowerKeys = (o) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const IDS = ['desktop', 'laptop'];
const WAKE_GAP = 3 * 60_000;
const WAKE_DELAY = 120_000; // the default wake_delay

/** A small deterministic random number generator (the scenario's seed decides every sync delay). */
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export class SyncSim {
  /** @param {{ rules: string[], tombstones: boolean, seed: number, maxLatency?: number }} config */
  constructor(config) {
    this.config = config;
    this.text = rulesText({ ...config, devices: 2 });
    this.clock = { t: START.getTime() };
    this.random = rng(config.seed);
    this.maxLatency = config.maxLatency ?? 25_000; // less than sync_delay (60 s): the computers can take turns
    this.writable = new Set(config.rules.flatMap((r) => RULES[r].writes));
    this.moveTo = config.rules.map((r) => RULES[r].moves).filter(Boolean);
    this.queue = []; // { to, kind: 'page' | 'device', path?, text?, device?, ot, at, seq }
    this.seq = 0;
    this.records = [];
    this.violations = [];
    this.snoozes = new Map(); // path -> how many times a person set snooze: true there
    this.moved = new Set(); // paths a page was moved away from or to (counts by path do not hold there)
    this.created = 0;
    this.nodes = IDS.map((id, i) => this.makeNode(id, i));
  }

  violate(what) {
    if (this.violations.length < 20) this.violations.push(`[${new Date(this.clock.t).toISOString()}] ${what}`);
  }

  makeNode(id, index) {
    const clock = this.clock;
    const view = { get t() { return clock.t; }, devices: new Map() };
    const ws = new FakeWorkspace(view, initialFiles());
    return {
      id,
      index,
      view,
      ws,
      ver: new Map([...ws.pages.keys()].map((p) => [p, [0, 0, 0]])), // path -> [time, computer] of the version it has (last writer wins)
      devVer: new Map(), // device id -> version of its file this computer has
      sent: new Map([...ws.pages].map(([p, pg]) => [p, pg.text])), // what the other computer has been sent (or this one received)
      lastWriter: new Map(), // path -> 'rule' | 'user' | 'sync'
      seen: new Map(),
      asleep: false,
      knownBuried: new Set(), // tombstoned ids this computer has heard of
      hasMet: false, // this computer has seen the other one's file (so it waits after waking)
      wakeAt: null,
      epoch: 0,
      state: null,
      origin: null, // the origin of the change the engine is reacting to now (for the wake check)
    };
  }

  /**
   * The desktop has the workspace first; the laptop joins five minutes later, once sync has brought it everything (two
   * computers starting at the very same moment, before either knows of the other, may both act: that is documented).
   */
  async boot() {
    const [first, second] = this.nodes;
    await this.startNode(first);
    second.asleep = true;
    await this.settleNow();
    await this.run30(10);
    second.asleep = false;
    for (const q of this.queue) if (q.to === second) q.at = this.clock.t;
    this.deliver();
    await this.startNode(second);
    second.lastTick = this.clock.t;
    await this.settleNow();
    await this.run30(3); // a minute and a half together: each has the other's file
  }

  async startNode(n) {
    const host = makeHost(n.ws, { rulesState: { state: n.state ? JSON.parse(JSON.stringify(n.state)) : null } });
    for (const m of ['writeText', 'setProperties']) {
      const f = host[m];
      host[m] = async (path, ...rest) => {
        this.guardTomb(n, path);
        const r = await f(path, ...rest);
        n.lastWriter.set(path, 'rule');
        return r;
      };
    }
    const create = host.createPage;
    host.createPage = async (spec) => {
      const r = await create(spec);
      if (r.created) n.lastWriter.set(r.path, 'rule');
      return r;
    };
    const move = host.movePage;
    host.movePage = async (path, dest) => {
      this.guardTomb(n, path);
      const r = await move(path, dest);
      if (r.moved) {
        n.lastWriter.set(r.to, 'rule');
        this.moved.add(path).add(r.to);
        (this.movesNow ??= []).push({ from: path, to: r.to, dest });
      }
      return r;
    };
    // this computer's file reaches the other one later, like any other file
    const writeDevice = host.writeDevice;
    host.writeDevice = async (d) => {
      await writeDevice(d);
      const ot = [this.clock.t, n.index, ++this.seq];
      for (const o of this.nodes) if (o !== n) this.send(o, { kind: 'device', device: JSON.parse(JSON.stringify(d)), ot });
    };
    const engine = new AutomationEngine({ host, deviceId: n.id, deviceName: n.id });
    const record = engine.record.bind(engine);
    engine.record = (o) => {
      const r = { node: n.id, epoch: n.epoch, t: this.clock.t, rule: o.rule.id, path: o.path ?? null, trig: { ...o.trig }, status: o.status, detail: o.detail ?? '', steps: o.steps ?? [], origin: n.origin };
      this.records.push(r);
      this.checkWake(n, r);
      return record(o);
    };
    // which change a run comes from: the person here ('local'), or sync ('external', or none for a clock)
    const fire = engine.fire.bind(engine);
    engine.fire = async (rule, path, trig, depth, mtime, origin) => {
      const was = n.origin;
      n.origin = origin ?? 'clock';
      try {
        return await fire(rule, path, trig, depth, mtime, origin);
      } finally {
        n.origin = was;
      }
    };
    const execute = engine.execute.bind(engine);
    engine.execute = async (entry) => {
      const was = n.origin;
      n.origin = entry.origin ?? 'clock';
      try {
        return await execute(entry);
      } finally {
        n.origin = was;
      }
    };
    n.host = host;
    n.engine = engine;
    n.seen = new Map([...n.ws.pages].map(([p, pg]) => [p, pg.text]));
    await this.call(n, 'load', () => engine.load(this.text));
    await this.call(n, 'start', () => engine.start());
  }

  // ---------------------------------------------------------------- checks made as it goes

  guardTomb(n, path) {
    const id = n.ws.has(path) ? String(lowerKeys(n.ws.front(path)).id ?? '') : '';
    if (id && n.knownBuried.has(id)) this.violate(`a rule on ${n.id} wrote to ${path}, whose id ${id} it knows was deleted on purpose (tombstone)`);
  }

  /** For wake_delay after waking up, a computer that shares the workspace acts only on what the person does on it. */
  checkWake(n, r) {
    if (n.wakeAt === null || r.status !== 'done' || r.rule === 'tombstones' || !n.metAtWake) return;
    if (this.clock.t >= n.wakeAt + WAKE_DELAY) return;
    if (r.origin === 'local') return;
    this.violate(`${n.id} woke up at ${new Date(n.wakeAt).toISOString()} and ran ${r.rule} on ${r.path} (${r.trig.kind}, from ${r.origin}) ${Math.round((this.clock.t - n.wakeAt) / 1000)} s later, before wake_delay was over`);
  }

  /** An engine call; what it changed must be what the rules may change (see Sim.call). */
  async call(n, what, fn) {
    const before = new Map([...n.ws.pages].map(([p, pg]) => [p, pg.text]));
    this.movesNow = [];
    try {
      await fn();
    } catch (e) {
      this.violate(`${n.id} ${what} threw: ${e?.stack ?? e}`);
    }
    const moves = this.movesNow;
    this.movesNow = null;
    const movedFrom = new Set(moves.map((m) => m.from));
    const movedTo = new Map(moves.map((m) => [m.to, m]));
    for (const m of moves) if (!this.moveTo.includes(m.dest)) this.violate(`${n.id} ${what}: moved ${m.from} to ${m.dest}, which no rule does`);
    for (const [p, text] of before) {
      const after = n.ws.text(p);
      if (after === null) {
        if (!movedFrom.has(p)) this.violate(`${n.id} ${what}: ${p} disappeared without a move`);
      } else if (after !== text) this.checkEdit(n, what, p, text, after);
    }
    for (const p of n.ws.paths()) if (!before.has(p) && !movedTo.has(p)) this.violate(`${n.id} ${what}: ${p} appeared that no rule made`);
  }

  checkEdit(n, what, p, was, now) {
    const a = splitFront(was);
    const b = splitFront(now);
    if (a.body.trim() !== b.body.trim()) this.violate(`${n.id} ${what}: the body of ${p} was changed`);
    const fa = lowerKeys(a.front);
    const fb = lowerKeys(b.front);
    for (const k of new Set([...Object.keys(fa), ...Object.keys(fb)])) {
      if (!same(fa[k], fb[k]) && !this.writable.has(k)) this.violate(`${n.id} ${what}: property "${k}" of ${p} changed, but no rule writes it`);
    }
  }

  // ---------------------------------------------------------------- sync

  send(to, item) {
    const lat = 1_000 + Math.floor(this.random() * (this.maxLatency - 1_000));
    this.queue.push({ ...item, to, at: this.clock.t + lat, seq: ++this.seq });
  }

  /** Changes in a computer's copy that the other has not been sent yet: send them. */
  propagate(n) {
    for (const [p, pg] of n.ws.pages) {
      if (n.sent.get(p) === pg.text) continue;
      n.sent.set(p, pg.text);
      if (n.lastWriter.get(p) !== 'sync') n.ver.set(p, [this.clock.t, n.index, ++this.seq]);
      for (const o of this.nodes) if (o !== n) this.send(o, { kind: 'page', path: p, text: pg.text, ot: n.ver.get(p) });
    }
    for (const p of [...n.sent.keys()]) {
      if (n.ws.has(p)) continue;
      n.sent.delete(p);
      if (n.lastWriter.get(p) !== 'sync') n.ver.set(p, [this.clock.t, n.index, ++this.seq]);
      for (const o of this.nodes) if (o !== n) this.send(o, { kind: 'page', path: p, text: null, ot: n.ver.get(p) });
    }
  }

  /** Hand over what has arrived by now, to computers that are awake. */
  deliver() {
    const due = this.queue.filter((q) => q.at <= this.clock.t && !q.to.asleep).sort((a, b) => a.at - b.at || a.seq - b.seq);
    this.queue = this.queue.filter((q) => !due.includes(q));
    for (const q of due) {
      const n = q.to;
      if (q.kind === 'device') {
        const d = q.device;
        const have = n.devVer.get(d.id);
        if (have && have[2] > q.ot[2]) continue; // an older copy of the file arriving after a newer one: sync keeps the newer
        n.devVer.set(d.id, q.ot);
        n.view.devices.set(d.id, d);
        n.hasMet = true;
        for (const id of Object.keys(d.buried ?? {})) n.knownBuried.add(id);
        continue;
      }
      const have = n.ver.get(q.path) ?? [-Infinity, 0, 0];
      // [time, computer, write]: later wins; at the same moment one computer wins, and its later write over its earlier one
      const newer = q.ot[0] !== have[0] ? q.ot[0] > have[0] : q.ot[1] !== have[1] ? q.ot[1] > have[1] : (q.ot[2] ?? 0) >= (have[2] ?? 0);
      if (!newer) continue; // what this computer has is newer: it wins (an edit made after a deletion brings the page back)
      n.ver.set(q.path, q.ot);
      n.lastWriter.set(q.path, 'sync');
      if (q.text === null) {
        n.ws.pages.delete(q.path);
        n.sent.delete(q.path);
      } else {
        n.ws.pages.set(q.path, { text: q.text, mtimeMs: this.clock.t });
        n.sent.set(q.path, q.text);
      }
    }
    return due.length;
  }

  /** The watcher on one computer: tell its engine what changed in its copy. */
  async watch(n) {
    if (n.asleep || !n.engine) return false;
    const list = [];
    for (const [p, pg] of n.ws.pages) {
      if (n.seen.get(p) === pg.text) continue;
      const w = n.lastWriter.get(p);
      list.push({ path: p, kind: n.seen.has(p) ? 'modified' : 'created', origin: w === 'sync' ? 'external' : 'local' });
    }
    for (const p of n.seen.keys()) if (!n.ws.has(p)) list.push({ path: p, kind: 'deleted' });
    if (list.length === 0) return false;
    n.seen = new Map([...n.ws.pages].map(([p, pg]) => [p, pg.text]));
    await this.call(n, 'onChanges', () => n.engine.onChanges(list));
    return true;
  }

  /** Let everything that is due now happen: deliveries, the engines' reactions, sending those on. */
  async settleNow() {
    for (let round = 0; round < 40; round++) {
      let any = this.deliver() > 0;
      for (const n of this.nodes) {
        if (await this.watch(n)) any = true;
        this.propagate(n);
      }
      if (!any) return;
    }
    this.violate('the copies never settled at one moment (rules kept reacting to each other)');
  }

  async tick(n) {
    if (n.asleep || !n.engine) return;
    const gap = this.clock.t - (n.lastTick ?? this.clock.t);
    n.lastTick = this.clock.t;
    if (gap > WAKE_GAP) {
      n.wakeAt = this.clock.t;
      n.metAtWake = n.hasMet; // a computer that has never heard of another one has nothing to wait for (documented)
    }
    await this.call(n, 'tick', () => n.engine.tick());
    this.propagate(n);
  }

  /** Time passes in half-minute steps, with the awake computers' timers running. */
  async run30(steps) {
    for (let i = 0; i < steps; i++) {
      this.clock.t += 30_000;
      await this.settleNow();
      for (const n of this.nodes) await this.tick(n);
      await this.settleNow();
    }
  }

  /** Time passes while both are awake: their timers tick every half minute meanwhile. */
  async pass(ms) {
    const steps = Math.floor(ms / 30_000);
    await this.run30(steps);
    this.clock.t += ms - steps * 30_000;
    await this.settleNow();
  }

  // ---------------------------------------------------------------- events

  pageAt(n, i) {
    const all = n.ws.paths();
    return all.length ? all[i % all.length] : null;
  }

  async play(ev) {
    const n = this.nodes[ev.dev % 2];
    switch (ev.t) {
      case 'edit': {
        await this.pass(ev.dt);
        const p = this.pageAt(n, ev.page);
        if (!p) return;
        const { front, body } = splitFront(n.ws.text(p));
        front[ev.prop] = ev.prop === 'due' ? dateText(this.clock.t + ev.value * 86_400_000) : ev.value;
        n.ws.set(p, joinFront(front, body));
        n.lastWriter.set(p, 'user');
        if (ev.prop === 'snooze' && ev.value === true) this.snoozes.set(p, (this.snoozes.get(p) ?? 0) + 1);
        await this.settleNow();
        return;
      }
      case 'create': {
        await this.pass(ev.dt);
        const p = `Tasks/New${++this.created}.md`;
        n.ws.set(p, `---\ntype: task\ncomplete: false\nstatus: todo\n---\n# New ${this.created}\n`);
        n.lastWriter.set(p, 'user');
        await this.settleNow();
        return;
      }
      case 'delete': {
        await this.pass(ev.dt);
        await this.settleNow();
        const p = this.pageAt(n, ev.page);
        if (!p) return;
        const id = String(lowerKeys(n.ws.front(p)).id ?? '');
        if (ev.inApp) await this.call(n, 'beforeDelete', () => n.engine.beforeDelete([p]));
        n.ws.pages.delete(p);
        n.lastWriter.set(p, 'user');
        await this.settleNow();
        if (ev.inApp) {
          let buried = 0;
          await this.call(n, 'afterDelete', async () => {
            buried = await n.engine.afterDelete([p]);
          });
          if (buried > 0 && id) n.knownBuried.add(id);
          await this.settleNow();
        }
        return;
      }
      case 'awake':
        await this.run30(ev.ticks);
        return;
      case 'sleep': {
        // this computer sleeps; the other one works on for up to 20 minutes, then sleeps too until the time is up
        n.asleep = true;
        const steps = Math.min(Math.floor(ev.ms / 30_000), ev.otherAwake ? 40 : 0);
        await this.run30(steps);
        this.clock.t += ev.ms - steps * 30_000;
        n.asleep = false;
        // what happened meanwhile reaches it over the next minute, not all at once
        for (const q of this.queue) if (q.to === n && q.at <= this.clock.t) q.at = this.clock.t + 1_000 + Math.floor(this.random() * 59_000);
        for (const o of this.nodes) if (o !== n) await this.tick(o);
        await this.tick(n);
        await this.settleNow();
        return;
      }
      case 'restart': {
        await this.call(n, 'flush', () => n.engine.flush());
        n.state = n.host.state ? JSON.parse(JSON.stringify(n.host.state)) : null;
        n.epoch++;
        await this.startNode(n);
        await this.settleNow();
        return;
      }
      default:
        throw new Error(`unknown event ${ev.t}`);
    }
  }

  async run(events) {
    await this.boot();
    for (const ev of events) await this.play(ev);
    await this.settle();
    this.checkOnce();
    this.checkSnooze();
    this.checkSame();
    return this;
  }

  // ---------------------------------------------------------------- at the end

  /** Both awake for 40 minutes across the next 6:00: everything arrives, the rules calm down. */
  async settle() {
    const now = new Date(this.clock.t);
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 5, 58);
    if (target.getTime() <= this.clock.t) target.setDate(target.getDate() + 1);
    this.clock.t = target.getTime();
    for (const q of this.queue) if (q.at < this.clock.t) q.at = this.clock.t + 1_000 + Math.floor(this.random() * 20_000);
    await this.run30(80);
    const quiet = this.clock.t - 15 * 60_000;
    const busy = this.records.filter((r) => r.t >= quiet && r.status === 'done' && !['schedule', 'at', 'match'].includes(r.trig.kind));
    if (busy.length) this.violate(`rules are still running 25 minutes after the last edit: ${[...new Set(busy.map((r) => `${r.rule} on ${r.path} (${r.node})`))].join(', ')}`);
    if (this.config.rules.includes('bump')) {
      const today = dateText(this.clock.t);
      const n = this.nodes[0];
      for (const p of n.ws.paths()) {
        const f = lowerKeys(n.ws.front(p));
        if (f.type !== 'task' || f.complete === true || this.nodes.some((o) => o.knownBuried.has(String(f.id ?? '')))) continue;
        if (String(f.bumped ?? '') !== today) this.violate(`the daily 6:00 schedule did not reach ${p} on ${today} (bumped: ${f.bumped ?? 'never'})`);
      }
    }
  }

  /**
   * With sync faster than sync_delay, a schedule, a date or a new page's id is acted on by one computer.
   *
   * What is guaranteed in every case is that a second run does no harm: two different ids for one page would be harm, so
   * that always counts. A second run of a schedule or a date that only writes the same value again and repeats a
   * notification can still happen when two computers notice the same thing a turn apart (one wrote the date and saw it a
   * minute before the other; one came out of its wait for sync just then): it counts only with HARDEN_STRICT=1. Closing that
   * would take a claim-then-act exchange between the computers, not a change of timing.
   */
  checkOnce() {
    const strict = process.env.HARDEN_STRICT === '1';
    const seen = new Map();
    for (const r of this.records) {
      if (r.status !== 'done') continue;
      let key;
      if (r.rule === 'giveId') key = `giveId|${r.path}`;
      else if (strict && (r.trig.kind === 'schedule' || r.trig.kind === 'at')) key = `${r.rule}|${r.path}|${r.trig.kind}|${r.trig.at ?? ''}|${r.trig.value ?? ''}`;
      else continue;
      const prev = seen.get(key);
      if (prev) this.violate(`${r.rule} ran twice for ${r.trig.kind} on ${r.path}: on ${prev.node} at ${new Date(prev.t).toISOString()}, and on ${r.node} at ${new Date(r.t).toISOString()}`);
      else seen.set(key, r);
    }
  }

  /**
   * `add_days` is not repeat-safe: a due date moves by one day per snooze, not two because two computers saw it. Counted
   * as the different dates it produced: when sync keeps an older copy over the rule's write (an edit made on a computer
   * that had not received it yet), the snooze is undone and done again, from the same date to the same date.
   */
  checkSnooze() {
    const moved = new Map();
    for (const r of this.records) {
      if (r.rule !== 'snooze') continue;
      const step = r.steps.find((s) => s.action === 'add_days' && s.status === 'done');
      if (!step) continue;
      (moved.get(r.path) ?? moved.set(r.path, new Set()).get(r.path)).add(step.detail);
    }
    for (const [p, dates] of moved) {
      if (this.moved.has(p)) continue;
      const asked = this.snoozes.get(p) ?? 0;
      if (dates.size > asked) this.violate(`${p}: snoozed ${asked} time(s), but the due date was moved to ${dates.size} different dates (${[...dates].join('; ')})`);
    }
  }

  /** In the end both copies hold the same pages. */
  checkSame() {
    const [a, b] = this.nodes;
    const pa = a.ws.paths();
    const pb = b.ws.paths();
    if (!same(pa, pb)) this.violate(`the two copies ended with different pages: ${pa.filter((p) => !pb.includes(p)).join(', ')} | ${pb.filter((p) => !pa.includes(p)).join(', ')}`);
    else for (const p of pa) if (a.ws.text(p) !== b.ws.text(p)) this.violate(`the two copies of ${p} ended different`);
  }
}
