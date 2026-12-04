/**
 * Running the shell commands of automations. This is the only place that starts a program on behalf of a rule, and it
 * lives in the main process, away from the worker that evaluates rules:
 *
 *  - off unless the person switched shell commands on (Preferences); that is checked by the caller;
 *  - a command is approved once, by the person, in a dialog showing the command exactly as the rules file says it; the
 *    approval is tied to the workspace, the rule and the command's text, so changing the command asks again;
 *  - the working folder must lie inside the workspace (symbolic links are followed before checking);
 *  - the program gets a short list of ordinary environment variables plus CAVE_* values, never the app's own environment
 *    (no tokens, no Electron settings);
 *  - a time limit (default 30 s) after which the program is stopped, and a cap on how much output is kept.
 *
 * A rule's values never become part of the command line: a command written as text is run by `sh -c` with the values in
 * the environment (`"$CAVE_TITLE"`), and a command written as `argv` is run directly, without a shell at all.
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface ShellRequest {
  ruleId: string;
  command: string | null;
  argv: string[] | null;
  cwd: string | null;
  timeoutMs: number;
  env: Record<string, string>;
  page: string;
  template: { command: string | null; argv: string[] | null; cwd: string | null; env: Record<string, unknown> };
  /** Which shell runs a text command (default `sh`). Used by the Run button of a code block marked bash or zsh. */
  shell?: string;
  /** contained (in the sandbox) or full; where the rule is written; the rule as written; started by the person or not */
  access?: 'contained' | 'full';
  source?: string;
  canonical?: string;
  interactive?: boolean;
}

export interface ShellOutcome {
  code: number;
  stdout?: string;
  stderr?: string;
  timedOut?: boolean;
  stopped?: boolean;
  denied?: boolean;
  reason?: string;
}

/** What identifies a command for approval: where it runs, which rule, and the command as written. */
export function approvalKey(root: string, req: Pick<ShellRequest, 'ruleId' | 'template'>): string {
  return crypto.createHash('sha256').update(JSON.stringify([path.resolve(root), req.ruleId, req.template.command, req.template.argv, req.template.cwd, req.template.env])).digest('hex');
}

/** The command in words, for the approval question and the log. */
export function describeCommand(req: Pick<ShellRequest, 'template'>): string {
  const t = req.template;
  if (t.argv) return t.argv.map((a) => (/^[\w./:=@%+-]+$/.test(a) ? a : JSON.stringify(a))).join(' ');
  return t.command ?? '';
}

/** `cwd` (a path in the workspace, absolute or relative to its root) as an absolute path inside the workspace, or null. */
export function confineCwd(root: string, cwd: string | null): string | null {
  let realRoot: string;
  try {
    realRoot = fs.realpathSync(root);
  } catch {
    return null;
  }
  const want = cwd === null || cwd === '' ? realRoot : path.isAbsolute(cwd) ? cwd : path.resolve(realRoot, cwd);
  let real: string;
  try {
    real = fs.realpathSync(want);
  } catch {
    return null; // a folder that is not there
  }
  const rel = path.relative(realRoot, real);
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) return real;
  return null;
}

const KEEP = new Set(['PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LANGUAGE', 'TZ', 'TMPDIR', 'DISPLAY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'XDG_SESSION_TYPE', 'XDG_CURRENT_DESKTOP', 'DBUS_SESSION_BUS_ADDRESS', 'SSH_AUTH_SOCK', 'TERM', 'SHELL']);

/** The environment a command gets: a short, ordinary list from the app's, then the rule's CAVE_* values and its own `env:`. */
export function cleanEnv(base: NodeJS.ProcessEnv, extra: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(base)) if (v !== undefined && (KEEP.has(k) || k.startsWith('LC_'))) out[k] = v;
  if (!out.PATH) out.PATH = '/usr/local/bin:/usr/bin:/bin';
  for (const [k, v] of Object.entries(extra)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) || /^(ELECTRON|NODE_|LD_|DYLD_)/.test(k)) continue; // nothing that changes how programs load
    out[k] = String(v);
  }
  return out;
}

const OUTPUT_CAP = 16_384;

