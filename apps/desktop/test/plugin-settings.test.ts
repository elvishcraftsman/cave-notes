import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WorkspaceService } from '@cave-notes/service/service';
import { parsePackage } from '@cave-notes/service/plugins';

const enc = new TextEncoder();
const pack = (files: Record<string, string>): Record<string, Uint8Array> => Object.fromEntries(Object.entries(files).map(([k, v]) => [k, enc.encode(v)]));
const manifest = (settings: string, version = '1.0.0', extra = ''): string => `plugin:\n  id: pages\n  name: Pages\n  version: ${version}\n  description: Counts pages.\n${extra}automations:\n  - automations/pages.yaml\nsettings:\n${settings}`;
const RULES = 'rules:\n  - id: pages\n    on: { plugin: "Pages" }\n    ask:\n      n: { type: info, label: "${settings.per_page} ${settings.unit}" }\n    do:\n      - log: "x"\n';
const FIELDS = '  per_page: { type: number, label: "Words", hint: "On a page", default: 250, min: 1 }\n  unit: { type: select, options: [words, lines] }\n  shown: { type: boolean, label: "Show it", default: true }\n';
const FILES = pack({ 'plugin.yaml': manifest(FIELDS), 'automations/pages.yaml': RULES });

let root: string;
let appCfg: string;
let svc: WorkspaceService;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'cave-pset-'));
  appCfg = await fs.mkdtemp(path.join(os.tmpdir(), 'cave-app-'));
  await fs.writeFile(path.join(root, 'Home.md'), '# Home\n');
  svc = new WorkspaceService(() => undefined, { workers: 0, watchDebounceMs: 60, moveGraceMs: 200 });
  await svc.openWorkspace(root, { appConfigDir: appCfg } as never);
});
afterEach(async () => {
  await svc.closeWorkspace();
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(appCfg, { recursive: true, force: true });
});
const label = async (): Promise<string> => (await svc.automationPluginAsk('pages', 'Home.md', 'x', false))[0]!.label;

describe('the settings page of a plugin', () => {
  it('has the fields of plugin.yaml, and what is chosen reaches its rules at once', async () => {
    expect(await svc.pluginInstall({ files: FILES, scope: 'workspace' })).toMatchObject({ ok: true });
    expect((await svc.pluginsInstalled())[0]).toMatchObject({ folder: 'Pages', hasSettings: true });
    const page = (await svc.pluginSettings('Pages', 'workspace'))!;
    expect(page.fields.map((f) => [f.name, f.type, f.hint])).toEqual([['per_page', 'number', 'On a page'], ['unit', 'select', null], ['shown', 'boolean', null]]);
    expect(page.values).toEqual({ per_page: 250, unit: 'words', shown: true });
    expect(await label()).toBe('250 words');
    expect(await svc.setPluginSettings('Pages', 'workspace', { per_page: '300' })).toMatchObject({ ok: true, page: { values: { per_page: 300, unit: 'words' } } });
    expect(await label()).toBe('300 words');
    const file = path.join(root, '.cave-notes/plugins/Pages/settings.yaml');
    expect(await fs.readFile(file, 'utf8')).toMatch(/^#.*\nper_page: 300\n$/); // only what differs from the defaults
    // the file is not taken for a settings file of the workspace
    expect((await svc.automationStatus()).problems).toEqual([]);
    // back to the defaults: no file left
    await svc.setPluginSettings('Pages', 'workspace', null);
    await expect(fs.stat(file)).rejects.toThrow();
    expect(await label()).toBe('250 words');
  });

  it('refuses a value a field does not allow, and keeps what was there', async () => {
    await svc.pluginInstall({ files: FILES, scope: 'workspace' });
    expect(await svc.setPluginSettings('Pages', 'workspace', { per_page: '0' })).toEqual({ ok: false, error: '"Words" must be at least 1' });
    expect(await svc.setPluginSettings('Pages', 'workspace', { unit: 'miles' })).toMatchObject({ ok: false });
    expect((await svc.pluginSettings('Pages', 'workspace'))!.values.per_page).toBe(250);
    expect(await svc.setPluginSettings('../x', 'workspace', { per_page: 2 })).toMatchObject({ ok: false });
  });

  it('keeps the choices over an update, and drops one that the new version does not allow', async () => {
    await svc.pluginInstall({ files: FILES, scope: 'workspace' });
    await svc.setPluginSettings('Pages', 'workspace', { per_page: 300, unit: 'lines' });
    const next = pack({ 'plugin.yaml': manifest('  per_page: { type: number, label: "Words", default: 200 }\n  unit: { type: select, options: [words, signs] }\n', '2.0.0'), 'automations/pages.yaml': RULES });
    expect(await svc.pluginInstall({ files: next, scope: 'workspace' })).toMatchObject({ ok: true });
    expect((await svc.pluginSettings('Pages', 'workspace'))!.values).toEqual({ per_page: 300, unit: 'words' });
    expect(await label()).toBe('300 words');
  });

  it('keeps every one of several changes made at once', async () => {
    await svc.pluginInstall({ files: FILES, scope: 'workspace' });
    await Promise.all([svc.setPluginSettings('Pages', 'workspace', { per_page: 9 }), svc.setPluginSettings('Pages', 'workspace', { unit: 'lines' }), svc.setPluginSettings('Pages', 'workspace', { shown: false })]);
    expect((await svc.pluginSettings('Pages', 'workspace'))!.values).toEqual({ per_page: 9, unit: 'lines', shown: false });
  });

  it('works for a plugin of the whole app, and a hand-edited file is read', async () => {
    await svc.pluginInstall({ files: FILES, scope: 'app' });
    await svc.setPluginSettings('Pages', 'app', { unit: 'lines' });
    expect(await label()).toBe('250 lines');
    await fs.writeFile(path.join(appCfg, 'plugins/Pages/settings.yaml'), 'per_page: [broken\n');
    await svc.automationReload();
    expect(await label()).toBe('250 words'); // a file that cannot be read counts as none
  });

  it('is checked when the package is read', () => {
    const errors = (m: string): string[] => {
      const r = parsePackage(pack({ 'plugin.yaml': m, 'automations/pages.yaml': RULES })) as { errors?: string[] };
      return r.errors ?? [];
    };
    expect(errors(manifest('  a: { type: colour }\n')).join()).toContain('settings: "a" has type "colour"');
    expect(errors(manifest('  a: { type: number }\n')).join()).toContain('settings: "a" needs a number');
    expect(errors(manifest(FIELDS, '1.0.0', '  scopes: [shared]\n')).join()).toContain('shared');
  });
});
