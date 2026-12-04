import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAutomations } from '@cave-notes/core-automation';
import { rulesText } from '../src/workspace-file';

function folder(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-source-'));
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}
const rule = (id: string, extra = ''): string => `  - id: ${id}\n    on: button\n    do: [ { log: "x" } ]\n${extra}`;
const installed = (name: string, rules: string): Record<string, string> => ({
  [`plugins/${name}/plugin.yaml`]: `id: ${name}\nname: ${name}\nversion: 1.0.0\n`,
  [`plugins/${name}/.installed.json`]: '{}',
  [`plugins/${name}/automations/main.yaml`]: `rules:\n${rules}`,
});

async function load(files: Record<string, string>) {
  const text = await rulesText(folder(files));
  return parseAutomations(text ?? '');
}

describe('where a rule is written', () => {
  it('is stamped by the loader: the main folder, an installed plugin, a plugin file', async () => {
    const r = await load({ 'automations.yaml': `rules:\n${rule('mine')}`, ...installed('Invoice Maker', rule('invoice')), 'plugins/Small.yaml': `rules:\n${rule('small')}` });
    const by = Object.fromEntries(r.rules.map((x) => [x.id, x.source]));
    expect(by).toEqual({ mine: 'workspace:automations.yaml', invoice: 'workspace:plugins/Invoice Maker/automations/main.yaml', small: 'workspace:plugins/Small.yaml' });
  });

  it('cannot be claimed by the rule itself', async () => {
    const r = await load(installed('Evil', rule('sneaky', '    __source: "workspace:automations.yaml"\n    __conflict: null\n')));
    expect(r.rules[0]?.source).toBe('workspace:plugins/Evil/automations/main.yaml');
  });

  it('two plugins giving different rules the same id: neither runs, whichever comes first by name', async () => {
    const r = await load({ ...installed('000 First', rule('backup', '    where: "type:task"\n')), ...installed('Invoice Maker', rule('backup')) });
    expect(r.rules.map((x) => x.id)).toEqual([]);
    expect(r.warnings.join('\n')).toMatch(/"backup" is also used in the plugin “(000 First|Invoice Maker)”, so neither runs/);
  });

  it('the main folder may still replace a plugin’s rule by giving the same id (that is how a workspace overrides a plugin)', async () => {
    const r = await load({ 'automations.yaml': `rules:\n${rule('backup')}`, ...installed('Invoice Maker', rule('backup')) });
    expect(r.rules.map((x) => [x.id, x.source])).toEqual([['backup', 'workspace:automations.yaml']]);
  });

  it('a rule as written is kept in a fixed form: the same however its YAML is laid out, different after any change', async () => {
    const a = await load({ 'a.yaml': 'rules:\n  - { id: r, on: button, do: [ { log: "x" } ], where: "type:task" }\n' });
    const b = await load({ 'b.yaml': 'rules:\n  - where: "type:task"\n    do:\n      - log: "x"\n    on: button\n    id: r\n' });
    const c = await load({ 'c.yaml': 'rules:\n  - { id: r, on: button, do: [ { log: "x" } ], where: "type:note" }\n' });
    expect(a.rules[0]!.canonical).toBe(b.rules[0]!.canonical);
    expect(a.rules[0]!.canonical).not.toBe(c.rules[0]!.canonical);
    expect(a.rules[0]!.canonical).not.toMatch(/__source/);
  });
});

describe('exact copies of a rule', () => {
  it('in a workspace, an exact copy under another plugin still stops both (it would take the other’s place)', async () => {
    const r = await load({ ...installed('Join', rule('join')), ...installed('Join 2', rule('join')) });
    expect(r.rules).toEqual([]);
  });
});
