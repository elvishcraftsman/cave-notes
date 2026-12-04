/**
 * What the app does when an automation, a plugin or a script block wants something that could do harm: the decision and
 * the words. Plain logic (no Electron), so that it can be tested, and so that the number of questions can be counted.
 *
 * Three levels:
 *  1. quiet: safe or undoable things (rules changing pages, scripts in the JavaScript sandbox, approved commands in the
 *     sandbox). They happen; the log says so.
 *  2. notice: something worth knowing that the person did not just do (a rule in the background wants a program it has
 *     not been allowed; rules that can run programs arrived by sync). A red message, kept in the history, with a Review
 *     button. Nothing pops up and nothing waits on an answer: the rule is told "waiting for your OK" and runs again once
 *     the person allows it.
 *  3. ask: a question, only right after something the person did themselves (a button, a plugin from the menu, Run on a
 *     script, Review on a red message). Short, the safe answer first, and the risky one says what it does. Full access and
 *     turning programs on take the system password on top.
 */
import crypto from 'node:crypto';
import path from 'node:path';

export type Mode = 'contained' | 'full';

export interface CommandRequest {
  ruleId: string;
  command: string | null;
  argv: string[] | null;
  template: { command: string | null; argv: string[] | null; cwd: string | null; env: Record<string, unknown> };
  access: Mode;
  source: string;
  canonical: string;
  interactive: boolean;
}

const sha256 = (v: unknown): string => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');

/**
 * What a command is approved as: the workspace, the file the rule is written in (its plugin), the whole rule as written
 * (trigger, `where`, every action), the command and how much access it asks for. Another rule, a rule with the same id in
 * another file, or the same rule changed in any way, is asked about again.
 */
export function commandKey(root: string, r: Pick<CommandRequest, 'source' | 'canonical' | 'template' | 'access'>): string {
  return sha256(['command', path.resolve(root), r.source, r.canonical, r.template, r.access]);
}

/** A script block, by its text: Run asks again only when a block is not one the person has written or run here. */
export function scriptKey(root: string, code: string): string {
  return sha256(['script', path.resolve(root), code.replace(/\r\n/g, '\n').trimEnd()]);
}

/** The key of the scripts of an ```html block: once known, the block's scripts run in its frame without asking. */
export function htmlScriptKey(root: string, code: string): string {
  return sha256(['html', path.resolve(root), code.replace(/\r\n/g, '\n').trimEnd()]);
}

/**
 * A value from a page must not change what a command does beyond filling in its place: it cannot choose the program, and
 * it cannot become an option (a page called `--upload-pack=…` would otherwise be handed to git as one).
 */
