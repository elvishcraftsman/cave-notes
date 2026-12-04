import { fs, path } from '@cave-notes/platform';
import YAML from 'yaml';
import { canonicalRule } from '@cave-notes/core-automation';
import { effectiveSections, homeFor, mergeSection, readConfig, type WorkspaceConfig } from '@cave-notes/core-index/config';

/** The folder that marks a workspace, and the files the app keeps in it. */
export const INFO_DIR = '.cave-notes';
/** The usual file for the workspace's own settings. Any YAML file in the folder can hold any section (see packages/core-index/src/config.js). */
export const WORKSPACE_FILE = 'workspace.yaml';
export const STATE_FILE = 'state.yaml';

export const infoPath = (root: string, ...more: string[]): string => path.join(root, INFO_DIR, ...more);

/** Every settings file of a `.cave-notes` folder, put together. */
export const readSettings = (dir: string): Promise<WorkspaceConfig> => readConfig(dir);

/** The sections of the settings files of a `.cave-notes` folder, as one plain object. */
export async function readSections(dir: string): Promise<Record<string, any>> {
  return (await readConfig(dir)).sections;
}

/**
 * Change one section (a top-level key) in the settings file that has it, or in the usual file for it when none has it.
 * `change` gets the parsed document of that file and edits it, so comments and the order of keys stay.
 */
export async function editSection(dir: string, key: string, change: (doc: YAML.Document) => void): Promise<string> {
  const config = await readConfig(dir);
  const name = homeFor(config, key);
  await editYaml(path.join(dir, name), change);
  return name;
}

/**
 * The automation rules (`rules:` and `settings:`) of the settings files, with the shared ones and those of the app config
 * folder (`baseDir`), as YAML text for the engine, or null when there are none.
 */
export async function rulesText(dir: string, inherited?: unknown[], baseDir?: string | null): Promise<string | null> {
  const cfg = await readConfig(dir, baseDir ? { baseDir } : {});
  const eff = effectiveSections(cfg);
  const shared = inherited && inherited.length > 0 ? inherited : undefined;
  if (!eff.present.has('rules') && !eff.present.has('settings') && !shared) return null;
  // rules other workspaces share (`rules: !global`) join the workspace's own, which win by `id`; an empty `rules:` switches them off.
  // The app's own (the plugins in its folder) come in with the workspace's and are never switched off that way.
  const own = cfg.present.has('rules') ? (cfg.sections.rules ?? []) : undefined;
  const appRules = (cfg.base?.sections.rules as unknown[] | undefined) ?? [];
  const merged = mergeSection(own, cfg.present.has('rules'), shared, 'seq') ?? [];
  const have = new Set((merged as Array<{ id?: unknown }>).map((r) => r?.id));
  const fromApp = appRules.filter((r) => !have.has((r as { id?: unknown })?.id));
  // Each rule is stamped with where it is written (see ruleSource); whatever a rule says about that itself is overwritten.
  const sourceOf = (r: unknown, app: boolean): string => {
    if (!r || typeof r !== 'object') return 'unknown';
    const file = (app ? cfg.base?.itemSource : cfg.itemSource)?.get(r as object);
    return file ? `${app ? 'app' : 'workspace'}:${file}` : 'shared';
  };
  const rules = [...fromApp.map((r) => stamp(r, sourceOf(r, true))), ...(merged as unknown[]).map((r) => stamp(r, sourceOf(r, false)))];
  // Two different files giving a rule the same id: neither runs (whichever came first would take the other's place, and its
  // permissions with it). The main folder overriding a plugin was settled before this, and is allowed. Exact copies of one
  // rule in the app's own folder (a built-in plugin installed twice) are the one exception: the first is kept, as before. In a
  // workspace an exact copy still stops both, since otherwise a plugin named to sort first could take another's place.
  const byId = new Map<string, Array<Record<string, unknown>>>();
  for (const r of rules) if (isRule(r) && typeof r.id === 'string') (byId.get(r.id) ?? byId.set(r.id, []).get(r.id)!).push(r);
  const drop = new Set<unknown>();
  for (const same of byId.values()) {
    if (same.length < 2) continue;
    const text = (r: Record<string, unknown>): string => canonicalRule(r);
    if (same.every((r) => String(r.__source).startsWith('app:') && text(r) === text(same[0]!))) {
      for (const r of same.slice(1)) drop.add(r);
      continue;
    }
    for (const r of same) r.__conflict = [...new Set(same.map((x) => String(x.__source)))].filter((x) => x !== r.__source).join(', ');
  }
  const settings = eff.sections.settings;
  return YAML.stringify({ ...(settings ? { settings } : {}), rules: rules.filter((r) => !drop.has(r)) });
}

const isRule = (r: unknown): r is Record<string, unknown> => r !== null && typeof r === 'object' && !Array.isArray(r);
/** A copy of a rule with `__source` set (and any `__source` or `__conflict` its author wrote taken away). */
function stamp(r: unknown, source: string): unknown {
  if (!isRule(r)) return r;
  const { __source: _s, __conflict: _c, ...rest } = r;
  return { ...rest, __source: source };
}

/** Read a YAML file as a plain object ({} when it is missing or not a mapping). */
export async function readYamlObject(file: string): Promise<Record<string, unknown>> {
  try {
    const v = YAML.parse(await fs.readFile(file, 'utf8')) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Change a YAML file without disturbing what the person wrote in it: comments and the order of keys stay.
 * `change` gets the parsed document and edits it. The file is replaced in one step.
 */
export async function editYaml(file: string, change: (doc: YAML.Document) => void): Promise<void> {
  let text = '';
  try {
    text = await fs.readFile(file, 'utf8');
  } catch {
    /* a new file */
  }
  const doc = YAML.parseDocument(text);
  if (doc.errors.length > 0) throw Object.assign(new Error(`${path.basename(file)} is not valid YAML, so it was left alone.`), { code: 'BAD_YAML' });
  if (!YAML.isMap(doc.contents)) doc.contents = doc.createNode({}) as never;
  change(doc);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, String(doc));
  await fs.rename(tmp, file);
}

/** Set or remove (null/undefined) one top-level key. */
export function setKey(doc: YAML.Document, key: string, value: unknown): void {
  if (value === null || value === undefined) doc.delete(key);
  else doc.set(key, value);
}

/** The folder a workspace lives in, if `dir` or one of its ancestors holds `.cave-notes`; the nearest one wins. */
export async function containingWorkspace(dir: string, { includeSelf = true }: { includeSelf?: boolean } = {}): Promise<string | null> {
  let cur = path.resolve(dir);
  if (!includeSelf) cur = path.dirname(cur);
  for (;;) {
    try {
      if ((await fs.stat(path.join(cur, INFO_DIR))).isDirectory()) return cur;
    } catch {
      /* not here */
    }
    const up = path.dirname(cur);
    if (up === cur) return null;
    cur = up;
  }
}
