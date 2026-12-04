/**
 * A pretend world for hardening the automation engine: one or two computers running the engine on one synced workspace,
 * a person editing, deleting and moving pages on either of them, other programs writing to the folder, sleep, restarts.
 *
 * It plays a list of events (see `events.js`) and checks, after every step, what must always be true (see `check*`).
 * Anything wrong is collected in `violations`; the property tests fail when there is any.
 *
 * Not part of `npm test`: run it with `npm run harden` (see README.md).
 */
import { World, FakeWorkspace, makeHost, splitFront, joinFront } from '../test/helpers.js';
import { AutomationEngine } from '../src/index.js';

// ------------------------------------------------------------------ the rules a scenario picks from

/** Each rule: its YAML, and the properties it may write (anything else written by a rule is a bug). */
export const RULES = {
  stamp: { writes: ['completed_at'], yaml: `
  - id: stamp
    where: type:task
    on: { change: complete, to: true }
    do: [ { set_property: { completed_at: "\${today}" } } ]` },
  reopen: { writes: ['completed_at'], yaml: `
  - id: reopen
    where: type:task
    on: { change: complete, to: false }
    do: [ { remove_property: completed_at } ]` },
  // two rules that set off each other: only the chain limit stops them
  pingA: { writes: ['b'], yaml: `
  - id: pingA
    on: { change: a }
    do: [ { set_property: { b: "\${new.a}-b" } } ]` },
  pingB: { writes: ['a'], yaml: `
  - id: pingB
    on: { change: b }
    do: [ { set_property: { a: "\${new.b}-a" } } ]` },
  // `notify` makes every run visible in the log as done, even when the property already had that value
  bump: { writes: ['bumped'], yaml: `
  - id: bump
    where: type:task -complete:true
    on: { schedule: "0 6 * * *" }
    do: [ { set_property: { bumped: "\${today}" } }, { notify: "bumped" } ]` },
  remind: { writes: ['reminded'], yaml: `
  - id: remind
    where: type:task
    on: { at: due, time: "09:00" }
    do: [ { set_property: { reminded: "\${today}" } }, { notify: "due" } ]` },
  giveId: { writes: ['id'], yaml: `
  - id: giveId
    where: type:task -has:id
    on: { match: true, existing: true }
    do: [ { set_property: { id: "\${new_id()}" } } ]` },
  archive: { writes: [], moves: 'Archive/', yaml: `
  - id: archive
    where: type:task
    on: { change: status, to: done }
    do: [ { move_file: Archive/ } ]` },
  seen: { writes: ['seen'], yaml: `
  - id: seen
    where: type:task
    on: created
    do: [ { set_property: { seen: "\${today}" } } ]` },
  touch: { writes: ['touched'], yaml: `
  - id: touch
    where: type:task
    on: modified
    do: [ { set_property: { touched: "\${today}" } } ]` },
  snooze: { writes: ['due', 'snooze'], yaml: `
  - id: snooze
    where: type:task
    on: { change: snooze, to: true }
    do: [ { add_days: { field: due, days: 1 } }, { set_property: { snooze: false } } ]` },
};
export const RULE_IDS = Object.keys(RULES);

export function rulesText({ rules, devices, tombstones }) {
  const settings = [];
  if (devices > 1) settings.push('devices: [desktop, laptop]');
  if (tombstones) settings.push('tombstones: { where: "type:task", property: id }');
  return `${settings.length ? `settings: { ${settings.join(', ')} }\n` : ''}rules:${rules.map((r) => RULES[r].yaml).join('')}\n`;
}

// ------------------------------------------------------------------ the workspace at the start

