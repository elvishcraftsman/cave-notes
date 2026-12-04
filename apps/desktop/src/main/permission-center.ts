/**
 * Where the main process handles every "may this run?" of automations and script blocks (see permissions.ts for the levels
 * and the words). Everything it needs from outside is handed in, so that tests can play the app without Electron: run a
 * month of automations and count how many questions the person got.
 *
 *  - one question at a time, and the same request waiting twice is one request;
 *  - a question only in a window of the workspace, after something the person did; in the background a red message and a
 *    place in the waiting list instead, from which Review asks the question;
 *  - after an OK, the rule that was waiting runs again (the person need not make it happen again).
 */
import path from 'node:path';
import type { Approvals, ShellOutcome, ShellRequest } from './automation-shell';
import {
  blockPrompt,
  commandKey,
  commandPrompt,
  decideBlock,
  decideCommand,
  decideJs,
  decideRules,
  jsPrompt,
  notices,
  rulesPrompt,
  scriptKey,
  shellSwitchPrompt,
  whoLower,
  type Decision,
  type Mode,
  type Prompt,
} from './permissions';
import type { Policy } from './policy';

export type Answer = 'safe' | 'risky' | 'nowindow';

export interface CenterDeps {
  approvals: Approvals;
  /** the root-owned policy (null: there, but not to be trusted); ignored without a password gate */
  policy(): Policy | null;
  /** the system password guards the switch and full access (pkexec is there) */
  passwordGate(): boolean;
  /** write the policy with the password; resolves ok:false when the person did not give it */
  writePolicy(p: Policy): Promise<{ ok: boolean; reason?: string }>;
  /** the app's own switches (with a password gate, the program switch is a second, local "off") */
  settings(): { automationShell: boolean; automationJs: boolean; automationJsAsk: boolean };
  setSettings(patch: Partial<{ automationShell: boolean }>): void;
  sandbox(): boolean;
  /** what a plugin's automations are now (null when the source is not an installed plugin) */
  pluginState(root: string, source: string): { plugin: string; hash: string } | null;
  /** ask in a window of the workspace (the focused one); 'nowindow' when there is none to ask in */
  ask(root: string | null, prompt: Prompt): Promise<Answer>;
  /** a red message in the windows of the workspace; `review` names the waiting request its Review button opens */
  notice(root: string, text: string, review?: string): void;
  /** run the rule again for its page, after the person allowed what it was waiting for */
  retry(root: string, ruleId: string, page: string): Promise<void>;
  /** run a command (in the sandbox when `mode` is contained) */
  run(root: string, req: ShellRequest, mode: Mode): Promise<ShellOutcome>;
  log(msg: string): void;
}

interface Waiting {
  id: string;
  root: string;
  key: string;
  prompt: Prompt;
  ruleId: string;
  page: string;
  /** what an OK does before the rule runs again */
  allow(): Promise<boolean>;
  deny(): void;
}

export class PermissionCenter {
  private asking: Promise<unknown> = Promise.resolve();
  private waiting = new Map<string, Waiting>();
  private nextId = 1;
  private warnedUntrusted = false;

  constructor(private readonly d: CenterDeps) {}

  // ---------------------------------------------------------------- the switches

  /** Automations may run programs: with a password gate, the root-owned policy says so (and the app's switch is not off). */
  shellOn(): boolean {
    const s = this.d.settings();
    if (!this.d.passwordGate()) return s.automationShell;
    const p = this.d.policy();
    if (p === null) {
      if (!this.warnedUntrusted) {
        this.warnedUntrusted = true;
        this.d.log('the permissions file is there but cannot be trusted (it is not the administrator’s alone): programs are off');
      }
      return false;
    }
    return p.shell && s.automationShell;
  }

  private fullApproved(key: string): boolean {
    if (this.d.approvals.isRevoked(key)) return false;
    if (!this.d.passwordGate()) return this.d.approvals.isAllowed(`full:${key}`);
    return this.d.policy()?.full.includes(key) ?? false;
  }

