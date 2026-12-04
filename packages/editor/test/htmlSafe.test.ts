import { describe as suite, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { describe } from './helpers';
import { blockWidgets, htmlDrawHost, livePreview, markdownSupport, safeHref, safeHtml, safeStyle } from '../src/index';

const html = (s: string, o = {}): { out: string; dropped: string[] } => {
  const { fragment, dropped } = safeHtml(s, o);
  const box = document.createElement('div');
  box.append(fragment);
  return { out: box.innerHTML, dropped };
};

suite('HTML drawn in a page: what is kept', () => {
  it('keeps the formatting tags and their text', () => {
    expect(html('<b>bold</b> <kbd>Ctrl</kbd>+<kbd>S</kbd> x<sup>2</sup> <mark>hi</mark>').out).toBe('<b>bold</b> <kbd>Ctrl</kbd>+<kbd>S</kbd> x<sup>2</sup> <mark>hi</mark>');
  });

  it('keeps details, tables and lists', () => {
    const r = html('<details open><summary>More</summary><table><tr><td colspan="2" align="right">x</td></tr></table><ol start="3"><li>a</li></ol></details>');
    expect(r.out).toContain('<details open="">');
    expect(r.out).toContain('<td colspan="2" style="text-align: right">x</td>');
    expect(r.out).toContain('<ol start="3">');
    expect(r.dropped).toEqual([]);
  });

  it('turns <center> and <font> into what they mean', () => {
    expect(html('<center>c</center>').out).toBe('<div style="text-align: center">c</div>');
    expect(html('<font color="red" size="5">f</font>').out).toBe('<span style="color: red; font-size: x-large">f</span>');
  });

  it('pictures go through the app (only workspace pictures load); others become their alt text', () => {
    const resolveAsset = (s: string): string | null => (s.startsWith('pics/') ? `cave-asset://ws/${s}` : null);
    expect(html('<img src="pics/a.png" alt="A" width="50">', { resolveAsset }).out).toContain('src="cave-asset://ws/pics/a.png"');
    expect(html('<img src="https://tracker.example/p.gif" alt="pixel">', { resolveAsset }).out).toBe('🖼 pixel');
  });
});

suite('HTML drawn in a page: what never comes through', () => {
  const attacks: Array<[string, string]> = [
    ['<script>alert(1)</script>after', 'after'],
    ['<img src=x onerror="alert(1)">', ''],
    ['<a href="javascript:alert(1)">x</a>', '<span>x</span>'],
    ['<a href="data:text/html,<script>alert(1)</script>">x</a>', '<span>x</span>'],
    ['<iframe src="https://evil.example"></iframe>ok', 'ok'],
    ['<svg><script>alert(1)</script></svg>ok', 'ok'],
    ['<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>', ''],
    ['<form action="https://evil.example"><input name=p></form>ok', 'ok'],
    ['<style>body{display:none}</style>ok', 'ok'],
    ['<link rel=stylesheet href="https://evil.example/x.css">ok', 'ok'],
    ['<meta http-equiv="refresh" content="0;url=https://evil.example">ok', 'ok'],
    ['<base href="https://evil.example/">ok', 'ok'],
    ['<div onclick="alert(1)" onmouseover="alert(2)">ok</div>', '<div>ok</div>'],
    ['<button formaction="javascript:alert(1)">ok</button>', ''],
    ['<object data="evil.swf"></object>ok', 'ok'],
    ['<noscript><p title="</noscript><img src=x onerror=alert(1)>">', ''],
    ['<template><img src=x onerror=alert(1)></template>ok', 'ok'],
    ['<div id="api" class="cm-content">ok</div>', '<div>ok</div>'],
  ];
  it.each(attacks)('%s', (input, want) => {
    const r = html(input);
    expect(r.out).toBe(want);
    expect(r.out).not.toMatch(/on\w+=|javascript:|<script|<iframe|<style|<svg|<math/i);
  });

  it('never lets an element out of its box: no position, no transforms, no negative margins, no loading from CSS', () => {
    expect(safeStyle('position: fixed; top: 0; left: 0; width: 100vw; z-index: 99999')).toBe('');
    expect(safeStyle('transform: translate(-500px, 0); margin-top: -200px')).toBe('');
    expect(safeStyle('background: url(https://evil.example/x.png); background-image: url(x)')).toBe('');
    expect(safeStyle('color: red; background-color: #fff')).toBe('color: red; background-color: #fff');
    expect(safeStyle('color: re\\64; color: expression(alert(1)); color: var(--x)')).toBe('');
    expect(safeStyle('font-size: 900px')).toBe('font-size: 72px');
    expect(safeStyle('display: contents; display: block')).toBe('display: block');
  });

  it('links: the web, mail and places in the page only', () => {
    expect(safeHref('https://example.com/a')).toBe('https://example.com/a');
    expect(safeHref('mailto:a@b.c')).toBe('mailto:a@b.c');
    expect(safeHref('#section')).toBe('#section');
    for (const bad of ['javascript:alert(1)', ' JAVASCRIPT:alert(1)', 'java\tscript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'cave-asset://x/y', 'vbscript:x']) expect(safeHref(bad)).toBeNull();
  });

  it('a link is opened by the app, not by the window', () => {
    const opened: string[] = [];
    const { fragment } = safeHtml('<a href="https://example.com/">x</a>', { openLink: (h) => opened.push(h) });
    const box = document.createElement('div');
    box.append(fragment);
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
    box.querySelector('a')!.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(opened).toEqual(['https://example.com/']);
  });

  it('says what was left out', () => {
    expect(html('<div onclick="x" style="position:fixed;color:red">a</div><script>1</script>').dropped).toEqual(expect.arrayContaining(['event handlers', 'some styles', '<script>']));
  });

  it('very deep nesting stops instead of running out of stack', () => {
    const r = html('<div>'.repeat(5000) + 'x');
    expect(r.dropped).toContain('very deep nesting');
  });
});

suite('inline HTML in the editor', () => {
  it('a pair of allowed tags draws its text as the tag says, with the tags hidden away from the cursor', () => {
    const d = describe('Press <kbd>Ctrl</kbd> now‸');
    expect(d.hidden).toEqual(['<kbd>', '</kbd>']);
    expect(d.marks).toContain('cm-html-kbd:Ctrl');
  });

  it('the tags show while the cursor is on them', () => {
    const d = describe('Press <kbd>Ct‸rl</kbd> now');
    expect(d.hidden).toEqual([]);
    expect(d.marks).toEqual(expect.arrayContaining(['cm-html-kbd:Ctrl', 'cm-html:<kbd>', 'cm-html:</kbd>']));
  });

  it('styles are cut down the same way as in blocks', () => {
    let attrs: Record<string, string> | undefined;
    computeAttrs('<span style="color: teal; position: fixed">x</span>', (a) => (attrs = a));
    expect(attrs?.style).toMatch(/^color: teal;?$/);
  });

  it('nested pairs of the same tag pair up properly; a tag with no partner stays as written', () => {
    expect(describe('<b>a <b>b</b> c</b>‸').marks).toEqual(expect.arrayContaining(['cm-html-b:a <b>b</b> c', 'cm-html-b:b']));
    expect(describe('<kbd>open only‸').marks).toEqual(['cm-html:<kbd>']);
    expect(describe('a <script>x</script>‸').marks).toEqual(expect.arrayContaining(['cm-html:<script>']));
  });

  it('<br> breaks the line; a picture from the workspace is drawn', () => {
    expect(describe('one<br>two‸').widgets).toEqual(['HtmlBreakWidget:<br>']);
    expect(describe('<img src="a.png" alt="A"> x‸', { resolveAsset: (h) => `cave-asset://w/${h}` }).widgets).toEqual(['ImageWidget:<img src="a.png" alt="A">']);
    expect(describe('<img src="https://t.example/p.gif"> x‸', { resolveAsset: () => null }).widgets).toEqual([]);
  });
});

/** The attributes the mark of the first HTML pair gets. */
function computeAttrs(doc: string, take: (a: Record<string, string>) => void): void {
  const view = new EditorView({ state: EditorState.create({ doc: `${doc}\n\nend`, selection: { anchor: doc.length + 4 }, extensions: [markdownSupport(), livePreview()] }), parent: document.body });
  const el = view.contentDOM.querySelector('.cm-html-span') as HTMLElement | null;
  const a: Record<string, string> = {};
  if (el?.getAttribute('style')) a.style = el.getAttribute('style')!;
  take(a);
  view.destroy();
}

suite('blocks of HTML in the editor', () => {
  const view = (doc: string, cursor = doc.length): EditorView =>
    new EditorView({
      state: EditorState.create({ doc, selection: { anchor: cursor }, extensions: [markdownSupport(), blockWidgets(), htmlDrawHost.of({})] }),
      parent: document.body,
    });

  it('a block of HTML is drawn when the cursor is elsewhere, and shows its text when the cursor is in it', () => {
    const doc = '<details>\n<summary>More</summary>\n\nHidden <b>text</b>\n</details>\n\nAfter';
    const v = view(doc);
    expect(v.dom.querySelector('.cm-raw-html details summary')?.textContent).toBe('More');
    v.dispatch({ selection: { anchor: 3 } });
    expect(v.dom.querySelector('.cm-raw-html')).toBeNull();
    v.destroy();
  });

  it('a block with something left out says so', () => {
    const v = view('<div onclick="alert(1)">hi<script>alert(2)</script></div>\n\nAfter');
    expect(v.dom.querySelector('.cm-raw-html .cm-raw-html-body')?.innerHTML).toBe('<div>hi</div>');
    expect(v.dom.querySelector('.cm-raw-html-note')?.textContent).toMatch(/event handlers.*<script>|<script>.*event handlers/);
    v.destroy();
  });
});
