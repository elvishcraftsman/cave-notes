/**
 * The automation engine. It knows nothing about Electron, SQLite or files: everything it needs comes through `host`.
 *
 * host = {
 *   root, now(): Date,
 *   search(query, thisPath?) -> { paths: string[], errors: string[] }     the workspace's own query language
 *   pageInfo(path) -> { path, title, mtimeMs, attrs: { key: [{ type, text, num }] } } | null
 *   absolutePath(path) -> string
 *   resolvePage(ref, fromPath) -> path | null                              a title, file name, alias or path
 *   readText(path) -> { text, hash } | null,  writeText(path, text, baseHash) -> { ok }
 *   templateText(name, fromPath, title) -> text | null    (optional) a new page's text from a template, as New Page makes it
 *   setProperties(path, { key: value | null }) -> { changed }
 *   createPage({ parent, name, content, path? }) -> { path, created }      created:false when it already exists
 *   movePage(path, destination) -> { moved, to?, reason? }
 *   notify({ title, body, path }),  js({ ruleId, code, input, timeoutMs, page }) -> { ok, value, logs } | { ok: false, error } | { denied, reason }  (optional: without it scripts run in the sandbox directly),  shell(spec) -> { code, stdout, stderr, timedOut?, denied?, reason? }
 *   loadState() / saveState(obj)        this computer's own bookkeeping (not synced)
 *   readDevices() -> [{ id, name, seen, fired }],  writeDevice(obj)   one small file per computer (synced)
 *   appendLog(entry)                    optional
 * }
 *
 * Several computers may run the same rules on the same synced notes. Three things keep that safe:
 *  1. rules marked `runs: once` wait their turn, and look again before acting. The computer where the person made
 *     the edit (`origin: 'local'`) acts at once. A change that arrived from outside (`origin: 'external'`: sync, another
 *     program) never goes first while other computers are live: it leaves the first slot to the computer where the edit
 *     was made, and its own turn comes one `sync_delay` later, per computer in order. Without an origin (time triggers,
 *     start-up) the live computers simply take turns, the first at once;
 *  2. every computer writes the keys of what it has done into its own device file, and checks the others' first;
 *  3. every action does nothing when its work is already done, and what it writes does not depend on the clock
 *     of the computer that wrote it.
 */
import { DateValue, addDuration, parseClock, parseDateValue, startOfDay, withClock } from './dates.js';
import { lastCronBetween } from './cron.js';
import { evaluate, render, splitTemplate, stringify, truthy } from './expr.js';
import { runActions } from './actions.js';
import { runSandbox } from '#sandbox';
import { DEFAULT_SETTINGS, coerceAnswers, parseAutomations, previewAnswers } from './schema.js';

/** A label or default that could not be worked out (yet). */
const UNSHOWN = Symbol('unshown');

/** The names an expression can use. The documentation is checked against this list. */
export const VARIABLES = ['now', 'today', 'this', 'old', 'new', 'rule', 'trigger', 'device', 'let', 'created', 'shell', 'ask', 'settings', 'selection', 'words', 'characters'];
/** The built-in properties of `this`. */
/** The words and characters of a text, as a plugin sees them. A word is a run of non-space characters with a letter or digit in it, so a lone `-` or `#` of Markdown is not one. */
export function textStats(text) {
  const t = String(text ?? '');
  const words = t.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  return { words, characters: [...t].length };
}

export const THIS_FIELDS = ['title', 'path', 'name', 'folder', 'parent', 'modified'];

const DAY = 86_400_000;
const LEDGER_KEEP = 30 * DAY;
const MATCH_EVERY = 5 * 60_000;
const AT_EVERY = 60_000;
/** The circuit breaker: in any ten minutes, a rule may act on one page this many times... */
const PAGE_WINDOW = 600_000;
const PAGE_MAX_RUNS = 6;
/** ...and fail there this many times without changing anything. Runs skipped by a condition are not counted: they write nothing, so they cannot loop. */
const PAGE_MAX_FAILURES = 30;

const posix = (p) => String(p).replace(/\\/g, '/');
const baseName = (p) => posix(p).split('/').pop().replace(/\.[^.]+$/, '');
const dirName = (p) => {
  const parts = posix(p).split('/');
  parts.pop();
  return parts.join('/');
};

/** An index attribute (list of { type, text, num }) as a value an expression can use. */
export function attrValue(entries) {
  if (!entries || entries.length === 0) return null;
  const one = (e) => {
    // a blank attribute (there, with nothing in it) is empty whatever its declared type, never 0 or false
    if (e.text === '' && (e.num === null || e.num === undefined)) return null;
    if (e.type === 'date') return parseDateValue(e.text) ?? (typeof e.num === 'number' ? new DateValue(e.num + new Date(e.num).getTimezoneOffset() * 60_000, true) : e.text);
    if (e.type === 'number') return typeof e.num === 'number' ? e.num : Number(e.text);
    if (e.type === 'bool') return String(e.text).toLowerCase() === 'true';
    return e.text;
  };
  return entries.length === 1 ? one(entries[0]) : entries.map(one);
}

const textOf = (entries) => (entries && entries.length > 0 ? entries.map((e) => e.text).join('\n') : null);
const has = (text, want) => text !== null && text.split('\n').some((t) => t.toLowerCase() === String(want).toLowerCase());

/** Put the page in place of `$this` / `$parent` in a query. */
export function substituteThis(query, path) {
  if (!path) return query;
  const parent = dirName(path);
  // `\$this` is the words "$this" from a page (put there by renderQuery), not the page itself
  // one pass, so a folder or page whose name holds "$this" is not filled in a second time
  return query.replace(/(?<!\\)\$(parent|this)\b/g, (_m, which) => JSON.stringify(which === 'this' ? path : parent ? `${parent}.md` : ''));
}

/** how long the last values of a deleted page are kept, in case it was moved */
const GRAVE_MS = 60_000;
/** How long another computer remembers that a page's text came from a rule here, and how deep in a chain that rule was. */
const WROTE_KEEP = 15 * 60_000;
const WROTE_MAX = 500;
/** Triggers that react to a page changing: a run of one of them can be a step in a chain of rules setting each other off. */
const REACTING = new Set(['change', 'modified', 'created']);

/** A short hash of a page's text (FNV-1a), the same on every computer: is the text that arrived the text a rule wrote? */
function textHash(text) {
  let h = 0x811c9dc5;
  const s = String(text).replace(/\r\n/g, '\n');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36) + s.length.toString(36);
}
/** ticks come about every half minute: a longer silence means the computer was asleep (or the app was frozen) */
const WAKE_GAP = 3 * 60_000;
/** how long a deleted page is remembered (tombstones) */
const TOMB_KEEP = 365 * DAY;
/** how long a page about to be deleted is waited for (the person may cancel the deletion) */
const DELETING_MS = 15 * 60_000;
/** the rule-like name tombstone work is logged under */
const TOMB_RULE = { id: 'tombstones', name: 'Tombstones' };

export class AutomationEngine {
  /** @param {{ host: object, deviceId: string, deviceName?: string, log?: (level:string, msg:string) => void }} o */
  constructor({ host, deviceId, deviceName, log }) {
    this.host = host;
    this.deviceId = String(deviceId);
    this.deviceName = deviceName || String(deviceId);
    this.logger = log ?? (() => {});
    this.rules = [];
    this.userOff = new Set(); // ids of rules the person switched off on this computer (they stay in the file)
    this.settings = { ...DEFAULT_SETTINGS };
    this.problems = [];
    this.state = { v: 1, snapshot: {}, members: {}, sched: {}, pending: [], fired: {}, buried: {}, cameBack: {} };
    this.ownWrites = new Map(); // path -> { depth, until }
    this.wrote = new Map(); // path -> { depth, at, hash }: what this computer's rules wrote lately (told to the others, see remoteDepth)
    this.recent = []; // timestamps of recent runs (global rate limit)
    this.perPage = new Map(); // rule|path -> { wrote: timestamps, failed: timestamps } (circuit breaker)
    this.history = []; // the last entries of the log
    this.running = new Set();
    this.grave = new Map(); // path -> { at, snap: { prop: value } }: pages deleted a moment ago, in case they were moved
    this.lastBeat = 0;
    this.lastTickAt = 0;
    this.holdUntil = 0; // until then, nothing that did not start on this computer is acted on: sync may still be catching up
    this.deleting = new Map(); // path -> { id, at, title }: pages the person is deleting in this app (tombstones)
    this.lastAt = 0;
    this.lastMatch = 0;
    this.matchLater = null; // a check for pages that start to match was put off: the origin of the change that asked for it
    this.deviceCache = { at: 0, list: [] };
    this.dirty = false;
    this.ledgerDirty = false;
    this.started = false;
  }

