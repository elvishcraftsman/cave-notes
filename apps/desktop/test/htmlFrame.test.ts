// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { frameDocument, hasScripts, srcdocCsp } from '../src/renderer/views/htmlFrame';

const look = { color: 'rgb(1, 2, 3)', font: 'Cantarell', size: '16px', scheme: 'dark' };
const doc = (src: string, scripts = false, assetUrl = (h: string): string | null => (h.startsWith('pics/') ? `cave-asset://w/${h}` : null)): Document =>
  new DOMParser().parseFromString(frameDocument(src, { id: 'f1', nonce: 'NONCE', scripts, assetUrl, look }), 'text/html');

describe('the document of a frame', () => {
  it('keeps the block’s own styles and HTML, after the measuring script and the page’s look', () => {
    const d = doc('<style>p { color: red }</style><p>hi</p>');
    expect(d.querySelector('script')?.getAttribute('nonce')).toBe('NONCE');
    expect(d.querySelectorAll('style')[1]?.textContent).toBe('p { color: red }');
    expect(d.body.innerHTML).toBe('<p>hi</p>');
    expect(d.querySelector('style')?.textContent).toContain('rgb(1, 2, 3)');
  });

  it('without its scripts allowed: no script, no handler, no frame', () => {
    const d = doc('<p onclick="x()">a</p><script>evil()</script><iframe src="x"></iframe><img src="pics/a.png" onerror="y()">');
    expect(d.querySelectorAll('script').length).toBe(1); // the measuring script only
    expect(d.body.innerHTML).not.toMatch(/onclick|onerror|evil|iframe/);
  });

  it('with them allowed, they stay', () => {
    expect(doc('<script>mine()</script>', true).querySelectorAll('script').length).toBe(2);
  });

  it('pictures point at the workspace; others are left out; <base>, <meta> and <link> are taken out', () => {
    const d = doc('<base href="https://evil.example/"><meta http-equiv="refresh" content="0;url=https://evil.example"><link rel="stylesheet" href="https://evil.example/x.css"><img src="pics/a.png"><img src="https://evil.example/t.gif"><img src="x.png" srcset="https://evil.example/2x.png 2x">');
    expect(d.querySelectorAll('base, link').length).toBe(0);
    expect([...d.querySelectorAll('meta')].every((m) => m.getAttribute('charset'))).toBe(true);
    const imgs = [...d.querySelectorAll('img')];
    expect(imgs[0]!.getAttribute('src')).toBe('cave-asset://w/pics/a.png');
    expect(imgs[1]!.hasAttribute('src')).toBe(false);
    expect(imgs[2]!.hasAttribute('srcset')).toBe(false);
  });

  it('the page’s look cannot be used to break out of its style element', () => {
    const html = frameDocument('<p>x</p>', { id: 'f1', nonce: 'N', scripts: false, assetUrl: () => null, look: { ...look, font: 'x</style><script>evil()</script>' } });
    expect(html).not.toContain('</style><script>evil');
  });

  it('tells a block with scripts from one without', () => {
    for (const s of ['<script>x</script>', '<p onclick="x">', '<a href="javascript:x">', '<iframe src=x>']) expect(hasScripts(s), s).toBe(true);
    for (const s of ['<p>plain</p>', '<style>p{}</style>', 'the word onion = good']) expect(hasScripts(s), s).toBe(false);
  });

  it('a frame drawn from text (Android) carries its own rules: only the measuring script, pictures from the files only', () => {
    const c = srcdocCsp('NONCE', 'https://localhost');
    expect(c).toContain("script-src 'nonce-NONCE'");
    expect(c).toContain('img-src data: blob: https://localhost');
    expect(c).not.toContain('unsafe-inline\' \'unsafe-eval');
    const html = frameDocument('<script>x()</script>', { id: 'f', nonce: 'NONCE', scripts: false, assetUrl: () => null, look, csp: c });
    expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<script'));
  });
});