/**
 * Run it. Resolves (never rejects) with the exit code and the start of what the command printed. `wrap` puts the program
 * inside something (the sandbox: see sandbox.ts).
 */
export function runCommand(req: ShellRequest, cwd: string, env: Record<string, string>, signal?: AbortSignal, wrap?: (p: { cmd: string; args: string[] }) => { cmd: string; args: string[] }): Promise<ShellOutcome> {
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let timedOut = false;
    let stopped = false;
    let finished = false;
    const finish = (o: ShellOutcome): void => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({ ...o, stdout: out, stderr: err, timedOut, stopped });
    };
    let child;
    try {
      const program = req.argv ? { cmd: req.argv[0]!, args: req.argv.slice(1) } : { cmd: req.shell ?? '/bin/sh', args: ['-c', req.command ?? ''] };
      const p = wrap ? wrap(program) : program;
      // a shell (or the sandbox) starts in its own process group, so that stopping it stops everything it started
      child = spawn(p.cmd, p.args, { cwd, env, shell: false, stdio: ['ignore', 'pipe', 'pipe'], detached: !req.argv || !!wrap });
    } catch (e) {
      resolve({ code: 127, stderr: (e as Error).message });
      return;
    }
    const add = (cur: string, d: Buffer): string => (cur.length >= OUTPUT_CAP ? cur : (cur + d.toString('utf8')).slice(0, OUTPUT_CAP));
    child.stdout?.on('data', (d: Buffer) => (out = add(out, d)));
    child.stderr?.on('data', (d: Buffer) => (err = add(err, d)));
    const kill = (sig: NodeJS.Signals): void => {
      try {
        // the shell was started in its own process group: stop everything it started too
        if ((!req.argv || wrap) && child.pid) process.kill(-child.pid, sig);
        else child.kill(sig);
      } catch {
        /* already gone */
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill('SIGTERM');
      setTimeout(() => kill('SIGKILL'), 3000).unref();
    }, Math.max(1000, Math.min(req.timeoutMs, 600_000)));
    timer.unref();
    const onAbort = (): void => {
      stopped = true;
      kill('SIGTERM');
      setTimeout(() => kill('SIGKILL'), 3000).unref();
    };
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });
    child.on('error', (e) => {
      err = `${err}${(e as Error).message}`;
      finish({ code: 127 });
    });
    child.on('close', (code, sig) => finish({ code: timedOut ? 124 : (code ?? (sig ? 128 : 1)) }));
  });
}

/**
 * What the person allowed or refused, kept in the app's data folder, never in a workspace (and hidden from sandboxed
 * programs): approved commands and scripts, plugins approved when they were installed (with what their automations were
 * then), script blocks the person wrote or ran, and full-access approvals they took back.
 */