  now() {
    return this.host.now();
  }

  note(level, msg) {
    this.logger(level, msg);
  }

  // ---------------------------------------------------------------- loading

  /** Read the rules (text of the automations file, or null). Safe to call again whenever the file changes. */
  async load(text) {
    const parsed = parseAutomations(text);
    this.rules = parsed.rules;
    for (const r of this.rules) r.disabledByUser = this.userOff.has(r.id);
    this.settings = parsed.settings;
    this.problems = [...parsed.errors.map((m) => ({ level: 'error', message: m })), ...parsed.warnings.map((m) => ({ level: 'warn', message: m }))];
    for (const p of this.problems) this.note(p.level === 'error' ? 'error' : 'warn', `automations: ${p.message}`);
    const saved = await this.host.loadState?.();
    if (saved && saved.v === 1 && !this.started) {
      const { chain, ...rest } = saved;
      this.state = { ...this.state, ...rest };
      // how deep in a chain of rules the pages this computer's rules just wrote are: kept over a restart, or a chain that
      // was going on when the app closed would start counting again from nothing and outlive max_depth
      const t = this.now().getTime();
      for (const [p, o] of Object.entries(chain?.own ?? {})) if (o && Number(o.until) >= t) this.ownWrites.set(p, { depth: Number(o.depth) || 0, until: Number(o.until) });
      for (const [p, w] of Object.entries(chain?.wrote ?? {})) if (w && t - Number(w.at) <= WROTE_KEEP) this.wrote.set(p, w);
    }
    const ids = new Set(this.rules.map((r) => r.id));
    for (const k of Object.keys(this.state.members)) if (!ids.has(k)) delete this.state.members[k];
    for (const k of Object.keys(this.state.sched)) if (!ids.has(k)) delete this.state.sched[k];
    const props = new Set(this.activeRules().flatMap((r) => r.triggers.filter((t) => t.kind === 'change').map((t) => t.prop)));
    for (const k of Object.keys(this.state.snapshot)) if (!props.has(k)) delete this.state.snapshot[k];
    this.dirty = true;
    return { rules: this.rules.length, problems: this.problems };
  }

  /** The rules file changed: read it again and catch up for anything the new rules care about. */
  async reload(text) {
    const r = await this.load(text);
    if (this.started) {
      await this.catchUp();
      await this.tick();
    }
    return r;
  }

  /** Switch rules off (or on again) for this computer: `ids` is the whole list of rules that are off. */
  setUserOff(ids) {
    this.userOff = new Set(ids);
    for (const r of this.rules) r.disabledByUser = this.userOff.has(r.id);
    this.dirty = true;
  }

  activeRules() {
    return this.rules.filter((r) => r.enabled && !r.disabledByUser);
  }

  /** Begin: catch up on what happened while the app was closed (changes, missed schedules, due dates). */
  async start() {
    this.started = true;
    await this.hold('the app started');
    await this.catchUp();
    await this.tick();
  }

  // ---------------------------------------------------------------- this computer among the others

  /** The other computers' files, read at most every 10 s; `fresh` reads them now (to look again just before acting). */
  async devices(fresh = false) {
    const t = this.now().getTime();
    if (fresh || t - this.deviceCache.at > 10_000) {
      try {
        this.deviceCache = { at: t, list: (await this.host.readDevices?.()) ?? [] };
      } catch (e) {
        this.note('warn', `automations: could not read the other computers' files: ${e.message}`);
        this.deviceCache = { at: t, list: [] };
      }
    }
    return this.deviceCache.list;
  }

  /** How many live computers come before this one (0 = go first). */
  async rank() {
    const t = this.now().getTime();
    const others = (await this.devices()).filter((d) => d.id !== this.deviceId && t - Number(d.seen) <= this.settings.liveWindowMs);
    const prio = this.settings.devices;
    const score = (d) => {
      const k = Math.max(prio.indexOf(String(d.name ?? '').toLowerCase()), prio.indexOf(String(d.id).toLowerCase()));
      return k < 0 ? prio.length : k;
    };
    const me = { id: this.deviceId, name: this.deviceName };
    const all = [...others, me].sort((a, b) => score(a) - score(b) || String(a.id).localeCompare(String(b.id)));
    return all.findIndex((d) => d.id === this.deviceId);
  }

  /** True when no other computer has been seen recently, so nobody else can be reacting to the same change. */
  async aloneHere() {
    const t = this.now().getTime();
    return !(await this.devices()).some((d) => d.id !== this.deviceId && t - Number(d.seen) <= this.settings.liveWindowMs);
  }

  /**
   * After the app starts or the computer wakes up, the synced folder may still be catching up: a page deleted on another
   * computer can still be here, and a page edited there can still be old here. Acting on it now could undo that work (a
   * write to a page deleted elsewhere brings it back). So for `wake_delay`, nothing is acted on except what the person does
   * on this computer; what comes due meanwhile waits until then and is looked at again. Only when other computers share
   * the workspace: alone, there is nothing to catch up with.
   */
  async hold(reason) {
    const ms = this.settings.wakeDelayMs;
    if (!(ms > 0)) return;
    if (!(await this.devices()).some((d) => d.id !== this.deviceId)) return;
    const t = this.now().getTime();
    if (t + ms <= this.holdUntil) return;
    this.holdUntil = t + ms;
    // runs already waiting their turn took it before the computer slept, from what it knew then: they wait for sync too,
    // and take their turn again among the computers that are about when the wait is over
    for (const e of this.state.pending) {
      if (e.origin === 'local') continue;
      e.afterHold = true;
      if (e.due < this.holdUntil) e.due = this.holdUntil;
      this.dirty = true;
    }
    this.note('info', `automations: ${reason}; waiting ${Math.round(ms / 1000)} s for sync to catch up before acting on anything that did not start on this computer`);
  }

  async doneElsewhere(key) {
    // read now, not the copy from up to 10 s ago: another computer may have acted in the meantime (its timer ran late, say)
    for (const d of await this.devices(true)) if (d.id !== this.deviceId && d.fired && d.fired[key]) return d;
    return null;
  }

  async heartbeat(force = false) {
    if (!this.host.writeDevice) return;
    if (!this.activeRules().some((r) => r.runs === 'once') && !this.settings.tombstones) return;
    const t = this.now().getTime();
    if (!force && t - this.lastBeat < this.settings.heartbeatMs) return;
    this.lastBeat = t;
    const fired = Object.fromEntries(Object.entries(this.state.fired).sort((a, b) => b[1] - a[1]).slice(0, 2000));
    const device = { id: this.deviceId, name: this.deviceName, seen: t, version: 1, fired };
    for (const [p, w] of this.wrote) if (t - w.at > WROTE_KEEP) this.wrote.delete(p);
    if (this.wrote.size > 0) device.wrote = Object.fromEntries(this.wrote);
    if (Object.keys(this.state.buried).length > 0) device.buried = this.state.buried;
    try {
      await this.host.writeDevice(device);
    } catch (e) {
      this.note('warn', `automations: could not write this computer's file: ${e.message}`);
    }
  }

  // ---------------------------------------------------------------- context for expressions and actions

  thisOf(info, path) {
    if (path === null || path === undefined) return { title: '', path: '', name: '', folder: '', parent: '', modified: null };
    if (!info) return { title: baseName(path), path, name: baseName(path), folder: dirName(path), parent: '', modified: null };
    const out = {};
    for (const [k, v] of Object.entries(info.attrs ?? {})) out[k.toLowerCase()] = attrValue(v);
    const parent = dirName(info.path);
    Object.assign(out, {
      title: info.title,
      path: info.path,
      name: baseName(info.path),
      folder: parent,
      parent: parent ? `${parent}.md` : '',
      modified: typeof info.mtimeMs === 'number' ? new DateValue(info.mtimeMs, false) : null,
    });
    return out;
  }

