/**
 * `.caveignore` matching (src/ignore.js). Random lines, paths and folder layouts:
 * - parseIgnore takes any text without throwing, and a line cannot make matching slow (patterns like `**​/**​/**​/x` or
 *   `*a*a*a*a*b` on long paths: a synced workspace's `.caveignore` is read by the file watcher);
 * - one plain line agrees with picomatch (as `.gitignore` reads it): a path is ignored when it, or a folder above it, matches;
 * - `!path` at the end brings that path back, and `/path` at the end ignores it;
 * - a name with `*`, `?`, `[`, `{` in it, escaped with `\`, matches only itself;
 * - skipDir is safe: when it says a walk may leave a folder out, nothing in it is wanted (no `!` line brings anything back);
 * - a line switched off is the same as a line that is not there; `\r\n` and a BOM read the same as `\n`;
 * - the sync reader (the watcher's) and the async one (the tree's) agree, with `.caveignore` files at several levels.
 * Not part of `npm test`: `npm run harden` (see README.md).
 */
import { test } from 'node:test';
import fc from 'fast-check';
import picomatch from 'picomatch';
import { parseIgnore, decide, createIgnore, createIgnoreSync } from '../src/ignore.js';

const runs = Number(process.env.HARDEN_RUNS) || 3000;
const opts = (n = runs) => ({ numRuns: n, ...(process.env.HARDEN_SEED ? { seed: Number(process.env.HARDEN_SEED), path: process.env.HARDEN_PATH } : {}) });
const fail = (msg) => {
  throw new Error(msg);
};

const NAMES = ['a', 'b', 'ab', 'a.md', 'b.txt', '.cave-notes', 'docs', 'x y', 'Ünï', 'a*b', '[x]', '{c}', '?', 'build'];
const relPath = fc.array(fc.constantFrom(...NAMES), { minLength: 1, maxLength: 5 }).map((a) => a.join('/'));
const PIECES = ['a', 'b', '*', '**', '?', '.', 'md', '/', '**/', '{a,b}', '[ab]', '[!a]', '\\*', ' ', 'docs', '.cave-notes', '!', 'file:', 'folder:', '#', '\\', '{', '[', ']', '}'];
const line = fc.array(fc.constantFrom(...PIECES), { minLength: 1, maxLength: 7 }).map((a) => a.join(''));
const text = fc.array(fc.oneof({ weight: 4, arbitrary: line }, { weight: 1, arbitrary: fc.string({ maxLength: 12 }) }), { maxLength: 8 }).map((ls) => ls.join('\n'));

const single = (rules) => (d) => (d === '' ? rules : null);