export const START = new Date(2026, 9, 15, 8, 0, 0);
const day = (offset) => {
  const d = new Date(START.getTime() + offset * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const dateText = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const PAGES = ['Tasks/T1.md', 'Tasks/T2.md', 'Tasks/T3.md', 'Notes/N1.md'];
export const initialFiles = () => ({
  'Tasks/T1.md': `---\ntype: task\ncomplete: false\nstatus: todo\ndue: ${day(1)}\nid: t1fixedid\na: x\n---\n# One\n\nBody of one.\n`,
  'Tasks/T2.md': `---\ntype: task\ncomplete: false\nstatus: todo\ndue: ${day(0)}\n---\n# Two\n\nBody of two.\n`,
  'Tasks/T3.md': `---\ntype: task\ncomplete: true\nstatus: done\nid: t3fixedid\n---\n# Three\n\nBody of three.\n`,
  'Notes/N1.md': `---\na: y\n---\n# Note\n\nJust a note.\n`,
});

// ------------------------------------------------------------------ the simulation

/** Triggers that react to a change of a page (and so can be part of a chain); the others start a chain. */
const REACTING = new Set(['change', 'modified', 'created']);
const lowerKeys = (o) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const DEVICE_IDS = ['desktop', 'laptop'];

export class Sim {
  /** @param {{ rules: string[], devices: 1|2, tombstones: boolean }} config */
  constructor(config) {
    this.config = config;
    this.text = rulesText(config);
    this.world = new World(START);
    this.ws = new FakeWorkspace(this.world, initialFiles());
    this.writable = new Set(config.rules.flatMap((r) => RULES[r].writes));
    this.moveTo = config.rules.map((r) => RULES[r].moves).filter(Boolean);
    this.lastWriter = new Map(); // path -> who wrote it last: a device id (its rules), `user@<device>`, or 'outside'
    this.buried = new Set(); // ids of pages the person deleted in the app while tombstones were on
    this.graveyard = new Map(); // path -> text of pages deleted, for sync to bring back
    this.records = []; // every log entry of every engine, with the trigger in full
    this.violations = [];
    this.created = 0;
    this.nodes = [];
    this.chain = new Map(); // path -> a number that goes up whenever something other than a rule reacting to a change writes it
    this.chainRuns = new Map(); // rule|path|chain -> how many times the rule acted on it in that chain, on any computer
    this.trigNow = null; // the trigger of the rule running now
  }

  violate(what) {
    if (this.violations.length < 20) this.violations.push(`[${new Date(this.world.t).toISOString()}] ${what}`);
  }

  async boot() {
    for (let i = 0; i < this.config.devices; i++) {
      const n = { id: DEVICE_IDS[i], epoch: 0, seen: new Map(), moves: [], state: null };
      this.nodes.push(n);
      await this.startNode(n);
    }
    await this.pump();
  }

  /** Start (or restart) the engine of one computer, from what it saved last time. */
  async startNode(n) {
    const host = makeHost(this.ws, { rulesState: { state: n.state ? JSON.parse(JSON.stringify(n.state)) : null } });
    this.wrapHost(n, host);
    const engine = new AutomationEngine({ host, deviceId: n.id, deviceName: n.id });
    const record = engine.record.bind(engine);
    engine.record = (o) => {
      this.records.push({ node: n.id, epoch: n.epoch, t: this.world.t, rule: o.rule.id, path: o.path ?? null, trig: { ...o.trig }, status: o.status, detail: o.detail ?? '', steps: o.steps ?? [] });
      this.countChain(o);
      return record(o);
    };
    const runOne = engine.runOne.bind(engine);
    engine.runOne = async (rule, path, trig, opts) => {
      const was = this.trigNow;
      this.trigNow = trig;
      try {
        return await runOne(rule, path, trig, opts);
      } finally {
        this.trigNow = was;
      }
    };
    n.host = host;
    n.engine = engine;
    n.seen = new Map([...this.ws.pages].map(([p, pg]) => [p, pg.text]));
    n.moves = [];
    await this.call(n, 'load', () => engine.load(this.text));
    await this.call(n, 'start', () => engine.start());
  }

  /** Note who writes what, and refuse (as a violation) any write by a rule to a page deleted on purpose. */
  wrapHost(n, host) {
    for (const m of ['writeText', 'setProperties']) {
      const f = host[m];
      host[m] = async (path, ...rest) => {
        this.guardTomb(path, `${m} by a rule on ${n.id}`);
        const r = await f(path, ...rest);
        this.lastWriter.set(path, n.id);
        if (!REACTING.has(this.trigNow?.kind)) this.newChain(path);
        return r;
      };
    }
    const create = host.createPage;
    host.createPage = async (spec) => {
      const r = await create(spec);
      if (r.created) this.lastWriter.set(r.path, n.id);
      return r;
    };
    const move = host.movePage;
    host.movePage = async (path, dest) => {
      this.guardTomb(path, `movePage by a rule on ${n.id}`);
      const r = await move(path, dest);
      if (r.moved) {
        this.lastWriter.set(r.to, n.id);
        for (const o of this.nodes) o.moves.push({ from: path, to: r.to });
        (this.movesNow ??= []).push({ from: path, to: r.to, dest });
      }
      return r;
    };
  }

  /** Something other than a rule reacting to a change wrote the page: what rules do next is a new chain. */
  newChain(path) {
    this.chain.set(path, (this.chain.get(path) ?? 0) + 1);
  }

  /**
   * `max_depth`: rules that set each other off stop after that many steps. Counted on every computer together: one
   * person's edit should not start a longer chain because a second computer is on.
   */
  countChain(o) {
    if (o.status !== 'done' || !REACTING.has(o.trig.kind) || !o.path) return;
    const k = `${o.rule.id}|${o.path}|${this.chain.get(o.path) ?? 0}`;
    const runs = (this.chainRuns.get(k) ?? 0) + 1;
    this.chainRuns.set(k, runs);
    if (runs === 4) this.violate(`${o.rule.id} acted on ${o.path} ${runs} times in one chain of rules setting each other off (max_depth is 3): the chain was not stopped`);
  }

  guardTomb(path, what) {
    const id = this.ws.has(path) ? String(lowerKeys(this.ws.front(path)).id ?? '') : '';
    if (id && this.buried.has(id)) this.violate(`${what}: wrote to ${path}, whose id ${id} was deleted on purpose (tombstone)`);
  }

  /**
   * Run one engine call, and check that what it changed in the workspace is only what its rules may change: the
   * properties they name, and moves to where they move pages. No page body changes, nothing is created or deleted.
   */
  async call(n, what, fn) {
    const before = new Map([...this.ws.pages].map(([p, pg]) => [p, pg.text]));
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
    for (const m of moves) {
      if (!this.moveTo.some((d) => m.dest === d)) this.violate(`${n.id} ${what}: moved ${m.from} to ${m.to}, but no rule moves pages to ${m.dest}`);
    }
    for (const [p, text] of before) {
      const after = this.ws.text(p);
      if (after === null) {
        if (!movedFrom.has(p)) this.violate(`${n.id} ${what}: page ${p} disappeared without a move`);
        continue;
      }
      if (after !== text) this.checkEdit(n, what, p, text, after);
    }
    for (const p of this.ws.paths()) {
      if (before.has(p)) continue;
      const m = movedTo.get(p);
      if (!m) this.violate(`${n.id} ${what}: a page ${p} appeared that no rule made`);
      else if (before.get(m.from) !== undefined && this.ws.text(p) !== before.get(m.from)) this.checkEdit(n, what, p, before.get(m.from), this.ws.text(p));
    }
  }

  checkEdit(n, what, p, was, now) {
    const a = splitFront(was);
    const b = splitFront(now);
    if (a.body.trim() !== b.body.trim()) this.violate(`${n.id} ${what}: the body of ${p} was changed`);
    const fa = lowerKeys(a.front);
    const fb = lowerKeys(b.front);
    for (const k of new Set([...Object.keys(fa), ...Object.keys(fb)])) {
      if (!same(fa[k], fb[k]) && !this.writable.has(k)) this.violate(`${n.id} ${what}: property "${k}" of ${p} changed (${JSON.stringify(fa[k])} → ${JSON.stringify(fb[k])}), but no rule writes it`);
    }
  }

  /** The watcher: tell each engine what changed since it last looked, until nothing more changes. */
  async pump() {
    for (let round = 0; round < 30; round++) {
      let any = false;
      for (const n of this.nodes) {
        const list = [];
        for (const [p, pg] of this.ws.pages) {
          if (n.seen.get(p) === pg.text) continue;
          const w = this.lastWriter.get(p);
          list.push({ path: p, kind: n.seen.has(p) ? 'modified' : 'created', origin: w === n.id || w === `user@${n.id}` ? 'local' : 'external' });
        }
        for (const p of n.seen.keys()) if (!this.ws.has(p)) list.push({ path: p, kind: 'deleted' });
        const moves = n.moves.splice(0);
        if (list.length === 0) continue;
        any = true;
        n.seen = new Map([...this.ws.pages].map(([p, pg]) => [p, pg.text]));
        await this.call(n, 'onChanges', () => n.engine.onChanges(list, moves));
      }
      if (!any) return;
    }
    this.violate('the pages never settled: after 30 rounds rules were still changing them');
  }

  async tickAll() {
    for (const n of this.nodes) {
      await this.call(n, 'tick', () => n.engine.tick());
      const t = this.world.t;
      if (t >= n.engine.holdUntil) {
        const stuck = n.engine.state.pending.filter((e) => e.due <= t);
        if (stuck.length) this.violate(`${n.id}: after a tick, ${stuck.length} rule run(s) are overdue and still waiting (${stuck.map((e) => e.ruleId).join(', ')})`);
      }
      await this.pump();
    }
  }

  saveState(n) {
    n.state = n.host.state ? JSON.parse(JSON.stringify(n.host.state)) : null;
  }

  // ---------------------------------------------------------------- events

  node(i) {
    return this.nodes[i % this.nodes.length];
  }

  async play(ev) {
    switch (ev.t) {
      case 'edit': {
        this.world.advance(ev.dt);
        const p = this.pageAt(ev.page);
        if (!p || !this.ws.has(p)) return;
        const { front, body } = splitFront(this.ws.text(p));
        let v = ev.value;
        if (ev.prop === 'due') v = dateText(this.world.t + ev.value * 86_400_000);
        front[ev.prop] = v;
        this.ws.set(p, joinFront(front, body));
        this.lastWriter.set(p, ev.outside ? 'outside' : `user@${this.node(ev.dev).id}`);
        this.newChain(p);
        await this.pump();
        return;
      }
      case 'burst': {
        const p = this.pageAt(ev.page);
        if (!p) return;
        const values = { complete: [true, false], status: ['done', 'todo'], a: ['x', 'y'], snooze: [true, false] }[ev.prop];
        for (let i = 0; i < ev.times; i++) {
          this.world.advance(ev.every);
          if (!this.ws.has(p)) return;
          const { front, body } = splitFront(this.ws.text(p));
          front[ev.prop] = values[i % 2];
          this.ws.set(p, joinFront(front, body));
          this.lastWriter.set(p, ev.outside ? 'outside' : `user@${this.node(ev.dev).id}`);
          this.newChain(p);
          await this.pump();
          if (i % 2 === 1) await this.tickAll(); // the timers run meanwhile
        }
        return;
      }
      case 'create': {
        this.world.advance(ev.dt);
        const p = `Tasks/New${++this.created}.md`;
        this.ws.set(p, `---\ntype: task\ncomplete: false\nstatus: todo\n---\n# New ${this.created}\n`);
        this.lastWriter.set(p, ev.outside ? 'outside' : `user@${this.node(ev.dev).id}`);
        this.newChain(p);
        await this.pump();
        return;
      }
      case 'delete': {
        this.world.advance(ev.dt);
        const p = this.pageAt(ev.page);
        if (!p) return;
        const n = this.node(ev.dev);
        const text = this.ws.text(p);
        const id = String(lowerKeys(splitFront(text).front).id ?? '');
        if (ev.inApp) await this.call(n, 'beforeDelete', () => n.engine.beforeDelete([p]));
        this.ws.pages.delete(p);
        this.graveyard.set(p, text);
        this.lastWriter.set(p, ev.inApp ? `user@${n.id}` : 'outside');
        await this.pump();
        if (ev.inApp) {
          let buried = 0;
          await this.call(n, 'afterDelete', async () => {
            buried = await n.engine.afterDelete([p]);
          });
          if (buried > 0 && id) this.buried.add(id);
        }
        return;
      }
      case 'resurrect': {
        // sync brings back a deleted page (some time later: a deletion is seen by the other computers within seconds)
        const entries = [...this.graveyard].filter(([p]) => !this.ws.has(p));
        if (!entries.length) return;
        const [p, text] = entries[ev.which % entries.length];
        this.world.advance(20_000 + ev.dt);
        this.ws.set(p, text);
        this.lastWriter.set(p, 'outside');
        this.newChain(p);
        await this.pump();
        return;
      }
      case 'move': {
        this.world.advance(ev.dt);
        const p = this.pageAt(ev.page);
        if (!p) return;
        const to = `Elsewhere/${p.split('/').pop()}`;
        if (this.ws.has(to)) return;
        this.ws.pages.set(to, this.ws.pages.get(p));
        this.ws.pages.delete(p);
        this.lastWriter.set(to, `user@${this.node(ev.dev).id}`);
        this.newChain(to);
        for (const n of this.nodes) n.moves.push({ from: p, to });
        await this.pump();
        return;
      }
      case 'awake': {
        // the computers are on: their half-minute timers run
        for (let i = 0; i < ev.ticks; i++) {
          this.world.advance(30_000);
          await this.tickAll();
        }
        return;
      }
      case 'sleep': {
        this.world.advance(ev.ms);
        await this.tickAll();
        return;
      }
      case 'restart': {
        const n = this.node(ev.dev);
        await this.call(n, 'flush', () => n.engine.flush());
        this.saveState(n);
        n.epoch++;
        await this.startNode(n);
        await this.pump();
        return;
      }
      case 'reload': {
        const n = this.node(ev.dev);
        await this.call(n, 'reload', () => n.engine.reload(this.text));
        await this.pump();
        return;
      }
      default:
        throw new Error(`unknown event ${ev.t}`);
    }
  }

  /** The n-th page that is there now (any page, moved or new ones too). */
  pageAt(i) {
    const all = this.ws.paths();
    return all.length ? all[i % all.length] : null;
  }

  /** Play every event, then check what must hold over the whole run. */
  async run(events) {
    await this.boot();
    for (const ev of events) await this.play(ev);
    await this.settle();
    this.checkOnce();
    this.checkPageLimit();
    this.checkStateSize();
    return this;
  }

  // ---------------------------------------------------------------- what must hold over the whole run

  /**
   * The next 6:00 comes, with the computers running: afterwards every open task (that is not tombstoned) carries that
   * day in `bumped`. Whatever happened before, a daily schedule is not lost.
   */
  async settle() {
    const now = new Date(this.world.t);
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 5, 58);
    if (target.getTime() <= this.world.t) target.setDate(target.getDate() + 1);
    this.world.t = target.getTime();
    await this.tickAll();
    for (let i = 0; i < 80; i++) {
      this.world.advance(30_000);
      await this.tickAll();
    }
    // nobody has touched a page for 40 minutes: whatever the rules set off between them has died down by the last 15
    const quiet = this.world.t - 15 * 60_000;
    const busy = this.records.filter((r) => r.t >= quiet && r.status === 'done' && !['schedule', 'at', 'match'].includes(r.trig.kind));
    if (busy.length) {
      const rules = [...new Set(busy.map((r) => `${r.rule} on ${r.path} (${r.node})`))];
      this.violate(`rules are still running 25 minutes after the last edit, with nobody editing: ${busy.length} runs of ${rules.join(', ')}`);
    }
    if (!this.config.rules.includes('bump')) return;
    const today = dateText(this.world.t);
    for (const p of this.ws.paths()) {
      const f = lowerKeys(this.ws.front(p));
      if (f.type !== 'task' || f.complete === true || this.buried.has(String(f.id ?? ''))) continue;
      if (String(f.bumped ?? '') !== today) this.violate(`the daily 6:00 schedule did not reach ${p} on ${today} (bumped: ${f.bumped ?? 'never'})`);
    }
  }

  /** A schedule or a date is acted on once, on one computer, however many restarts, sleeps and computers there are. */
  checkOnce() {
    const seen = new Map();
    for (const r of this.records) {
      if (r.status !== 'done' || (r.trig.kind !== 'schedule' && r.trig.kind !== 'at')) continue;
      const key = `${r.rule}|${r.path}|${r.trig.kind}|${r.trig.at ?? ''}|${r.trig.value ?? ''}|${r.trig.offset ?? ''}`;
      const prev = seen.get(key);
      if (prev) this.violate(`${r.rule} ran twice for the same ${r.trig.kind} on ${r.path}: on ${prev.node} at ${new Date(prev.t).toISOString()} and on ${r.node} at ${new Date(r.t).toISOString()}`);
      else seen.set(key, r);
    }
  }

  /** The circuit breaker: no rule acts on one page more than 6 times in 10 minutes (on one computer, between restarts). */
  checkPageLimit() {
    const runs = new Map();
    for (const r of this.records) {
      if (!r.steps.some((s) => s.status === 'done') || r.rule === 'tombstones') continue;
      const k = `${r.node}|${r.epoch}|${r.rule}|${r.path}`;
      (runs.get(k) ?? runs.set(k, []).get(k)).push(r.t);
    }
    for (const [k, ts] of runs) {
      for (let i = 0; i + 6 < ts.length; i++) if (ts[i + 6] - ts[i] < 600_000) {
        this.violate(`${k}: acted 7 times within 10 minutes (the limit is 6)`);
        break;
      }
    }
  }

  /** What each computer keeps between runs stays small. */
  checkStateSize() {
    for (const n of this.nodes) {
      const size = JSON.stringify(n.host.state ?? {}).length;
      if (size > 200_000) this.violate(`${n.id}: the saved state has grown to ${size} bytes`);
    }
  }

  /** The workspace at the end, with random ids replaced, to compare two runs of the same scenario. */
  fingerprint() {
    const ids = new Map();
    const norm = (text) => text.replace(/^id: (.+)$/gm, (_, v) => `id: ${ids.get(v) ?? ids.set(v, `id${ids.size}`).get(v)}`);
    return JSON.stringify({
      pages: this.ws.paths().map((p) => [p, norm(this.ws.text(p))]),
      runs: this.records.map((r) => [r.node, r.t, r.rule, r.path, r.trig.kind, r.status]),
    });
  }
}