  /** Preferences: the person turns programs on or off. On takes the password where there is a gate; off never does. */
  async setShell(on: boolean, root: string | null): Promise<{ ok: boolean; reason?: string }> {
    if (!on) {
      this.d.setSettings({ automationShell: false });
      return { ok: true };
    }
    const gate = this.d.passwordGate();
    const a = await this.ask(root, shellSwitchPrompt(gate));
    if (a !== 'risky') return { ok: false, reason: 'not turned on' };
    if (gate) {
      const p = this.d.policy() ?? { version: 1 as const, shell: false, full: [] };
      if (!p.shell) {
        const w = await this.d.writePolicy({ ...p, shell: true });
        if (!w.ok) return { ok: false, reason: w.reason ?? 'the password was not given' };
      }
    }
    this.d.setSettings({ automationShell: true });
    return { ok: true };
  }

  /** Preferences: forget every approval (full-access ones are taken back too, without the password). */
  forgetApprovals(): void {
    this.d.approvals.clear(this.d.policy()?.full ?? []);
  }

  // ---------------------------------------------------------------- automations

  async command(root: string, req: ShellRequest & { cwd: string | null }, cwdShown: string): Promise<ShellOutcome> {
    const r = { ruleId: req.ruleId, command: req.command, argv: req.argv, template: req.template, access: req.access ?? 'contained', source: req.source ?? 'unknown', canonical: req.canonical ?? '', interactive: req.interactive === true };
    const decision = decideCommand(root, r, {
      shellOn: this.shellOn(),
      passwordGate: this.d.passwordGate(),
      sandbox: this.d.sandbox(),
      approved: (k) => this.d.approvals.isAllowed(k),
      denied: (k) => this.d.approvals.isDenied(k),
      fullApproved: (k) => this.fullApproved(k),
      pluginApproved: (source) => this.pluginApproved(root, source),
    });
    const prompt = (mode: Mode, password: boolean): Prompt => commandPrompt(r, mode, { password, cwd: cwdShown, sandbox: this.d.sandbox() });
    const allow = async (mode: Mode, key: string): Promise<boolean> => {
      if (mode === 'contained') {
        this.d.approvals.allow(key);
        return true;
      }
      if (!this.d.passwordGate()) {
        this.d.approvals.allow(`full:${key}`);
        return true;
      }
      const p = this.d.policy();
      if (p === null) return false;
      const w = await this.d.writePolicy({ ...p, full: [...p.full, key] });
      if (w.ok) this.d.approvals.allow(key); // and no longer taken back
      return w.ok;
    };
    const outcome = await this.settle(root, decision, {
      prompt,
      allow,
      deny: (key) => this.d.approvals.deny(key),
      ruleId: r.ruleId,
      page: req.page,
      noticeText: (mode) => notices.waiting(capital(whoLower(r.source, r.ruleId)), mode === 'full' ? 'full' : 'program'),
    });
    if (outcome.run) {
      this.d.log(`automation program (rule ${r.ruleId}, ${outcome.run}): ${r.template.argv ? r.template.argv.join(' ') : r.template.command}`);
      return this.d.run(root, req, outcome.run);
    }
    return { code: -1, denied: true, reason: outcome.reason };
  }

  async js(root: string, ev: { ruleId: string; code: string; page: string; source: string; canonical: string; interactive: boolean }): Promise<{ allowed: boolean; reason?: string }> {
    const s = this.d.settings();
    const decision = decideJs(root, ev, { jsOn: s.automationJs, askEach: s.automationJsAsk, approved: (k) => this.d.approvals.isAllowed(k), denied: (k) => this.d.approvals.isDenied(k) });
    const outcome = await this.settle(root, decision, {
      prompt: () => jsPrompt(ev),
      allow: async (_m, key) => {
        this.d.approvals.allow(key);
        return true;
      },
      deny: (key) => this.d.approvals.deny(key),
      ruleId: ev.ruleId,
      page: ev.page,
      noticeText: () => notices.waiting(capital(whoLower(ev.source, ev.ruleId)), 'script'),
    });
    return outcome.run ? { allowed: true } : { allowed: false, reason: outcome.reason };
  }

