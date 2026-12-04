import { describe, expect, it } from 'vitest';
import { FrameStore, frameCsp, subframeNavigationAllowed } from '../src/main/frames';

describe('the sealed frames of ```html blocks: what they are served with', () => {
  it('each frame gets an address of its own, which serves its document once asked for', async () => {
    const s = new FrameStore();
    const a = s.add({ html: '<p>a</p>', scripts: false, nonce: 'abcdefghijklmnop' });
    const b = s.add({ html: '<p>b</p>', scripts: false, nonce: 'abcdefghijklmnop' });
    expect(a).toMatch(/^cave-frame:\/\/[0-9a-f]{32}\/$/);
    expect(new URL(a).host).not.toBe(new URL(b).host);
    expect(await s.respond(a).text()).toBe('<p>a</p>');
    expect(s.respond('cave-frame://0000/').status).toBe(404);
    expect(s.respond(`${a}x`).status).toBe(404);
    expect(s.respond('not a url').status).toBe(404);
  });

  it('without its scripts allowed, only the measuring script (by its nonce) may run; with them, inline scripts too', () => {
    const off = frameCsp({ scripts: false, nonce: 'abcdefghijklmnop' });
    expect(off).toContain("script-src 'nonce-abcdefghijklmnop'");
    expect(off).not.toContain('unsafe-inline\' \'unsafe-eval');
    const on = frameCsp({ scripts: true, nonce: 'abcdefghijklmnop' });
    expect(on).toContain("script-src 'unsafe-inline' 'unsafe-eval'");
  });

  it('nothing loads from anywhere but workspace pictures and data:, nothing is sent, no form is posted', () => {
    for (const scripts of [false, true]) {
      const c = frameCsp({ scripts, nonce: 'abcdefghijklmnop' });
      expect(c).toMatch(/^default-src 'none'/);
      for (const d of ["connect-src 'none'", "form-action 'none'", "base-uri 'none'", "frame-src 'none'", "object-src 'none'", "worker-src 'none'"]) expect(c).toContain(d);
      expect(c).not.toMatch(/https?:|\*/);
    }
  });

  it('a nonce that could break out of the rules is not used', () => {
    expect(frameCsp({ scripts: false, nonce: "x'; script-src *; '" })).toContain("'nonce-x'");
  });

  it('the document is served with its rules, and as HTML only', async () => {
    const s = new FrameStore();
    const r = s.respond(s.add({ html: 'x', scripts: true, nonce: 'abcdefghijklmnop' }));
    expect(r.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(r.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('a frame may go to its own address and nowhere else', () => {
    expect(subframeNavigationAllowed('cave-frame://0123456789abcdef0123456789abcdef/')).toBe(true);
    expect(subframeNavigationAllowed('about:srcdoc')).toBe(true);
    for (const u of ['https://example.com/?text=secret', 'file:///etc/passwd', 'cave-frame://0123456789abcdef0123456789abcdef/x', 'cave-asset://w/a.png', 'data:text/html,x', 'javascript:alert(1)', 'about:blank#x']) expect(subframeNavigationAllowed(u), u).toBe(false);
  });

  it('too big a document, or something that is not a frame, is refused; old frames are let go', () => {
    const s = new FrameStore();
    expect(() => s.add({ html: 'x'.repeat(5 * 1024 * 1024), scripts: false, nonce: 'abcdefghijklmnop' })).toThrow();
    expect(() => s.add(null as never)).toThrow();
    for (let i = 0; i < 450; i++) s.add({ html: String(i), scripts: false, nonce: 'abcdefghijklmnop' });
    expect(s.size).toBe(400);
  });
});

describe('allowed html blocks', () => {
  it('are forgotten with the other approvals', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const { Approvals } = await import('../src/main/automation-shell');
    const { htmlScriptKey } = await import('../src/main/permissions');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'appr-'));
    const a = new Approvals(path.join(dir, 'a.json'));
    a.remember(htmlScriptKey('/ws', '<script>x</script>'));
    expect(a.isKnown(htmlScriptKey('/ws', '<script>x</script>\n'))).toBe(true);
    expect(a.isKnown(htmlScriptKey('/other', '<script>x</script>'))).toBe(false);
    a.clear();
    expect(a.isKnown(htmlScriptKey('/ws', '<script>x</script>'))).toBe(false);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