  varsFor(rule, info, path, trig) {
    const now = this.now();
    const props = {};
    const oldP = {};
    if ((trig.kind === 'change' || trig.kind === 'manual') && trig.prop) {
      oldP[trig.prop] = trig.old === null || trig.old === undefined ? null : trig.old.includes('\n') ? trig.old.split('\n') : trig.old;
      props[trig.prop] = trig.new === null || trig.new === undefined ? null : trig.new.includes('\n') ? trig.new.split('\n') : trig.new;
    }
    return {
      now: new DateValue(now.getTime(), false),
      today: startOfDay(new DateValue(now.getTime(), false)),
      this: this.thisOf(info, path),
      old: oldP,
      new: props,
      rule: { id: rule.id, name: rule.name },
      trigger: {
        kind: trig.kind,
        property: trig.prop ?? null,
        from: trig.old ?? null,
        to: trig.new ?? null,
        at: trig.at === undefined || trig.at === null ? null : new DateValue(trig.at, false),
      },
      device: { id: this.deviceId, name: this.deviceName },
      // the values of the plugin's settings page, for a rule of an installed plugin (an empty list for any other rule)
      settings: { ...(this.host.settingsFor?.(rule.source) ?? {}) },
    };
  }

  // ---------------------------------------------------------------- reacting to changes

  /**
   * The workspace changed: `changes` = [{ path, kind: 'created' | 'modified' | 'deleted', origin?: 'local' | 'external' }],
   * after the index looked again. `local` = this computer's own app wrote it (a person's save, or a rule's write);
   * `external` = it was changed by something else (sync, another program); left out when that is not known.
   * Each rule whose trigger fits is queued; this returns when they have been queued (and, for rules that go first, run).
   */
  async onChanges(changes, moves = []) {
    if (!this.started || changes.length === 0) return;
    const t = this.now().getTime();
    await this.noticeWake(t);
    for (const [p, o] of this.ownWrites) if (o.until < t) this.ownWrites.delete(p);
    for (const [p, g] of this.grave) if (t - g.at > GRAVE_MS) this.grave.delete(p);
    // A page that was moved or renamed is the same page: what is known about it (the last value of each property a rule watches,
    // whether it matched) goes with it, so that a rule does not take it for a page that has just arrived.
    for (const m of moves) this.carry(m.from, m.to);
    const cache = new Map();
    const whereSet = async (rule) => {
      if (!cache.has(rule.id)) cache.set(rule.id, new Set(rule.where ? (await this.query(rule, rule.where)).paths : []));
      return cache.get(rule.id);
    };
    // a change that came from elsewhere may be the write of a rule on another computer: it carries that rule's depth
    const depths = new Map();
    const depthFor = async (c) => {
      if (!depths.has(c.path)) depths.set(c.path, c.origin === 'local' || c.kind === 'deleted' ? this.depthOf(c.path) : Math.max(this.depthOf(c.path), await this.remoteDepth(c.path)));
      return depths.get(c.path);
    };
    const work = [];
    // Several rules may watch the same property. Read each property's old and new value once per page, so the first
    // rule does not move the snapshot on and leave the others seeing no change.
    const seen = new Map(); // `${prop}|${path}` -> { info, old, now } | null (the page could not be read)
    for (const rule of this.activeRules()) {
      for (const trig of rule.triggers) {
        if (trig.kind === 'created' || trig.kind === 'modified' || trig.kind === 'deleted') {
          for (const c of changes) {
            if (c.kind !== trig.kind) continue;
            if (rule.where && c.kind !== 'deleted' && !(await whereSet(rule)).has(c.path)) continue;
            work.push({ rule, path: c.path, trig: { kind: trig.kind }, depth: await depthFor(c), mtime: await this.mtimeOf(c.path), origin: c.origin });
          }
        } else if (trig.kind === 'change') {
          for (const c of changes) {
            if (c.kind === 'deleted') {
              // kept for a while: the page may turn out to have been moved (the move is told after the deletion, when the batches are split)
              const was = this.state.snapshot[trig.prop]?.[c.path];
              if (was !== undefined) (this.grave.get(c.path) ?? this.grave.set(c.path, { at: t, snap: {} }).get(c.path)).snap[trig.prop] = was;
              this.snap(trig.prop, c.path, undefined);
              continue;
            }
            const k = `${trig.prop}|${c.path}`;
            if (!seen.has(k)) {
              const info0 = await this.host.pageInfo(c.path);
              if (!info0) {
                seen.set(k, null);
              } else {
                const now0 = textOf(info0.attrs?.[trig.prop] ?? this.attrCI(info0, trig.prop));
                const before = this.state.snapshot[trig.prop]?.[c.path];
                this.snap(trig.prop, c.path, now0);
                seen.set(k, { info: info0, old: before === undefined ? null : before, now: now0 });
              }
            }
            const s = seen.get(k);
            if (!s) continue;
            const { info, old, now } = s;
            if (old === now) continue;
            if (trig.from !== null && !has(old, trig.from)) continue;
            if (trig.to !== null && !has(now, trig.to)) continue;
            if (rule.where && !(await whereSet(rule)).has(c.path)) continue;
            work.push({ rule, path: c.path, trig: { kind: 'change', prop: trig.prop, old, new: now }, depth: await depthFor(c), mtime: info.mtimeMs, origin: c.origin });
          }
        }
      }
    }
    for (const w of work) await this.fire(w.rule, w.path, w.trig, w.depth, w.mtime, w.origin);
    // a page deleted on purpose that turns up again (sync brought it back) is pointed out
    if (this.settings.tombstones) for (const c of changes) if (c.kind !== 'deleted' && c.origin !== 'local') await this.checkCameBack(c.path);
    // a page that starts to match takes the origin of its own change; one that starts to match because of a change to
    // another page has no origin (it is no more this computer's person's doing than any other computer's)
    await this.checkMatches(false, new Map(changes.filter((c) => c.origin).map((c) => [c.path, c.origin])));
    await this.flush();
  }

  attrCI(info, prop) {
    for (const [k, v] of Object.entries(info.attrs ?? {})) if (k.toLowerCase() === prop) return v;
    return undefined;
  }

  /** A page now at `to` was at `from`: its known values and its membership of the matches move with it. */
  carry(from, to) {
    if (from === to) return;
    const grave = this.grave.get(from);
    for (const prop of new Set([...Object.keys(this.state.snapshot), ...Object.keys(grave?.snap ?? {})])) {
      const s = (this.state.snapshot[prop] ??= {});
      const val = s[from] ?? grave?.snap[prop];
      delete s[from];
      if (val !== undefined) s[to] = val;
    }
    this.grave.delete(from);
    for (const [id, list] of Object.entries(this.state.members)) {
      if (list.includes(from)) this.state.members[id] = [...new Set(list.map((p) => (p === from ? to : p)))];
    }
    this.dirty = true;
  }

  snap(prop, path, text) {
    const s = (this.state.snapshot[prop] ??= {});
    if (text === undefined || text === null) delete s[path];
    else s[path] = text;
    this.dirty = true;
  }

  depthOf(path) {
    const o = this.ownWrites.get(path);
    return o && o.until >= this.now().getTime() ? o.depth : 0;
  }

  /**
   * A rule here wrote this page, at this depth of a chain: remember the text it left, for the other computers. When that
   * text arrives there by sync, they go on counting from this depth instead of taking it for a new change, so a chain
   * of rules is stopped after max_depth however many computers take part in it.
   */
  async noteWrite(path, depth) {
    if (!path || !this.host.writeDevice) return;
    const r = await this.host.readText(path).catch(() => null);
    if (!r) return;
    this.wrote.delete(path);
    this.wrote.set(path, { depth, at: this.now().getTime(), hash: textHash(r.text) });
    while (this.wrote.size > WROTE_MAX) this.wrote.delete(this.wrote.keys().next().value);
    this.ledgerDirty = true;
    this.dirty = true;
  }

  /** How deep in a chain of rules the page's text is, when it is what a rule on another computer wrote (else 0). */
  async remoteDepth(path, fresh = false) {
    const t = this.now().getTime();
    const theirs = (await this.devices(fresh)).filter((d) => d.id !== this.deviceId && d.wrote && typeof d.wrote === 'object' && d.wrote[path]);
    if (theirs.length === 0) return 0;
    const r = await this.host.readText(path).catch(() => null);
    if (!r) return 0;
    const hash = textHash(r.text);
    let depth = 0;
    for (const d of theirs) {
      const w = d.wrote[path];
      if (w.hash === hash && t - Number(w.at) <= WROTE_KEEP) depth = Math.max(depth, Number(w.depth) || 0);
    }
    return depth;
  }

  async mtimeOf(path) {
    return (await this.host.pageInfo(path))?.mtimeMs ?? 0;
  }

