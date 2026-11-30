import YAML from 'yaml';
import { describe, expect, it } from 'vitest';
import { parseViewSet } from '../src/config';
import { STARTERS, starterMarkdown, starterPageText } from '../src/starters';

describe('starter pages', () => {
  it('offers a task board, a reading list and a budget', () => {
    expect(STARTERS.map((s) => s.label)).toEqual(['Task board', 'Reading list', 'Budget with totals']);
  });
  for (const s of STARTERS) {
    describe(s.label, () => {
      it('has a view the app can read, in a block with its sentence above', () => {
        const r = parseViewSet(s.view);
        expect(r.ok, r.ok ? '' : r.error).toBe(true);
        const md = starterMarkdown(s);
        expect(md.startsWith(s.intro)).toBe(true);
        expect(md).toContain('```view\n');
        expect(md.endsWith('```\n')).toBe(true);
      });
      it('declares every property that its view and samples use', () => {
        for (const sample of s.samples) for (const k of Object.keys(sample.attrs)) expect(Object.keys(s.schema), k).toContain(k);
        for (const k of s.order) expect(Object.keys(s.schema), k).toContain(k);
      });
      it('has sample pages whose front matter is valid YAML with the right values', () => {
        for (const sample of s.samples) {
          const text = starterPageText(s, sample);
          const fm = /^---\n([\s\S]*?)\n---\n# (.*)\n$/.exec(text);
          expect(fm, text).not.toBeNull();
          expect(fm![2]).toBe(sample.title);
          const data = YAML.parse(fm![1]!) as Record<string, unknown>;
          for (const [k, v] of Object.entries(sample.attrs)) expect(data[k], k).toEqual(v);
        }
      });
      it('keeps every enum value of a sample among the choices of the schema', () => {
        for (const sample of s.samples) {
          for (const [k, v] of Object.entries(sample.attrs)) {
            const def = s.schema[k] as { type: string; values?: string[] };
            if (def.type === 'enum') expect(def.values, `${sample.title}.${k}`).toContain(v);
          }
        }
      });
    });
  }

  it('never gives two starters a property of the same name with different definitions', () => {
    const seen = new Map<string, string>();
    for (const s of STARTERS) {
      for (const [k, def] of Object.entries(s.schema)) {
        const j = JSON.stringify(def);
        if (seen.has(k)) expect(seen.get(k), k).toBe(j);
        seen.set(k, j);
      }
    }
  });
  it('lists a formula column in the columns when the columns are written out', () => {
    const budget = STARTERS.find((x) => x.id === 'budget')!;
    expect(budget.view).toMatch(/columns: \[[^\]]*Share[^\]]*\]/);
  });
});
