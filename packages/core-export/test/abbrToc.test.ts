import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, BUILTIN_THEMES, buildSlides, cleanStyleSet, countWords, exportPage, hasToc, needsPaging, parseDoc, renderHtml, renderSlidesHtml } from '../src/index';

const style = cleanStyleSet(BUILTIN_STYLES[0]!);
const html = (md: string): string => renderHtml(parseDoc(md), style, {}).replace(/<style>[\s\S]*?<\/style>/, '');

describe('abbreviations in exports', () => {
  const MD = 'The **HTML** spec by the W3C, in `HTML`.\n\n*[HTML]: HyperText "Markup" Language\n*[W3C]:\n\nMore XHTML[^1].\n\n[^1]: See HTML.\n';
  it('become <abbr> in HTML, and their definitions are not printed', () => {
    const out = html(MD);
    expect(out).toContain('<strong><abbr title="HyperText &quot;Markup&quot; Language">HTML</abbr></strong>');
    expect(out).toContain('<abbr>W3C</abbr>');
    expect(out).toContain('<code>HTML</code>');
    expect(out).toContain('More XHTML');
    expect(out).not.toContain('*[');
    expect(out.match(/<abbr/g)).toHaveLength(3); // the footnote's too
  });
  it('a definition right under a line of text does not cut the paragraph, and is not counted as words', () => {
    expect(html('one\n*[A]: x\ntwo')).toContain('<p>one two</p>');
    expect(countWords('one two\n\n*[A]: three four five')).toBe(2);
  });
  it('Word and OpenDocument print the word alone', async () => {
    const zip = await JSZip.loadAsync((await exportPage(MD, 'docx', style)) as Uint8Array);
    const doc = await zip.file('word/document.xml')!.async('string');
    expect(doc).toContain('HTML');
    expect(doc).not.toContain('Markup');
  });
  it('on slides, a definition anywhere in the page counts', () => {
    const { html: out } = renderSlidesHtml('# One\n\nHTML\n\n---\n\n# Two\n\n*[HTML]: meaning\n', BUILTIN_THEMES[0]!, {});
    expect(out).toContain('<abbr title="meaning">HTML</abbr>');
  });
});

describe('${toc()} in exports', () => {
  const MD = '# Title\n\n## Contents\n\n${toc()}\n\n+++\n\n## First & *best*\n\ntext\n\n### Inner\n\ntext\n\n+++\n\n## Last\n\ntext\n';
  it('lists the headings, as links, without the title and its own heading', () => {
    expect(hasToc(MD)).toBe(true);
    expect(hasToc('see ${toc()}')).toBe(false);
    expect(hasToc('[[toc]]')).toBe(false);
    expect(needsPaging(MD, style)).toBe(true);
    const toc = parseDoc(MD).find((b) => b.t === 'toc');
    expect(toc?.t === 'toc' && toc.entries.map((e) => `${e.depth} ${e.text}`)).toEqual(['0 First & best', '1 Inner', '0 Last']);
    const out = html(MD);
    expect(out).toContain('<a href="#h-3"><span class="toc-text">First &amp; best</span>');
    expect(out).toContain('<h2 id="h-3">');
    // headings of a page without a table of contents carry no id
    expect(html('## A')).toContain('<h2>A</h2>');
  });
  it('written ${toc(n)}, it lists n levels, in Word too', async () => {
    const md = MD.replace('${toc()}', '${toc(1)}');
    expect(hasToc(md)).toBe(true);
    expect(hasToc('see ${toc()}')).toBe(false);
    const toc = parseDoc(md).find((b) => b.t === 'toc');
    expect(toc?.t === 'toc' && toc.entries.map((e) => `${e.depth} ${e.text}`)).toEqual(['0 First & best', '0 Last']);
    const zip = await JSZip.loadAsync((await exportPage(md, 'docx', style)) as Uint8Array);
    expect(await zip.file('word/document.xml')!.async('string')).toContain('TOC \\h \\o &quot;2-2&quot;');
  });
  it('[[toc]] is a link to a page, on a line of its own too', () => {
    expect(html('see [[toc]] there')).toContain('<p>see toc there</p>');
    expect(html('[[toc]]')).not.toContain('<nav');
  });
  it('on a slide it is a list of the headings of all the slides', () => {
    const s = buildSlides('# Talk\n\n${toc()}\n\n---\n\n# One\n\nx\n\n---\n\n# Two\n\ny\n');
    expect(JSON.stringify(s[0]!.blocks)).toContain('"One"');
    expect(JSON.stringify(s[0]!.blocks)).toContain('"Two"');
  });
  it('Word gets a table of contents it can update, filled in already', async () => {
    const zip = await JSZip.loadAsync((await exportPage(MD, 'docx', style)) as Uint8Array);
    const doc = await zip.file('word/document.xml')!.async('string');
    expect(doc).toContain('TOC \\h \\o &quot;2-6&quot;');
    const sdt = /<w:sdtContent>[\s\S]*?<\/w:sdtContent>/.exec(doc)![0];
    expect(sdt).toContain('First &amp; best');
    expect(sdt).toContain('PAGEREF');
    expect(sdt).not.toMatch(/<w:t[^>]*>(Title|Contents)</);
  });
  it.runIf(existsSync('/usr/bin/soffice'))('LibreOffice opens both and shows the entries (and, in ODT, their pages)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'toc-'));
    for (const f of ['odt', 'docx'] as const) {
      writeFileSync(join(dir, `a-${f}.${f}`), (await exportPage(MD, f, style)) as Uint8Array);
      execFileSync('/usr/bin/soffice', ['--headless', `-env:UserInstallation=file://${dir}/p`, '--convert-to', 'pdf', '--outdir', dir, join(dir, `a-${f}.${f}`)], { timeout: 110_000, stdio: 'ignore' });
      execFileSync('pdftotext', ['-layout', join(dir, `a-${f}.pdf`)]);
      const text = readFileSync(join(dir, `a-${f}.txt`), 'utf8');
      const first = text.split('\f')[0]!;
      expect(first).toMatch(/First & best/);
      expect(first).toMatch(/Last/);
      if (f === 'odt') expect(first).toMatch(/First & best[ .]+2[\s\S]*Inner[ .]+2[\s\S]*Last[ .]+3/);
    }
  }, 240_000);
});