  async query(rule, q, thisPath) {
    const r = await this.host.search(thisPath ? substituteThis(q, thisPath) : q, thisPath);
    if (r.errors && r.errors.length > 0) {
      const msg = `${rule.id}: the query "${q}" has a problem: ${r.errors.join('; ')}`;
      if (!this.problems.some((p) => p.message === msg)) {
        this.problems.push({ level: 'warn', message: msg });
        this.note('warn', `automations: ${msg}`);
      }
    }
    return { paths: r.paths ?? [], errors: r.errors ?? [] };
  }

  /** Rules with a `match` trigger: pages that now match the query and did not before. */
  /** `origins`: where the changes that asked for this check were made (path -> 'local' | 'external'), when known. */
  async checkMatches(force = false, origins = null) {
    const t = this.now().getTime();
    if (!force && t - this.lastMatch < 1000) {
      // not now (it just ran), but soon, and for whoever made these changes: a page the person made here is theirs to act
      // on first, not something every computer found at the same moment
      const later = this.matchLater?.origins ?? new Map();
      for (const [p, o] of origins ?? []) if (later.get(p) !== 'local') later.set(p, o);
      this.matchLater = { origins: later, at: t };
      return;
    }
    // ...as long as it is soon: after a restart or a sleep, nobody can say any more where it was made
    const known = new Map(this.matchLater && t - this.matchLater.at <= 60_000 ? this.matchLater.origins : []);
    for (const [p, o] of origins ?? []) known.set(p, o);
    this.matchLater = null;
    this.lastMatch = t;
    for (const rule of this.activeRules()) {
      for (const trig of rule.triggers) {
        if (trig.kind !== 'match') continue;
        const now = new Set((await this.query(rule, rule.where)).paths);
        const first = this.state.members[rule.id] === undefined;
        const before = new Set(this.state.members[rule.id] ?? []);
        this.state.members[rule.id] = [...now];
        this.dirty = true;
        if (first && !trig.existing) continue;
        for (const p of now) {
          if (before.has(p)) continue;
          await this.fire(rule, p, { kind: 'match' }, this.depthOf(p), await this.mtimeOf(p), known.get(p));
        }
      }
    }
  }

  // ---------------------------------------------------------------- time

  /** Called about every half minute: time triggers, rules waiting their turn, the heartbeat. */
  async tick() {
    if (!this.started) return;
    const now = this.now();
    const t = now.getTime();
    await this.noticeWake(t);
    this.lastTickAt = t;
    const held = t < this.holdUntil;
    await this.heartbeat();
    const waiting = held ? [] : this.state.pending.filter((e) => e.due <= t);
    this.state.pending = this.state.pending.filter((e) => !waiting.includes(e));
    for (const e of waiting) {
      // it waited for sync to catch up: now that the other computers have been heard from, it takes its turn among them
      if (e.afterHold) {
        delete e.afterHold;
        const rule = this.rules.find((r) => r.id === e.ruleId);
        // after waiting for sync it never takes the first slot: a computer that was awake all along saw this earlier and
        // may be about to take its own turn now; this one goes after it, and looks again
        const turn = rule ? await this.delayFor(rule, e.origin === 'local' ? 'local' : 'external', e.trig) : 0;
        if (turn > 0) {
          e.due = t + turn;
          this.state.pending.push(e);
          this.dirty = true;
          continue;
        }
      }
      await this.execute(e);
    }
    for (const rule of this.activeRules()) {
      for (const trig of rule.triggers) {
        // a missed schedule is not lost: it is seen as soon as the wait is over, with the pages as they are then
        if (trig.kind === 'schedule') {
          if (!held) await this.tickSchedule(rule, trig, now);
        }
        else if (trig.kind === 'at' && t - this.lastAt >= AT_EVERY) await this.tickAt(rule, trig, now);
      }
    }
    if (t - this.lastAt >= AT_EVERY) this.lastAt = t;
    if (this.matchLater || t - this.lastMatch >= MATCH_EVERY) await this.checkMatches(true);
    for (const [k, ts] of Object.entries(this.state.fired)) if (t - ts > LEDGER_KEEP) delete this.state.fired[k];
    for (const [k, b] of Object.entries(this.state.buried)) if (t - Number(b?.at ?? 0) > TOMB_KEEP) delete this.state.buried[k];
    for (const [k, at] of Object.entries(this.state.cameBack)) if (t - at > TOMB_KEEP) delete this.state.cameBack[k];
    await this.flush();
  }

  /**
   * The half-minute timer went quiet for minutes: the computer was asleep, and sync is catching up. Checked on every tick
   * and also on every change, since the watcher can report what sync brings in before the first tick after waking.
   */
  async noticeWake(t) {
    if (!this.lastTickAt || t - this.lastTickAt <= WAKE_GAP) return;
    this.deviceCache.at = 0; // the other computers' files may have changed meanwhile
    await this.hold(`nothing happened for ${Math.round((t - this.lastTickAt) / 60_000)} min (the computer was probably asleep)`);
    this.lastTickAt = t;
  }

  async tickSchedule(rule, trig, now) {
    const last = this.state.sched[rule.id];
    this.state.sched[rule.id] = now.getTime();
    this.dirty = true;
    if (last === undefined) return; // a new rule starts from now: no backfill
    const due = lastCronBetween(trig.parsed, new Date(last), now);
    if (!due) return;
    const paths = rule.where ? (await this.query(rule, rule.where)).paths : [null];
    for (const p of paths) await this.fire(rule, p, { kind: 'schedule', at: due.getTime() }, 0, 0);
  }

  async tickAt(rule, trig, now) {
    const q = rule.where ? `(${rule.where}) has:${trig.prop}` : `has:${trig.prop}`;
    const { paths } = await this.query(rule, q);
    const t = now.getTime();
    for (const p of paths) {
      const info = await this.host.pageInfo(p);
      if (!info) continue;
      const entries = this.attrCI(info, trig.prop);
      const text = entries?.[0]?.text;
      const base = parseDateValue(text ?? '');
      if (!base) continue;
      const moment = this.dueMoment(base, trig);
      if (moment.ms > t || t - moment.ms > trig.late) continue;
      await this.fire(rule, p, { kind: 'at', prop: trig.prop, value: text, offset: trig.offset, at: moment.ms }, 0, 0);
    }
  }

  dueMoment(base, trig) {
    let m = base.dateOnly ? withClock(base, trig.time) : base;
    if (trig.offset) m = addDuration(m, trig.offset);
    return m;
  }

  /** On start: changes made while the app was closed, and what came due meanwhile. */
  async catchUp() {
    // what changed in each watched property while the app was closed, worked out once per property and shared by every
    // rule that watches it (null: the property was not watched before, so there is nothing to compare with)
    const diffs = new Map();
    for (const rule of this.activeRules()) {
      for (const trig of rule.triggers) {
        if (trig.kind !== 'change') continue;
        const inWhere = rule.where ? new Set((await this.query(rule, rule.where)).paths) : null;
        if (!diffs.has(trig.prop)) {
          const { paths } = await this.query(rule, `has:${trig.prop}`);
          const prev = this.state.snapshot[trig.prop];
          const cur = {};
          for (const p of paths) {
            const info = await this.host.pageInfo(p);
            if (info) cur[p] = { text: textOf(this.attrCI(info, trig.prop)), mtime: info.mtimeMs };
          }
          let found = null;
          if (prev !== undefined) {
            found = [];
            for (const [p, v] of Object.entries(cur)) if (prev[p] !== v.text) found.push({ path: p, old: prev[p] ?? null, now: v.text, mtime: v.mtime });
            for (const p of Object.keys(prev)) if (!(p in cur)) found.push({ path: p, old: prev[p], now: null, mtime: 0 });
          }
          this.state.snapshot[trig.prop] = Object.fromEntries(Object.entries(cur).filter(([, v]) => v.text !== null).map(([p, v]) => [p, v.text]));
          this.dirty = true;
          diffs.set(trig.prop, found);
        }
        const changes = diffs.get(trig.prop);
        if (changes === null) continue;
        for (const c of changes) {
          if (trig.from !== null && !has(c.old, trig.from)) continue;
          if (trig.to !== null && !has(c.now, trig.to)) continue;
          if (c.now === null && trig.to !== null) continue;
          if (inWhere && !inWhere.has(c.path)) continue;
          await this.fire(rule, c.path, { kind: 'change', prop: trig.prop, old: c.old, new: c.now }, 0, c.mtime);
        }
      }
    }
    await this.checkMatches(true);
    if (this.settings.tombstones) {
      for (const p of (await this.query(TOMB_RULE, `has:${this.settings.tombstones.property}`)).paths) await this.checkCameBack(p);
    }
  }