export class Approvals {
  private allowed = new Set<string>();
  private denied = new Set<string>();
  private grants = new Map<string, string>();
  private known = new Set<string>();
  private revoked = new Set<string>();
  /** approvals given once, for a rule's next run only (a Review of a rule that installs automations), with when they end */
  private onceUntil = new Map<string, number>();
  constructor(private readonly file: string) {
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8')) as { allowed?: unknown; denied?: unknown; grants?: unknown; known?: unknown; revoked?: unknown };
      const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string') : []);
      for (const k of strings(j.allowed)) this.allowed.add(k);
      for (const k of strings(j.denied)) this.denied.add(k);
      for (const k of strings(j.known)) this.known.add(k);
      for (const k of strings(j.revoked)) this.revoked.add(k);
      if (j.grants && typeof j.grants === 'object') for (const [k, v] of Object.entries(j.grants)) if (typeof v === 'string') this.grants.set(k, v);
    } catch {
      /* none yet */
    }
  }
  isAllowed(key: string): boolean {
    return this.allowed.has(key);
  }
  isDenied(key: string): boolean {
    return this.denied.has(key);
  }
  allow(key: string): void {
    this.denied.delete(key);
    this.revoked.delete(key);
    this.allowed.add(key);
    this.save();
  }
  deny(key: string): void {
    this.allowed.delete(key);
    this.denied.add(key);
    this.save();
  }
  /** A plugin was approved (installed or updated by the person): what its automations were at that moment. */
  grant(plugin: string, hash: string): void {
    this.grants.set(plugin, hash);
    this.save();
  }
  grantOf(plugin: string): string | null {
    return this.grants.get(plugin) ?? null;
  }
  ungrant(plugin: string): void {
    if (this.grants.delete(plugin)) this.save();
  }
  /** A script block the person wrote or ran here. */
  remember(key: string): void {
    if (this.known.has(key)) return;
    this.known.add(key);
    while (this.known.size > 5000) this.known.delete(this.known.values().next().value as string);
    this.save();
  }
  isKnown(key: string): boolean {
    return this.known.has(key);
  }
  /** A full-access approval given with the password, taken back (no password needed for that). */
  isRevoked(key: string): boolean {
    return this.revoked.has(key);
  }
  revoke(keys: string[]): void {
    for (const k of keys) this.revoked.add(k);
    this.save();
  }
  allowOnce(key: string, ms = 10 * 60_000): void {
    this.onceUntil.set(key, Date.now() + ms);
  }
  /** An approval given once: true (and used up) if there is one that has not run out. */
  takeOnce(key: string): boolean {
    const until = this.onceUntil.get(key);
    this.onceUntil.delete(key);
    return until !== undefined && until >= Date.now();
  }
  /** Forget everything (Preferences: "Forget approved commands"). Full-access approvals given with the password are taken back here too. */
  clear(fullKeys: string[] = []): void {
    this.allowed.clear();
    this.denied.clear();
    this.grants.clear();
    this.onceUntil.clear();
    // scripts and ```html blocks you wrote or allowed: asked about again too ("from the start")
    this.known.clear();
    for (const k of fullKeys) this.revoked.add(k);
    this.save();
  }
  private save(): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ allowed: [...this.allowed], denied: [...this.denied], grants: Object.fromEntries(this.grants), known: [...this.known], revoked: [...this.revoked] }, null, 1), { mode: 0o600 });
      fs.renameSync(tmp, this.file);
    } catch {
      /* the next question will simply be asked again */
    }
  }
}

export type Decision = 'always' | 'once' | 'deny';

/**
 * The whole decision for one request. `shellOn` is the Preferences switch; `ask` shows the question (the main process
 * supplies a dialog). Returns the outcome to hand back to the worker.
 */
export async function handleShell(o: {
  root: string;
  req: ShellRequest;
  shellOn: boolean;
  approvals: Approvals;
  ask: (what: { root: string; ruleId: string; command: string; cwd: string }) => Promise<Decision>;
  baseEnv?: NodeJS.ProcessEnv;
  log?: (msg: string) => void;
}): Promise<ShellOutcome> {
  const { root, req, approvals } = o;
  const say = o.log ?? (() => {});
  const refuse = (reason: string): ShellOutcome => {
    say(`automation shell refused (rule ${req.ruleId}): ${reason}`);
    return { code: -1, denied: true, reason };
  };
  if (!o.shellOn) return refuse('shell commands are switched off in Preferences');
  if (!req.argv && !(typeof req.command === 'string' && req.command.trim() !== '')) return refuse('there is no command');
  const cwd = confineCwd(root, req.cwd);
  if (cwd === null) return refuse(`the working folder "${req.cwd ?? ''}" is not inside the workspace`);
  const key = approvalKey(root, req);
  if (approvals.isDenied(key)) return refuse('you refused this command earlier (Preferences can forget that)');
  if (!approvals.isAllowed(key)) {
    const d = await o.ask({ root, ruleId: req.ruleId, command: describeCommand(req), cwd: req.template.cwd ?? '(the workspace folder)' });
    if (d === 'deny') {
      approvals.deny(key);
      return refuse('you refused this command');
    }
    if (d === 'always') approvals.allow(key);
  }
  say(`automation shell (rule ${req.ruleId}) in ${cwd}: ${describeCommand(req)}`);
  const res = await runCommand(req, cwd, cleanEnv(o.baseEnv ?? process.env, req.env));
  say(`automation shell (rule ${req.ruleId}) finished: code ${res.code}${res.timedOut ? ' (timed out)' : ''}`);
  return res;
}