  /** A rule putting rules into the workspace (or taking its own away): asked each time, never remembered. */
  async rules(root: string, ev: { ruleId: string; source: string; file: string; remove: boolean; content: string; interactive: boolean; page: string; summary: { shell: boolean; installs: boolean } }): Promise<{ allowed: boolean; reason?: string }> {
    const d0 = decideRules(ev);
    // an OK given on Review stands for the next run of exactly this, once
    const decision: Decision = d0.kind !== 'refuse' && d0.kind !== 'run' && this.d.approvals.takeOnce(d0.key) ? { kind: 'run', mode: 'contained' } : d0;
    const outcome = await this.settle(root, decision, {
      prompt: () => rulesPrompt({ ...ev, shell: ev.summary.shell, installs: ev.summary.installs }),
      allow: async (_m, key) => {
        this.d.approvals.allowOnce(key);
        return true;
      },
      deny: () => undefined,
      ruleId: ev.ruleId,
      page: ev.page,
      noticeText: () => notices.waiting(capital(whoLower(ev.source, ev.ruleId)), 'rules'),
      // asked now and allowed: it goes ahead now (nothing to remember)
      askedAllows: true,
    });
    return outcome.run ? { allowed: true } : { allowed: false, reason: outcome.reason };
  }

  /** Rules that can run programs or add automations came in (not the person installing a plugin just now): a red message. */
  powerful(root: string, rules: Array<{ id: string; source: string; shell: boolean; installs: boolean }>): void {
    const bySource = new Map<string, { id: string; shell: boolean }>();
    for (const r of rules) {
      const plugin = this.d.pluginState(root, r.source);
      if (plugin && this.d.approvals.grantOf(plugin.plugin) === plugin.hash) continue; // the person approved this very plugin
      const k = whoLower(r.source, r.id);
      const was = bySource.get(k);
      bySource.set(k, { id: r.id, shell: (was?.shell ?? false) || r.shell });
    }
    for (const [whoText, r] of bySource) this.d.notice(root, notices.powerful(whoText, r.shell));
  }

  // ---------------------------------------------------------------- plugins

  /** The person installed or updated a plugin (and saw what it can do): its commands are approved as it is now. */
  approvePlugin(root: string, source: string): void {
    const st = this.d.pluginState(root, source);
    if (st) this.d.approvals.grant(st.plugin, st.hash);
  }

  private pluginApproved(root: string, source: string): boolean {
    const st = this.d.pluginState(root, source);
    return !!st && this.d.approvals.grantOf(st.plugin) === st.hash;
  }

  // ---------------------------------------------------------------- script blocks

  /**
   * The Run button of a script block. Resolves with how it may run, or null when the person said no. `trusted`: the person
   * already agreed to run scripts from this workspace (the caller remembers that when this resolves non-null).
   */
  async block(root: string, o: { code: string; full: boolean; selfAuth?: boolean; workspace: string; trusted: boolean }): Promise<Mode | null> {
    const key = scriptKey(root, o.code);
    const d = decideBlock({ trusted: o.trusted, known: this.d.approvals.isKnown(key), full: o.full, selfAuth: o.selfAuth === true, fullApproved: this.fullApproved(key), sandbox: this.d.sandbox(), passwordGate: this.d.passwordGate() });
    if (d.kind === 'run') return d.mode;
    const a = await this.ask(root, blockPrompt(d.why, { workspace: o.workspace, code: o.code, mode: d.mode, password: d.password }));
    if (a !== 'risky') return null;
    if (d.mode === 'full' && !o.selfAuth && !this.fullApproved(key)) {
      if (this.d.passwordGate()) {
        const p = this.d.policy();
        if (p === null) return null;
        const w = await this.d.writePolicy({ ...p, full: [...p.full, key] });
        if (!w.ok) return null;
      } else this.d.approvals.allow(`full:${key}`);
    }
    this.d.approvals.remember(key);
    return d.mode;
  }