test('parseIgnore: any text, no throw; matching stays fast on long paths', () => {
  fc.assert(
    fc.property(text, relPath, fc.boolean(), (t, p, dir) => {
      const rules = parseIgnore(t);
      decide(single(rules), p, dir);
    }),
    opts(),
  );
  const long = Array.from({ length: 60 }, (_, i) => `a${i % 3 ? 'a' : 'b'}`).join('/') + '/file.txt';
  for (const l of ['**/**/**/**/**/**/**/**/**/**/x', '*a*a*a*a*a*a*a*a*a*a*a*b', '**a**a**a**a**a**a**a**a**c', '{a,a,a}{a,a,a}{a,a,a}{a,a,a}{a,a,a}x', '**/*/**/*/**/*/**/*/**/q']) {
    const rules = parseIgnore(l);
    const t0 = performance.now();
    decide(single(rules), long, false);
    decide(single(rules), long.replace(/\//g, '').slice(0, 200), false);
    const ms = performance.now() - t0;
    if (ms > 100) fail(`slow: ${ms.toFixed(0)} ms for the line ${l}`);
  }
});

// a plain line: names, *, ?, ** and slashes (no braces, brackets, escapes, ! or kind prefixes, where the two differ by design)
const plain = fc.array(fc.constantFrom('a', 'b', 'ab', '*', '?', '.md', 'docs', '/', '**/', '.cave-notes'), { minLength: 1, maxLength: 5 }).map((a) => a.join('')).filter((l) => !/\/\/|^\/$|\*\*\*|\*\*[^/]|[^/]\*\*/.test(l));

test('one plain line ignores what .gitignore (via picomatch) would: the path or a folder above it', () => {
  fc.assert(
    fc.property(plain, fc.boolean(), relPath, fc.boolean(), (l, slash, p, isDir) => {
      const lineText = slash && !l.endsWith('/') ? `${l}/` : l;
      const rules = parseIgnore(lineText);
      if (rules.length === 0) return;
      const dirOnly = lineText.endsWith('/');
      const body = lineText.replace(/\/+$/, '');
      const anchored = body.startsWith('/') || body.slice(0, -1).includes('/');
      const glob = anchored ? body.replace(/^\/+/, '') : `**/${body}`;
      // `x/**` is everything inside x and not x itself in .gitignore (and here); picomatch counts x too
      if (/\/\*\*$/.test(glob)) return;
      const match = picomatch(glob, { dot: true, nobrace: true, noextglob: true });
      const parts = p.split('/');
      let want = false;
      for (let n = 1; n <= parts.length; n++) {
        const stepDir = n < parts.length || isDir;
        if (dirOnly && !stepDir) continue;
        if (match(parts.slice(0, n).join('/'))) want = true;
      }
      const got = decide(single(rules), p, isDir).ignored;
      if (got !== want) fail(`line ${JSON.stringify(lineText)}, ${isDir ? 'folder' : 'file'} ${JSON.stringify(p)}: ignored ${got}, .gitignore says ${want}`);
    }),
    opts(),
  );
});

const escapeGlob = (s) => s.replace(/[*?[\]{}\\!#]/g, '\\$&');

test('!path brings a path back, /path ignores it, an escaped name matches only itself', () => {
  fc.assert(
    fc.property(text, relPath, fc.boolean(), relPath, (t, p, isDir, other) => {
      const back = decide(single(parseIgnore(`${t}\n!/${escapeGlob(p)}${isDir ? '/' : ''}`)), p, isDir).ignored;
      if (back) fail(`!/${escapeGlob(p)} at the end did not bring back ${p} (after ${JSON.stringify(t)})`);
      const gone = decide(single(parseIgnore(`${t}\n/${escapeGlob(p)}`)), p, isDir).ignored;
      if (!gone) fail(`/${escapeGlob(p)} at the end did not ignore ${p} (after ${JSON.stringify(t)})`);
      const only = parseIgnore(`/${escapeGlob(p)}`);
      if (other !== p && !other.startsWith(`${p}/`) && decide(single(only), other, false).ignored) fail(`/${escapeGlob(p)} also ignored ${other}`);
    }),
    opts(),
  );
});

test('skipDir is safe: a folder left out has nothing wanted in it', () => {
  fc.assert(
    fc.property(text, relPath, relPath, fc.boolean(), (t, dir, below, belowIsDir) => {
      const rules = parseIgnore(t);
      const r = decide(single(rules), dir, true);
      if (!(r.ignored && !r.reinclude)) return;
      const inside = `${dir}/${below}`;
      if (!decide(single(rules), inside, belowIsDir).ignored) fail(`${dir} may be skipped, yet ${inside} is wanted (${JSON.stringify(t)})`);
    }),
    opts(),
  );
});

test('a line switched off is a line that is not there; \\r\\n and a BOM read as \\n', () => {
  fc.assert(
    fc.property(fc.array(line, { minLength: 1, maxLength: 6 }), fc.nat(5), relPath, fc.boolean(), (ls, k, p, isDir) => {
      const i = k % ls.length;
      const all = parseIgnore(ls.join('\n'));
      const n = all.find((r) => r.number === i + 1);
      const offSet = new Set(n ? [`:${n.number}`] : []);
      const without = parseIgnore(ls.map((l, j) => (j === i ? '' : l)).join('\n'));
      const a = decide(single(all), p, isDir, offSet).ignored;
      const b = decide(single(without), p, isDir).ignored;
      if (a !== b) fail(`switching off line ${i + 1} of ${JSON.stringify(ls)} is not the same as leaving it out, for ${p}`);
      const crlf = decide(single(parseIgnore(`﻿${ls.join('\r\n')}`)), p, isDir).ignored;
      if (crlf !== decide(single(all), p, isDir).ignored) fail(`\\r\\n or a BOM changed the decision for ${p} (${JSON.stringify(ls)})`);
    }),
    opts(),
  );
});

test('the watcher (sync) and the tree (async) agree, with .caveignore files at several levels', async () => {
  await fc.assert(
    fc.asyncProperty(fc.dictionary(fc.constantFrom('', 'a', 'a/b', 'docs', 'x y'), text, { maxKeys: 4 }), fc.array(fc.tuple(relPath, fc.boolean()), { minLength: 1, maxLength: 8 }), async (files, paths) => {
      const root = '/ws';
      const read = (p) => {
        const rel = p.slice(root.length + 1).replace(/\/?\.caveignore$/, '');
        if (!(rel in files)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
        return files[rel];
      };
      const asyncIg = createIgnore(root, { fs: { readFile: async (p) => read(p) } });
      const syncIg = createIgnoreSync(root, (p) => read(p));
      for (const [p, isDir] of paths) {
        const a = await asyncIg.isIgnored(p, isDir);
        const s = syncIg.isIgnored(p, isDir);
        if (a !== s) fail(`${p}: async ${a}, sync ${s} (${JSON.stringify(files)})`);
        if (isDir && (await asyncIg.skipDir(p)) !== syncIg.skipDir(p)) fail(`${p}: skipDir differs`);
        // a .caveignore only speaks for what is below its folder
        for (const d of Object.keys(files)) {
          if (d === '' || p === d || p.startsWith(`${d}/`)) continue;
          const without = { ...files };
          delete without[d];
          const ig2 = createIgnoreSync(root, (q) => {
            const rel = q.slice(root.length + 1).replace(/\/?\.caveignore$/, '');
            if (!(rel in without)) throw new Error('ENOENT');
            return without[rel];
          });
          if (ig2.isIgnored(p, isDir) !== s) fail(`the .caveignore in ${d} changed the decision for ${p}, which is not below it`);
        }
      }
    }),
    opts(Math.ceil(runs / 3)),
  );
});