  // ---------------------------------------------------------------- tombstones

  /** The page's id (the tombstones `property`), or null. */
  pageId(info) {
    if (!info || !this.settings.tombstones) return null;
    const v = textOf(this.attrCI(info, this.settings.tombstones.property));
    return v && v.trim() ? v.split('\n')[0].trim() : null;
  }

  /** Where and when a page with this id was deleted on purpose, by this computer or another: { at, path, title, by } or null. */
  async tombstone(id) {
    if (!id || !this.settings.tombstones) return null;
    const own = this.state.buried[id];
    if (own) return { ...own, by: this.deviceName };
    for (const d of await this.devices()) {
      if (d.id !== this.deviceId && d.buried && typeof d.buried === 'object' && d.buried[id]) return { ...d.buried[id], by: d.name ?? d.id };
    }
    return null;
  }

  /** Why rules leave this page alone (it was deleted on purpose and has come back), or null. */
  async buriedReason(info) {
    const tomb = await this.tombstone(this.pageId(info));
    if (!tomb) return null;
    return `this page was deleted on ${tomb.by} on ${new Date(tomb.at).toISOString().slice(0, 10)} (its ${this.settings.tombstones.property} has a tombstone), so rules leave it alone`;
  }

  /**
   * The person is about to delete these pages in this app (before the confirmation). Remember the ids of the ones the
   * tombstones setting covers, while they can still be read. Returns how many.
   */
  async beforeDelete(paths) {
    const ts = this.settings.tombstones;
    if (!ts || paths.length === 0) return 0;
    const t = this.now().getTime();
    for (const [p, e] of this.deleting) if (t - e.at > DELETING_MS) this.deleting.delete(p);
    const q = ts.where ? `(${ts.where}) has:${ts.property}` : `has:${ts.property}`;
    const covered = new Set((await this.query(TOMB_RULE, q)).paths);
    let n = 0;
    for (const p of paths) {
      if (!covered.has(p)) continue;
      const info = await this.host.pageInfo(p);
      const id = this.pageId(info);
      if (!id) continue;
      this.deleting.set(p, { id, at: t, title: info.title });
      n++;
    }
    return n;
  }

  /** The person deleted these pages in this app: those that are really gone get a tombstone, which every computer sees. */
  async afterDelete(paths) {
    const t = this.now().getTime();
    let n = 0;
    for (const p of paths) {
      const e = this.deleting.get(p);
      if (!e) continue;
      this.deleting.delete(p);
      if (t - e.at > DELETING_MS || (await this.host.pageInfo(p))) continue;
      this.state.buried[e.id] = { at: t, path: p, title: e.title };
      delete this.state.cameBack[e.id];
      this.record({ rule: TOMB_RULE, path: p, trig: { kind: 'deleted' }, status: 'done', detail: `remembered as deleted (${this.settings.tombstones.property}: ${e.id})` });
      n++;
    }
    if (n > 0) {
      this.dirty = true;
      await this.heartbeat(true); // tell the other computers at once
      await this.flush();
    }
    return n;
  }

  /** A page whose id has a tombstone is here: say so once (per deletion), and move it aside when the setting asks. */
  async checkCameBack(path) {
    const ts = this.settings.tombstones;
    const info = await this.host.pageInfo(path);
    const id = this.pageId(info);
    const tomb = await this.tombstone(id);
    if (!tomb || (this.state.cameBack[id] ?? 0) >= tomb.at) return;
    this.state.cameBack[id] = this.now().getTime();
    this.dirty = true;
    if (ts.cameBack === 'ignore') return;
    let where = path;
    if (ts.cameBack !== 'notify') {
      try {
        const r = await this.host.movePage(path, ts.cameBack);
        if (r.moved) where = r.to;
      } catch (e) {
        this.note('warn', `automations: could not move ${path} aside: ${e.message}`);
      }
    }
    const day = new Date(tomb.at).toISOString().slice(0, 10);
    this.record({ rule: TOMB_RULE, path: where, trig: { kind: 'created' }, status: 'done', detail: `came back after being deleted on ${tomb.by} on ${day}${where !== path ? `; moved to ${where}` : ''}` });
    try {
      await this.host.notify({
        title: 'A deleted page came back',
        body: `"${info.title}" was deleted on ${tomb.by} on ${day} but is here again, probably restored by sync. Rules leave it alone. Delete it again, or remove its ${ts.property} to keep it.`,
        path: where,
      });
    } catch {
      /* a courtesy */
    }
  }

  // ---------------------------------------------------------------- firing

  /**
   * What identifies one occurrence of a trigger, the same on every computer. Times of edits are rounded to ten
   * minutes: the same edit seen on two computers can differ by seconds (the first computer's own rule writes to the
   * page), but a genuinely new edit is almost always later than that.
   */
  fingerprint(rule, path, trig, mtimeRaw) {
    const p = path ?? '';
    const mtime = Math.floor((mtimeRaw || 0) / 600_000);
    switch (trig.kind) {
      // a person can tick a task, see a rule untick it, and tick it again within minutes: each tick is its own occurrence
      case 'change': return `${rule.id}|${p}|change|${trig.prop}|${trig.new ?? ''}|${Math.floor((mtimeRaw || 0) / 60_000)}`;
      case 'at': return `${rule.id}|${p}|at|${trig.value}|${trig.offset ?? ''}`;
      case 'schedule': return `${rule.id}|${p}|schedule|${trig.at}`;
      default: return `${rule.id}|${p}|${trig.kind}|${mtime}`;
    }
  }

  deviceAllowed(rule) {
    if (rule.device === null) return true;
    const want = rule.device.trim().toLowerCase();
    return want === this.deviceId.toLowerCase() || want === this.deviceName.toLowerCase();
  }

  /** Decide whether and when to run a rule for a page; runs it now if this computer goes first. */
  async fire(rule, path, trig, depth, mtime, origin = undefined) {
    if (!this.deviceAllowed(rule)) return;
    const key = this.fingerprint(rule, path, trig, mtime);
    // A change is only seen once (the snapshot of the property sees to that), so a rule that runs on this computer alone
    // needs no ledger for it: remembering it would swallow a second, genuine change made a few minutes later.
    const remembered = trig.kind === 'change' && (rule.runs !== 'once' || (await this.aloneHere())) ? false : this.state.fired[key];
    if (remembered || this.state.pending.some((e) => e.key === key) || this.running.has(key)) return;
    if (depth >= this.settings.maxDepth) {
      this.record({ rule, path, trig, status: 'skipped', detail: `not run: it would be the ${depth + 1}th rule in a chain of rules reacting to each other (limit ${this.settings.maxDepth})` });
      return;
    }
    const t = this.now().getTime();
    this.recent = this.recent.filter((x) => t - x < 60_000);
    if (this.recent.length >= this.settings.maxRunsPerMinute) {
      this.record({ rule, path, trig, status: 'skipped', detail: `not run: more than ${this.settings.maxRunsPerMinute} rule runs in a minute (a rule may be looping)` });
      return;
    }
    const hits = this.pageHits(rule, path, t);
    if (hits.wrote.length >= PAGE_MAX_RUNS) {
      this.record({ rule, path, trig, status: 'skipped', detail: `not run: this rule has acted on this page ${PAGE_MAX_RUNS} times in 10 minutes (it may be undoing its own work)` });
      return;
    }
    if (hits.failed.length >= PAGE_MAX_FAILURES) {
      this.record({ rule, path, trig, status: 'skipped', detail: `not run: this rule has failed on this page ${PAGE_MAX_FAILURES} times in 10 minutes` });
      return;
    }
    this.recent.push(t);
    // Just started or woke up: let sync catch up first. Who goes first is settled when the wait is over, not now: the
    // other computers' files may be hours old now (they were asleep too) and every computer would think it goes first.
    const held = origin !== 'local' && t < this.holdUntil;
    const delay = held ? this.holdUntil - t : await this.delayFor(rule, origin, trig);
    const entry = { key, ruleId: rule.id, path, trig, depth, due: t + delay, ...(origin ? { origin } : {}), ...(held ? { afterHold: true } : {}) };
    if (delay > 0) {
      entry.queuedAt = t;
      this.state.pending.push(entry);
      this.dirty = true;
      return;
    }
    await this.execute(entry);
  }