  /** The person wrote (saved) these script blocks: running them asks nothing. */
  noteScripts(root: string, codes: string[]): void {
    for (const c of codes) this.d.approvals.remember(scriptKey(root, c));
  }

  // ---------------------------------------------------------------- waiting for an OK

  /** Review on a red message: ask now; an OK lets the rule run again at once. */
  async review(id: string): Promise<void> {
    const w = this.waiting.get(id);
    if (!w) return;
    const a = await this.ask(w.root, w.prompt);
    if (a === 'nowindow') return;
    this.waiting.delete(id);
    if (a !== 'risky') {
      w.deny();
      return;
    }
    if (!(await w.allow())) return;
    await this.d.retry(w.root, w.ruleId, w.page).catch((e) => this.d.log(`could not run the rule again: ${(e as Error).message}`));
  }

  /** How many requests wait for an OK. */
  pendingCount(root?: string): number {
    return [...this.waiting.values()].filter((w) => !root || w.root === root).length;
  }

  private async settle(
    root: string,
    decision: Decision,
    o: {
      prompt(mode: Mode, password: boolean): Prompt;
      allow(mode: Mode, key: string): Promise<boolean>;
      deny(key: string): void;
      ruleId: string;
      page: string;
      noticeText(mode: Mode): string;
      askedAllows?: boolean;
    },
  ): Promise<{ run: Mode | null; reason: string }> {
    if (decision.kind === 'run') return { run: decision.mode, reason: '' };
    if (decision.kind === 'refuse') return { run: null, reason: decision.reason };
    const prompt = o.prompt(decision.mode, decision.password);
    if (decision.kind === 'ask') {
      const a = await this.ask(root, prompt);
      if (a === 'risky') {
        if (o.askedAllows) return { run: decision.mode, reason: '' };
        return (await o.allow(decision.mode, decision.key)) ? { run: decision.mode, reason: '' } : { run: null, reason: 'not allowed (the password was not given)' };
      }
      if (a === 'safe') {
        o.deny(decision.key);
        return { run: null, reason: 'you did not allow it' };
      }
      // no window to ask in after all: it waits, like a request from the background
    }
    const same = [...this.waiting.values()].find((w) => w.key === decision.key && w.root === root);
    if (!same) {
      const id = `p${this.nextId++}`;
      this.waiting.set(id, { id, root, key: decision.key, prompt, ruleId: o.ruleId, page: o.page, allow: () => o.allow(decision.mode, decision.key), deny: () => o.deny(decision.key) });
      this.d.notice(root, o.noticeText(decision.mode), id);
    }
    return { run: null, reason: 'waiting for your OK (see the red message)' };
  }

  /** Ask one question at a time. */
  private ask(root: string | null, prompt: Prompt): Promise<Answer> {
    const next = this.asking.then(() => this.d.ask(root, prompt));
    this.asking = next.catch(() => undefined);
    return next.catch(() => 'safe' as const);
  }
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The plugin a rule belongs to and where its automations are on disk, from the rule's source (an installed plugin's folder only). */
export function pluginFolderOf(source: string, o: { root: string; appConfigDir: string }): { plugin: string; dir: string } | null {
  const m = /^(workspace|app):plugins\/([^/]+)\/automations\//.exec(source);
  if (!m) return null;
  const base = m[1] === 'app' ? o.appConfigDir : path.join(o.root, '.cave-notes');
  return { plugin: `${m[1] === 'app' ? 'app' : path.resolve(o.root)}|${m[2]}`, dir: path.join(base, 'plugins', m[2]!, 'automations') };
}