export function argvProblem(r: Pick<CommandRequest, 'argv' | 'template'>): string | null {
  const t = r.template.argv;
  const v = r.argv;
  if (!t || !v) return null;
  if (t.length !== v.length) return 'the command changed shape while its values were filled in';
  if (/\$\{/.test(String(t[0])) || v[0] !== t[0]) return 'the program to run must be written in the rule, not taken from a page';
  for (let i = 1; i < t.length; i++) {
    const tmpl = String(t[i]);
    if (!tmpl.startsWith('-') && String(v[i]).startsWith('-')) return `argument ${i} comes from a page and starts with “-”, so the program would read it as an option`;
  }
  return null;
}

// ---------------------------------------------------------------- decisions

export type Decision =
  | { kind: 'run'; mode: Mode }
  | { kind: 'refuse'; reason: string }
  /** the person started this: ask now (with the password when `password`) */
  | { kind: 'ask'; mode: Mode; key: string; password: boolean }
  /** in the background: a red message, and it waits for the person's OK */
  | { kind: 'queue'; mode: Mode; key: string; password: boolean };

export interface CommandContext {
  /** automations may run programs at all (the password-gated switch, or the app's own where there is no gate) */
  shellOn: boolean;
  /** the system password guards full access and the switch (pkexec), rather than the app's own questions */
  passwordGate: boolean;
  /** a sandbox is there; without one every command needs full access */
  sandbox: boolean;
  approved(key: string): boolean;
  denied(key: string): boolean;
  fullApproved(key: string): boolean;
  /** the rule's plugin was approved when it was installed, and has not changed since */
  pluginApproved(source: string): boolean;
}

export function decideCommand(root: string, r: CommandRequest, c: CommandContext): Decision {
  if (!c.shellOn) return { kind: 'refuse', reason: 'running programs is switched off in Preferences' };
  const bad = argvProblem(r);
  if (bad) return { kind: 'refuse', reason: bad };
  const mode: Mode = r.access === 'full' || !c.sandbox ? 'full' : 'contained';
  const key = commandKey(root, { ...r, access: mode });
  if (c.denied(key)) return { kind: 'refuse', reason: 'you said no to this command (Preferences can forget that)' };
  if (mode === 'full') {
    if (c.fullApproved(key)) return { kind: 'run', mode };
    return { kind: r.interactive ? 'ask' : 'queue', mode, key, password: c.passwordGate };
  }
  if (c.approved(key) || c.pluginApproved(r.source)) return { kind: 'run', mode };
  return { kind: r.interactive ? 'ask' : 'queue', mode, key, password: false };
}

export interface ScriptContext {
  jsOn: boolean;
  /** the person wants each script shown first (off by default: scripts run in the JavaScript sandbox) */
  askEach: boolean;
  approved(key: string): boolean;
  denied(key: string): boolean;
}

export function jsKey(root: string, r: { source: string; canonical: string; code: string }): string {
  return sha256(['js', path.resolve(root), r.source, r.canonical, r.code]);
}

export function decideJs(root: string, r: { source: string; canonical: string; code: string; interactive: boolean }, c: ScriptContext): Decision {
  if (!c.jsOn) return { kind: 'refuse', reason: 'JavaScript in rules is switched off in Preferences' };
  if (!c.askEach) return { kind: 'run', mode: 'contained' };
  const key = jsKey(root, r);
  if (c.denied(key)) return { kind: 'refuse', reason: 'you said no to this script (Preferences can forget that)' };
  if (c.approved(key)) return { kind: 'run', mode: 'contained' };
  return { kind: r.interactive ? 'ask' : 'queue', mode: 'contained', key, password: false };
}

/** A rule putting rules into the workspace: always a question, never remembered (what the workspace does is the person's to decide). */
export function decideRules(r: { interactive: boolean; source: string; file: string; content: string }): Decision {
  const key = sha256(['rules', r.source, r.file, r.content]);
  return { kind: r.interactive ? 'ask' : 'queue', mode: 'contained', key, password: false };
}

/**
 * A script block's Run button. The click is the consent; it asks only about what the person may not know. `selfAuth`: the
 * script asks for the password itself (sudo, in a terminal), so the app does not ask for it a second time; it still says
 * plainly that the script can do anything, when the script is new to the person.
 */
export function decideBlock(o: { trusted: boolean; known: boolean; full: boolean; selfAuth?: boolean; fullApproved: boolean; sandbox: boolean; passwordGate: boolean }): { kind: 'run'; mode: Mode } | { kind: 'ask'; why: 'trust' | 'changed' | 'full'; mode: Mode; password: boolean } {
  const mode: Mode = o.full || !o.sandbox ? 'full' : 'contained';
  const needsApproval = mode === 'full' && !o.selfAuth && !o.fullApproved;
  if (!o.trusted) return { kind: 'ask', why: 'trust', mode, password: needsApproval && o.passwordGate };
  if (needsApproval) return { kind: 'ask', why: 'full', mode, password: o.passwordGate };
  if (!o.known) return { kind: 'ask', why: 'changed', mode, password: false };
  return { kind: 'run', mode };
}

// ---------------------------------------------------------------- words

/** A question, as the window shows it: one line saying who wants what, one line saying what that means, details folded away. */
export interface Prompt {
  title: string;
  line: string;
  /** shown under “Show details”, in a fixed-width font */
  details?: string;
  /** the safe answer: first, the default, and what Escape and Enter give */
  safe: string;
  /** the risky answer: says exactly what it does */
  risky: string;
  /** red: the dangerous kind (full access, turning programs on) */
  danger: boolean;
  /** a password follows the risky answer */
  password: boolean;
}

/** Who is asking, in a few words: a plugin by its name, else the rule. */
export function who(source: string, ruleId: string): string {
  const m = /^(?:workspace|app):plugins\/([^/]+)(?:\/|$)/.exec(source);
  return m ? `“${m[1]!.replace(/\.ya?ml$/i, '')}”` : `The rule “${ruleId}”`;
}

export function commandPrompt(r: Pick<CommandRequest, 'ruleId' | 'source' | 'template' | 'argv' | 'command'>, mode: Mode, o: { password: boolean; cwd: string; sandbox: boolean }): Prompt {
  const text = r.template.argv ? r.template.argv.join(' ') : (r.template.command ?? '');
  const details = `${text}\n\nFolder: ${o.cwd}`;
  if (mode === 'full') {
    return {
      title: `${who(r.source, r.ruleId)} wants full access to this computer.`,
      line: o.sandbox ? 'A program with full access can read, change or delete any of your files.' : 'There is no sandbox here, so the program can read, change or delete any of your files.',
      details,
      safe: 'Don’t allow',
      risky: o.password ? 'Allow with password' : 'Allow full access',
      danger: true,
      password: o.password,
    };
  }
  return {
    title: `${who(r.source, r.ruleId)} wants to run a program.`,
    line: 'It can change pages in this workspace, but nothing else on your computer.',
    details,
    safe: 'Don’t allow',
    risky: 'Allow',
    danger: false,
    password: false,
  };
}

export function rulesPrompt(r: { ruleId: string; source: string; remove: boolean; shell: boolean; installs: boolean; content: string; file: string }): Prompt {
  const name = who(r.source, r.ruleId);
  if (r.remove) return { title: `${name} wants to remove automations.`, line: 'Rules it added earlier would stop.', details: r.content, safe: 'Keep them', risky: 'Remove them', danger: false, password: false };
  return {
    title: `${name} wants to add automations.`,
    line: r.shell ? 'The new rules can run programs. Each program still asks first.' : r.installs ? 'The new rules can add more automations.' : 'The new rules can change pages in this workspace.',
    details: `.cave-notes/plugins/${r.file}\n\n${r.content}`,
    safe: 'Don’t add',
    risky: 'Add them',
    danger: r.shell || r.installs,
    password: false,
  };
}

export function jsPrompt(r: { ruleId: string; source: string; code: string }): Prompt {
  return { title: `${who(r.source, r.ruleId)} wants to run a script.`, line: 'Scripts can change the page they work on, and nothing else.', details: r.code, safe: 'Don’t allow', risky: 'Allow', danger: false, password: false };
}

export function blockPrompt(why: 'trust' | 'changed' | 'full', o: { workspace: string; code: string; mode: Mode; password: boolean }): Prompt {
  if (why === 'trust') {
    return o.mode === 'full'
      ? { title: `Run scripts from “${o.workspace}”?`, line: 'There is no sandbox here: scripts can read, change or delete any of your files.', details: o.code, safe: 'Cancel', risky: o.password ? 'Run with password' : 'Run scripts', danger: true, password: o.password }
      : { title: `Run scripts from “${o.workspace}”?`, line: 'Scripts run in a sandbox: they can change this workspace’s pages, and nothing else.', details: o.code, safe: 'Cancel', risky: 'Run scripts', danger: false, password: false };
  }
  if (why === 'full') return { title: 'This script asks for full access.', line: 'With full access it can read, change or delete any of your files.', details: o.code, safe: 'Cancel', risky: o.password ? 'Run with password' : 'Run with full access', danger: true, password: o.password };
  if (o.mode === 'full') return { title: 'This script changed since you last ran it.', line: 'The change did not come from you, and it runs with full access.', details: o.code, safe: 'Cancel', risky: 'Run it', danger: true, password: false };
  return { title: 'This script changed since you last ran it.', line: 'The change did not come from you on this computer.', details: o.code, safe: 'Cancel', risky: 'Run it', danger: false, password: false };
}

export function shellSwitchPrompt(password: boolean): Prompt {
  return {
    title: 'Let automations run programs?',
    line: password ? 'Each program still asks first, and runs in a sandbox. This takes your password.' : 'Each program still asks first. Programs can do what you can.',
    safe: 'Cancel',
    risky: password ? 'Continue with password' : 'Let them run programs',
    danger: true,
    password,
  };
}

/** The red messages (level 2). */
export const notices = {
  waiting: (whoText: string, what: 'program' | 'full' | 'script' | 'rules'): string =>
    `${whoText} wants ${what === 'program' ? 'to run a program' : what === 'full' ? 'full access to this computer' : what === 'script' ? 'to run a script' : 'to add automations'}. It is waiting for your OK.`,
  powerful: (whoText: string, shell: boolean): string => `New rules from ${whoText} can ${shell ? 'run programs' : 'add automations'}. They ask before they do.`,
  untrusted: (): string => 'The permissions file was changed outside Cave Notes, so programs are switched off.',
};

/** Who, for a red message: a plugin by name, else the rule. */
export function whoLower(source: string, ruleId: string): string {
  const w = who(source, ruleId);
  return w.startsWith('The rule') ? `the rule${w.slice('The rule'.length)}` : w;
}