  /** The runs of a rule on a page in the last ten minutes that count towards the circuit breaker. */
  pageHits(rule, path, t = this.now().getTime()) {
    const pk = `${rule.id}|${path ?? ''}`;
    const o = this.perPage.get(pk) ?? { wrote: [], failed: [] };
    const fresh = { wrote: o.wrote.filter((x) => t - x < PAGE_WINDOW), failed: o.failed.filter((x) => t - x < PAGE_WINDOW) };
    this.perPage.set(pk, fresh);
    return fresh;
  }

  /**
   * Count a finished run. A run that did something (any action done, even when a later one failed) counts as acting
   * on the page; a failure that did nothing counts as a failure; a run skipped by where, if, require, unless or an
   * action's own if counts as nothing.
   */
  countRun(rule, path, res) {
    const t = this.now().getTime();
    const hits = this.pageHits(rule, path, t);
    const acted = (res.steps ?? []).some((s) => s.status === 'done');
    if (acted) hits.wrote.push(t);
    else if (res.status === 'failed') hits.failed.push(t);
  }

  /**
   * How long this computer waits before acting on a trigger. The computer where the person made the edit goes first,
   * so a person never waits for a turn that is not theirs. Every other computer leaves that first slot free (if it did
   * not, the one that sorts first would act at the same moment as the one the person is using) and, as before, takes
   * its place in the order after it, looking again before acting.
   */
  async delayFor(rule, origin, trig = null) {
    if (rule.runs !== 'once') return 0;
    if (origin === 'local') return 0;
    const rank = await this.rank();
    // Only the clock is seen by every computer at the same moment: for a schedule or a date the first in order goes at once.
    // Anything else happened to a page somewhere, and where is not always known here (a page found by the periodic check,
    // a change seen after a restart): it is treated as coming from elsewhere, so it never takes a slot that another
    // computer, which does know it came from elsewhere, also takes.
    const clock = trig && (trig.kind === 'schedule' || trig.kind === 'at');
    if ((origin === 'external' || !clock) && !(await this.aloneHere())) return (rank + 1) * this.settings.syncDelayMs;
    return rank * this.settings.syncDelayMs;
  }

  async execute(entry) {
    const rule = this.rules.find((r) => r.id === entry.ruleId);
    // switched off (in the file, or on this computer) after this was queued: it does not run
    if (!rule || !rule.enabled || rule.disabledByUser) return;
    const { path, trig, key } = entry;
    if (this.running.has(key)) return;
    this.running.add(key);
    try {
      if (rule.runs === 'once') {
        const other = await this.doneElsewhere(key);
        if (other) {
          this.mark(key, false);
          return this.record({ rule, path, trig, status: 'skipped', detail: `already done by ${other.name ?? other.id}` });
        }
      }
      // the other computer's file may have arrived after the page did: is this text a step in a chain of rules there?
      let depth = entry.depth;
      if (entry.origin !== 'local' && REACTING.has(trig.kind) && path) depth = Math.max(depth, await this.remoteDepth(path, true));
      if (depth >= this.settings.maxDepth) {
        this.mark(key, false);
        return this.record({ rule, path, trig, status: 'skipped', detail: `not run: it would be the ${depth + 1}th rule in a chain of rules reacting to each other (limit ${this.settings.maxDepth})` });
      }
      // a run that waited its turn is held to the per-page limits as they are now: the page may have reached them meanwhile
      if (entry.queuedAt !== undefined) {
        const hits = this.pageHits(rule, path);
        if (hits.wrote.length >= PAGE_MAX_RUNS) return this.record({ rule, path, trig, status: 'skipped', detail: `not run: this rule has acted on this page ${PAGE_MAX_RUNS} times in 10 minutes (it may be undoing its own work)` });
        if (hits.failed.length >= PAGE_MAX_FAILURES) return this.record({ rule, path, trig, status: 'skipped', detail: `not run: this rule has failed on this page ${PAGE_MAX_FAILURES} times in 10 minutes` });
      }
      const res = await this.runOne(rule, path, trig, { depth, check: true });
      this.countRun(rule, path, res);
      this.mark(key, rule.runs === 'once');
      this.record({ rule, path, trig, ...res });
    } catch (e) {
      this.countRun(rule, path, { status: 'failed', steps: [] });
      this.mark(key, rule.runs === 'once');
      this.record({ rule, path, trig, status: 'failed', detail: e.message });
    } finally {
      this.running.delete(key);
    }
  }

  mark(key, shared = false) {
    this.state.fired[key] = this.now().getTime();
    this.dirty = true;
    if (shared) this.ledgerDirty = true;
  }

  /** Look again that the reason to act still holds, then run the actions. Returns { status, detail, steps }. */
  async runOne(rule, path, trig, { depth = 0, check = false, dry = false, ask = null } = {}) {
    let info = null;
    if (path !== null && trig.kind !== 'deleted') {
      info = await this.host.pageInfo(path);
      if (!info) return { status: 'skipped', detail: 'the page is gone' };
    }
    if (check) {
      if (trig.kind === 'change') {
        const cur = textOf(this.attrCI(info, trig.prop));
        if (trig.new !== null && !has(cur, trig.new)) return { status: 'skipped', detail: `${trig.prop} is no longer "${trig.new}"` };
      } else if (trig.kind === 'match') {
        if (!(await this.query(rule, rule.where)).paths.includes(path)) return { status: 'skipped', detail: 'the page no longer matches' };
      } else if (trig.kind === 'at') {
        const cur = this.attrCI(info, trig.prop)?.[0]?.text;
        if (cur !== trig.value) return { status: 'skipped', detail: `${trig.prop} changed` };
      }
      if (rule.where && trig.kind !== 'match' && path !== null && trig.kind !== 'deleted') {
        if (!(await this.query(rule, rule.where)).paths.includes(path)) return { status: 'skipped', detail: 'the page does not match "where"' };
      }
    }
    if (path !== null && info) {
      const gone = await this.buriedReason(info);
      if (gone) return { status: 'skipped', detail: gone };
      if (rule.require && (await this.query(rule, rule.require, path)).paths.length === 0) return { status: 'skipped', detail: 'does not meet "require"' };
      if (rule.unless && (await this.query(rule, rule.unless, path)).paths.length > 0) return { status: 'skipped', detail: 'meets "unless"' };
    }
    const vars = this.varsFor(rule, info, path, trig);
    if (ask) vars.ask = ask; // a button that asked questions first
    if (rule.guard !== null && !truthy(evaluate(rule.guard, vars))) return { status: 'skipped', detail: 'the "if" condition is not met' };
    vars.let = {};
    for (const [k, v] of Object.entries(rule.let ?? {})) vars.let[k.toLowerCase()] = render(v, vars); // in order: a later one may use an earlier one
    const page = { path: path ?? '', attrs: vars.this };
    const ctx = { api: this.apiFor(rule, page, trig, vars, { depth, dry }), page, vars, rule, dry, results: [], stopped: false };
    const steps = await runActions(rule.actions, ctx);
    const failed = steps.find((s) => s.status === 'failed');
    const done = steps.filter((s) => s.status === 'done').length;
    const status = dry ? 'dry' : failed ? 'failed' : done === 0 ? 'skipped' : 'done';
    return { status, detail: failed ? failed.detail : steps.map((s) => `${s.action}: ${s.detail || s.status}`).join('; '), steps: [...steps, ...ctx.results.filter((r) => !steps.includes(r))], dry };
  }

