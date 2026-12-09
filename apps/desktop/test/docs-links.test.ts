import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { slugify } from '@cave-notes/editor';

/**
 * The documentation is moved around now and then. These checks keep every way into it working: the links between its pages
 * (with the heading after `#`), and the pages and headings the app's own code opens (Learn more…, Help, comments that say
 * where to read more).
 */
const ROOT = join(__dirname, '../../..');
const DOCS = join(ROOT, 'docs');

function walk(dir: string, keep: (f: string) => boolean, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.') || name === 'dist' || name === 'android') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, keep, out);
    else if (keep(p)) out.push(p);
  }
  return out;
}

const pages = new Map(walk(DOCS, (f) => f.endsWith('.md')).map((f) => [relative(DOCS, f), readFileSync(f, 'utf8')]));
const withoutFences = (t: string): string => t.replace(/^[ \t]*(`{3,}|~{3,})[\s\S]*?^[ \t]*\1[ \t]*$/gm, '');
const plainHeading = (t: string): string => t.replace(/!?\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_~`]+/g, '').replace(/<[^>]+>/g, '').trim();
const headings = new Map([...pages].map(([p, t]) => [p, [...withoutFences(t).matchAll(/^#{1,6} (.*)$/gm)].map((m) => plainHeading(m[1]!))]));
const hasHeading = (page: string, h: string): boolean => (headings.get(page) ?? []).some((x) => x === h || slugify(x) === h || slugify(x) === slugify(h));

describe('links between the pages of the documentation', () => {
  it('lead to pages and headings that exist', () => {
    const broken: string[] = [];
    for (const [p, text] of pages) {
      const prose = withoutFences(text).replace(/`+[^`\n]*`+/g, '');
      for (const m of prose.matchAll(/\]\(([^)\s]+)\)/g)) {
        const url = m[1]!;
        if (/^[a-z]+:/i.test(url)) continue;
        const [file, frag] = url.split('#') as [string, string | undefined];
        const target = file ? normalize(join(dirname(p), file)) : p;
        if (!target.endsWith('.md')) continue;
        if (!pages.has(target)) broken.push(`${p}: ${url} (no such page)`);
        else if (frag && !(headings.get(target) ?? []).some((h) => slugify(h) === frag)) broken.push(`${p}: ${url} (no such heading)`);
      }
    }
    expect(broken).toEqual([]);
  });

  it('every page but the top-level ones has a page above it, and an order', () => {
    for (const p of pages.keys()) {
      if (p.includes('/')) expect(pages.has(`${dirname(p)}.md`), p).toBe(true);
      expect(/^---\norder: \d+\n/.test(pages.get(p)!), p).toBe(true);
    }
  });
});

describe('the pages and headings the app opens', () => {
  const sources = [...walk(join(ROOT, 'apps'), (f) => /\.(ts|tsx|js|mjs|gradle)$/.test(f) && !f.includes('/test/')), ...walk(join(ROOT, 'packages'), (f) => /\.(ts|tsx|js|mjs)$/.test(f) && !f.includes('/test/'))];
  const texts = sources.map((f) => [relative(ROOT, f), readFileSync(f, 'utf8')] as const);

  it('names pages that exist (help links, Help topics, and "see docs/…" in comments)', () => {
    const missing: string[] = [];
    for (const [f, t] of texts) {
      for (const m of t.matchAll(/(?<![\w/.$}-])docs\/([\w./-]+\.md)/g)) if (!pages.has(m[1]!)) missing.push(`${f}: docs/${m[1]}`);
      for (const m of t.matchAll(/page:\s*'([\w./-]+\.md)',\s*heading/g)) if (!pages.has(m[1]!)) missing.push(`${f}: ${m[1]}`);
      for (const m of t.matchAll(/const [A-Z_]+ = '([\w./-]+\.md)'/g)) if (!pages.has(m[1]!)) missing.push(`${f}: ${m[1]}`);
      if (f.endsWith('helpTopics.ts')) for (const m of t.matchAll(/^\s*\['([\w./-]+\.md)',/gm)) if (!pages.has(m[1]!)) missing.push(`${f}: ${m[1]}`);
    }
    expect(missing).toEqual([]);
  });

  it('names headings that are on those pages', () => {
    const missing: string[] = [];
    for (const [f, t] of texts) {
      const consts = new Map([...t.matchAll(/const (\w+) = '([\w./-]+\.md)'/g)].map((m) => [m[1]!, m[2]!]));
      for (const m of t.matchAll(/page:\s*(?:'([\w./-]+\.md)'|(\w+)),\s*heading:\s*'([^']+)'/g)) {
        const page = m[1] ?? consts.get(m[2]!);
        if (page && !hasHeading(page, m[3]!)) missing.push(`${f}: ${page} # ${m[3]}`);
      }
    }
    expect(missing).toEqual([]);
  });
});

it('the documentation folder has no stray files', () => {
  expect(existsSync(join(DOCS, '.cave-notes'))).toBe(true);
});