  /** The door actions use. It notes which pages a rule writes, so the changes it causes are not mistaken for a person's. */
  apiFor(rule, page, trig, vars, { depth, dry }) {
    const h = this.host;
    // the person started this run themselves (a button they clicked, a plugin they chose from a menu): a question may be
    // asked now. Anything else runs in the background, where a question would come out of nowhere.
    const interactive = trig.kind === 'button' || trig.kind === 'plugin';
    const touch = (p) => {
      if (p) this.ownWrites.set(p, { depth: depth + 1, until: this.now().getTime() + 30_000 });
      this.dirty = true;
    };
    const wrote = (p) => this.noteWrite(p, depth + 1);
    // no rule writes to a page that was deleted on purpose (tombstones): that write is what would bring it back everywhere
    const guard = async (p) => {
      if (!this.settings.tombstones || !p) return;
      const why = await this.buriedReason(await h.pageInfo(p));
      if (why) throw new Error(why);
    };
    const api = {
      root: h.root,
      search: async (q, thisPath) => (await h.search(thisPath ? substituteThis(q, thisPath) : q, thisPath)).paths,
      resolvePage: (ref, from) => h.resolvePage(ref, from),
      readText: (p) => h.readText(p),
      templateText: (name, from, title) => (h.templateText ? h.templateText(name, from, title) : null),
      async writeText(p, text, base) {
        if (dry) return { ok: true };
        await guard(p);
        touch(p);
        const r = await h.writeText(p, text, base);
        if (r?.ok) await wrote(p);
        return r;
      },
      async setProperties(p, changes) {
        if (dry) return { changed: true };
        await guard(p);
        touch(p);
        const r = await h.setProperties(p, changes);
        if (r?.changed) await wrote(p);
        return r;
      },
      async createPage(spec) {
        if (dry) return { path: spec.path ? `${spec.path}.md` : `${spec.parent ? `${spec.parent.replace(/\.md$/, '')}/` : ''}${spec.name}.md`, created: true };
        const r = await h.createPage(spec);
        touch(r.path);
        if (r.created) await wrote(r.path);
        return r;
      },
      async movePage(p, dest) {
        if (dry) return { moved: true, to: `${dest.replace(/\/+$/, '').replace(/\.md$/, '')}/${p.split('/').pop()}` };
        await guard(p);
        touch(p);
        const r = await h.movePage(p, dest);
        if (r.moved) {
          touch(r.to);
          await wrote(r.to);
        }
        return r;
      },
      async notify(n) {
        if (!dry) await h.notify(n);
      },
      /** Put a file of rules into the workspace, or take one away. The host asks the person first; without a host that does, nothing happens. */
      installAutomations: async (spec) => {
        if (dry) return { dry: true };
        if (!h.installAutomations) return { denied: true, reason: 'this app does not let a rule change automations' };
        return h.installAutomations({ ruleId: rule.id, owner: spec.owner || rule.id, file: spec.file, content: spec.content, remove: spec.remove, page: page.path, source: rule.source, interactive });
      },
      /** Run a rule's JavaScript. A host that has its own door (the app asks the person first) supplies `js`; without one it runs in the sandbox directly. */
      js: async (spec) => {
        if (dry) return { dry: true };
        if (h.js) return h.js({ ruleId: rule.id, code: spec.code, input: spec.input, timeoutMs: spec.timeoutMs, page: page.path, source: rule.source, canonical: rule.canonical, interactive });
        return runSandbox(spec.code, spec.input, { timeoutMs: spec.timeoutMs });
      },
      shell: async (spec) => {
        if (dry) return { code: 0, dry: true };
        const info = vars.this;
        const env = {
          CAVE_RULE: rule.id,
          CAVE_TRIGGER: trig.kind,
          CAVE_WORKSPACE: h.root,
          CAVE_PAGE: page.path,
          CAVE_TITLE: stringify(info.title),
          CAVE_FILE_PATH: page.path ? h.absolutePath(page.path) : '',
          CAVE_FOLDER: page.path ? h.absolutePath(info.folder || '') : '',
          CAVE_NOW: stringify(vars.now),
          CAVE_TODAY: stringify(vars.today),
        };
        for (const [k, v] of Object.entries(info)) {
          if (['title', 'path', 'name', 'folder', 'parent', 'modified'].includes(k)) continue;
          if (/^[a-z_][a-z0-9_]*$/i.test(k) && !Array.isArray(v)) env[`CAVE_ATTR_${k.toUpperCase()}`] = stringify(v);
        }
        for (const [k, v] of Object.entries(vars.settings ?? {})) env[`CAVE_SETTING_${k.toUpperCase()}`] = stringify(v);
        for (const [k, v] of Object.entries(spec.env ?? {})) if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) env[k] = stringify(v);
        return h.shell({ ruleId: rule.id, command: spec.command, argv: spec.argv, cwd: spec.cwd, timeoutMs: spec.timeoutMs, env, page: page.path, template: spec.template, access: spec.access ?? 'contained', source: rule.source, canonical: rule.canonical, interactive });
      },
    };
    return api;
  }

  // ---------------------------------------------------------------- manual runs

  /**
   * Run a rule now, whatever its trigger says. `dry: true` changes nothing and reports what would happen.
   * Without `path` it takes the pages the rule's `where` picks (the first `limit`).
   */
  async runNow(ruleId, { dry = true, path = null, limit = 20 } = {}) {
    const rule = this.rules.find((r) => r.id === ruleId);
    if (!rule) throw new Error(`There is no rule "${ruleId}".`);
    const paths = path !== null ? [path] : rule.where ? (await this.query(rule, rule.where)).paths.slice(0, limit) : [null];
    const out = [];
    const watched = rule.triggers.find((t) => t.kind === 'change');
    for (const p of paths) {
      const trig = { kind: 'manual' };
      if (watched && p !== null) {
        // a rule that reacts to a property gets its current value as "new", so a test run behaves like the real thing
        trig.prop = watched.prop;
        trig.new = textOf(this.attrCI(await this.host.pageInfo(p) ?? { attrs: {} }, watched.prop));
        trig.old = null;
      }
      const res = await this.runOne(rule, p, trig, { dry });
      this.record({ rule, path: p, trig, ...res, dry });
      out.push({ path: p, ...res });
    }
    if (!dry) await this.flush();
    return out;
  }

  // ---------------------------------------------------------------- buttons

  /**
   * A button in a page was clicked: `[=Label](automation:rule-id)`. Only a rule that lists `on: button` can be started
   * this way, so a note (which anyone may write) can never start a rule whose author did not mean it to be a button.
   * The rule runs for the page holding the button, here and now: the person who clicked is the one who made the change,
   * so it does not wait for its turn among several computers. The page must still meet `where`, `require`, `unless` and `if`.
   * Returns { status: 'done' | 'failed' | 'skipped' | 'refused', detail, steps }. `refused` means the rule was not started at all.
   */
  async runButton(ruleId, path, answers = {}) {
    const rule = this.rules.find((r) => r.id === ruleId);
    const refuse = (detail) => ({ status: 'refused', detail, steps: [] });
    if (!rule) return refuse(`There is no rule “${ruleId}” in this workspace's automations.`);
    if (!rule.enabled || rule.disabledByUser) return refuse(`The rule “${ruleId}” is switched off (enabled: false).`);
    if (!rule.triggers.some((t) => t.kind === 'button')) return refuse(`The rule “${ruleId}” cannot be started by a button. Add “button” to its “on:”, for example “on: button”.`);
    if (!this.deviceAllowed(rule)) return refuse(`The rule “${ruleId}” is set to run only on the computer named “${rule.device}”, and this one is “${this.deviceName}”.`);
    if (!path) return refuse('A button runs a rule for the page it is in, and this one is not in a page.');
    const trig = { kind: 'button' };
    let res;
    try {
      res = await this.runOne(rule, path, trig, { check: true, ask: rule.ask.length > 0 ? coerceAnswers(rule.ask, answers) : null });
    } catch (e) {
      res = { status: 'failed', detail: e.message, steps: [] };
    }
    this.record({ rule, path, trig, ...res });
    await this.flush();
    return { status: res.status, detail: res.detail, steps: res.steps ?? [] };
  }

  // ---------------------------------------------------------------- plugins

  /** The rules that show in the Plugins menu: [{ id, label, ask, icon?, description? }]. */
  plugins() {
    const out = [];
    for (const r of this.rules) {
      if (!r.enabled || r.disabledByUser || !this.deviceAllowed(r)) continue;
      const t = r.triggers.find((x) => x.kind === 'plugin');
      if (t) out.push({ id: r.id, label: t.label ?? r.name, ask: r.ask, ...(r.icon ? { icon: r.icon } : {}), ...(r.description ? { description: r.description } : {}) });
    }
    return out;
  }

  /** The questions a button's rule puts to the person before it runs: the `ask:` of the rule, with labels worked out for the page. */
  async buttonQuestions(ruleId, { path = null, answers = null } = {}) {
    const rule = this.rules.find((r) => r.id === ruleId);
    if (!rule) return { title: ruleId, ask: [] };
    return { title: rule.name || rule.id, ask: await this.pluginQuestions(ruleId, { path, kind: 'button', answers }) };
  }

  /**
   * The questions of a plugin (or a button) as the window shows them. The `label` and `default` of each may use `${ }` with the
   * page, `let:` and the text the plugin is about to work on (`words`, `characters`, `selection`), which is how a rule shows a result
   * in a dialog (`type: info`). A label may also use `${ask.name}`: the answers as they stand. When the dialog opens they are the
   * defaults; while it is open the window sends what has been typed (`answers`) and shows the labels again, so a message can follow
   * the typing. Such a question is marked `live: true`. A `let:` value is worked out after the answers, so it can use them too.
   * A part of a label that cannot be worked out yet (a number field still empty) shows as “—”.
   */
  async pluginQuestions(ruleId, { path = null, text = '', selection = false, kind = 'plugin', answers = null } = {}) {
    const rule = this.rules.find((r) => r.id === ruleId);
    if (!rule) return [];
    let vars = null;
    try {
      const info = path ? await this.host.pageInfo(path) : null;
      vars = this.varsFor(rule, info, path, { kind });
      vars.selection = selection;
      Object.assign(vars, textStats(text));
    } catch {
      return rule.ask;
    }
    const lets = () => {
      vars.let = {};
      for (const [k, v] of Object.entries(rule.let ?? {})) {
        try {
          vars.let[k.toLowerCase()] = render(v, vars);
        } catch {
          vars.let[k.toLowerCase()] = null; // it may need an answer that is not there yet
        }
      }
    };
    const show = (s) => {
      if (typeof s !== 'string') return s;
      let parts;
      try {
        parts = splitTemplate(s);
      } catch {
        return s;
      }
      if (parts.length === 1 && 'expr' in parts[0]) {
        // a default that is one expression keeps its type (a number stays a number)
        try {
          const v = evaluate(parts[0].expr, vars);
          return v === null || v === undefined ? null : typeof v === 'number' || typeof v === 'boolean' ? v : stringify(v);
        } catch {
          return UNSHOWN;
        }
      }
      return parts
        .map((p) => {
          if ('lit' in p) return p.lit;
          try {
            return stringify(evaluate(p.expr, vars));
          } catch {
            return '—';
          }
        })
        .join('');
    };
    // the defaults first (they can use the page and let:), then the answers: the defaults, or what has been typed so far
    vars.ask = {};
    lets();
    const defaults = rule.ask.map((q) => {
      const d = show(q.default);
      return d === UNSHOWN ? null : d;
    });
    const given = answers ?? Object.fromEntries(rule.ask.map((q, i) => [q.name, defaults[i]]));
    vars.ask = previewAnswers(rule.ask, given);
    lets();
    const live = (q) => typeof q.label === 'string' && /\$\{[^}]*\b(?:ask|let)\b/i.test(q.label);
    return rule.ask.map((q, i) => {
      const label = show(q.label);
      return { ...q, label: label === UNSHOWN ? '—' : label === null ? '' : String(label), default: defaults[i], ...(live(q) ? { live: true } : {}) };
    });
  }

  /**
   * Run a plugin: a rule with `on: { plugin }`. It gets the text to work on (the selection, or the whole page when nothing is
   * selected; the window decides which and says so with `selection`) and the answers to its `ask:` questions as `${ask.name}`.
   * Nothing is written to the page here: the changed text goes back to the window, which puts it into the editor (one undo step).
   * Returns { status, detail, steps, text, changed }.
   */
  async runPlugin(ruleId, { path = null, text, selection = false, answers = {}, cursor = null }) {
    const rule = this.rules.find((r) => r.id === ruleId);
    const refuse = (detail) => ({ status: 'refused', detail, steps: [], text, changed: false });
    if (!rule) return refuse(`There is no rule “${ruleId}” in this workspace's automations.`);
    if (!rule.enabled || rule.disabledByUser) return refuse(`The rule “${ruleId}” is switched off (enabled: false).`);
    if (!rule.triggers.some((t) => t.kind === 'plugin')) return refuse(`The rule “${ruleId}” is not a plugin. Add “plugin: Name” to its “on:”.`);
    if (!this.deviceAllowed(rule)) return refuse(`The rule “${ruleId}” is set to run only on the computer named “${rule.device}”.`);
    const trig = { kind: 'plugin' };
    let res;
    let out = text;
    let selectionOut = null;
    let failedOut = false;
    try {
      const info = path ? await this.host.pageInfo(path) : null;
      const vars = this.varsFor(rule, info, path, trig);
      vars.ask = coerceAnswers(rule.ask, answers);
      vars.selection = selection;
      Object.assign(vars, textStats(text));
      vars.let = {};
      for (const [k, v] of Object.entries(rule.let ?? {})) vars.let[k.toLowerCase()] = render(v, vars);
      const page = { path: path ?? '', attrs: vars.this };
      const at = typeof cursor === 'number' && cursor >= 0 ? Math.min(cursor, text.length) : null;
      let cur = null;
      if (at !== null) {
        const start = text.lastIndexOf('\n', at - 1) + 1;
        cur = { offset: at, line: text.slice(0, start).split('\n').length, column: at - start + 1 };
      }
      const ctx = { api: this.apiFor(rule, page, trig, vars, { depth: 0, dry: false }), page, vars, rule, dry: false, results: [], stopped: false, text, selection, cursor: cur, selectionOut: null };
      const steps = await runActions(rule.actions, ctx);
      const failed = steps.find((s) => s.status === 'failed');
      out = failed ? text : ctx.text;
      failedOut = Boolean(failed);
      selectionOut = ctx.selectionOut ?? null;
      const done = steps.filter((s) => s.status === 'done').length;
      res = { status: failed ? 'failed' : done === 0 ? 'skipped' : 'done', detail: failed ? failed.detail : steps.map((s) => `${s.action}: ${s.detail || s.status}`).join('; '), steps };
    } catch (e) {
      res = { status: 'failed', detail: e.message, steps: [] };
    }
    this.record({ rule, path, trig, ...res });
    await this.flush();
    return { ...res, text: out, changed: out !== text, selection: failedOut ? null : selectionOut };
  }

  // ---------------------------------------------------------------- bookkeeping

  record({ rule, path, trig, status, detail, steps, dry }) {
    const entry = { t: this.now().getTime(), rule: rule.id, path: path ?? null, trigger: trig.kind, status, detail: detail ?? '', steps: steps ?? [], dry: dry === true };
    this.history.push(entry);
    if (this.history.length > 500) this.history.splice(0, this.history.length - 500);
    this.note(status === 'failed' ? 'warn' : 'info', `automation ${rule.id}${path ? ` on ${path}` : ''} (${trig.kind}): ${status}${detail ? ` - ${detail}` : ''}`);
    try {
      this.host.appendLog?.(entry);
    } catch {
      /* the log is a courtesy */
    }
    if (!entry.dry && (status === 'done' || status === 'failed')) {
      try {
        this.host.onRun?.(entry);
      } catch {
        /* telling the window is a courtesy too */
      }
    }
    return entry;
  }

  log(limit = 100) {
    return this.history.slice(-limit).reverse();
  }

  async flush() {
    if (!this.dirty) return;
    this.dirty = false;
    try {
      const t = this.now().getTime();
      const own = Object.fromEntries([...this.ownWrites].filter(([, o]) => o.until >= t));
      const wrote = Object.fromEntries([...this.wrote].filter(([, w]) => t - w.at <= WROTE_KEEP));
      await this.host.saveState?.({ ...this.state, chain: { own, wrote } });
    } catch (e) {
      this.note('warn', `automations: could not save state: ${e.message}`);
    }
    if (this.ledgerDirty && this.host.writeDevice && this.activeRules().some((r) => r.runs === 'once')) {
      this.ledgerDirty = false;
      await this.heartbeat(true); // tell the other computers at once what has been done
    }
  }

  /**
   * The rules that are about this page right now: those with a `where`, `require` or `unless` query that the page
   * satisfies (a rule with none of them is about every page, which is not worth pointing out). Triggers and the `if`
   * condition depend on what is happening, so they are not part of the question.
   */
  async rulesFor(path) {
    const out = [];
    if (!path) return out;
    for (const rule of this.activeRules()) {
      if (!rule.where && !rule.require && !rule.unless) continue;
      try {
        if (rule.where && !(await this.query(rule, rule.where)).paths.includes(path)) continue;
        if (rule.require && (await this.query(rule, rule.require, path)).paths.length === 0) continue;
        if (rule.unless && (await this.query(rule, rule.unless, path)).paths.length > 0) continue;
      } catch {
        continue;
      }
      out.push({ id: rule.id, name: rule.name, triggers: rule.triggers.map((t) => t.kind), definition: rule.definition ?? '' });
    }
    return out;
  }

  status() {
    return {
      rules: this.rules.map((r) => ({ id: r.id, name: r.name, enabled: r.enabled, off: !!r.disabledByUser, runs: r.runs, device: r.device, triggers: r.triggers.map((t) => t.kind), usesShell: r.usesShell })),
      problems: this.problems,
      pending: this.state.pending.length,
      device: { id: this.deviceId, name: this.deviceName },
    };
  }
}

