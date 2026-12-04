import crypto from 'node:crypto';

/**
 * The sealed frames that ```html blocks are drawn in (see renderer/views/HtmlFrame.tsx).
 *
 * The window cannot draw them itself: a frame made from text in the window (`srcdoc`) takes on the window's own rules,
 * which let no inline script run, and the frame's measuring script (and, once allowed, the block's own scripts) must. So
 * the window hands the frame's text to the main process, and gets back a `cave-frame://f/<token>` address that serves it
 * with rules of its own:
 *
 * - the frame is put in a sandbox by the window, without `allow-same-origin`: it has an origin of its own that matches
 *   nothing, so it cannot reach the window, the app's bridge, the app's storage or another frame;
 * - its rules (Content-Security-Policy, sent with it here) let it load nothing from anywhere but workspace pictures and
 *   `data:`, send nothing anywhere, post no form, and run either only the measuring script (a block whose scripts have not
 *   been allowed) or its own inline scripts too;
 * - every frame has an address of its own (`cave-frame://<token>/`), none of them the app's: Chromium runs each in a process
 *   of its own, so a block that never stops running slows neither the editor nor the other blocks, and its process ends
 *   when its page is closed;
 * - a frame may not go to any other address (see subframeNavigationAllowed): a block cannot send the page's text away by
 *   loading `https://…?text=…`.
 */

export const FRAME_SCHEME = 'cave-frame';
const MAX_FRAMES = 400;
const MAX_BYTES = 4 * 1024 * 1024;

export interface FrameRequest {
  /** the whole document the frame shows */
  html: string;
  /** the block's own scripts may run (else only the script with `nonce`) */
  scripts: boolean;
  /** the nonce of the window's measuring script */
  nonce: string;
}

/** The rules a frame's document is served with. */
export function frameCsp(o: { scripts: boolean; nonce: string }): string {
  const nonce = /^[A-Za-z0-9+/=_-]{16,128}$/.test(o.nonce) ? o.nonce : 'x';
  return [
    "default-src 'none'",
    o.scripts ? "script-src 'unsafe-inline' 'unsafe-eval'" : `script-src 'nonce-${nonce}'`,
    "style-src 'unsafe-inline'",
    'img-src data: blob: cave-asset:',
    'media-src data: blob: cave-asset:',
    'font-src data:',
    "connect-src 'none'",
    "worker-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join('; ');
}

export class FrameStore {
  private readonly docs = new Map<string, { html: string; csp: string }>();

  /** Keep a frame's document; its address. */
  add(r: FrameRequest): string {
    if (typeof r?.html !== 'string' || typeof r.nonce !== 'string') throw new Error('not a frame');
    if (r.html.length > MAX_BYTES) throw new Error('This block is too big to draw.');
    // lower-case hex: the token is the address's host, which the browser lower-cases
    const token = crypto.randomBytes(16).toString('hex');
    this.docs.set(token, { html: r.html, csp: frameCsp({ scripts: r.scripts === true, nonce: r.nonce }) });
    while (this.docs.size > MAX_FRAMES) this.docs.delete(this.docs.keys().next().value!);
    return `${FRAME_SCHEME}://${token}/`;
  }

  /** The answer to a request for `cave-frame://…`. */
  respond(url: string): Response {
    let token = '';
    try {
      const u = new URL(url);
      if (u.pathname === '/') token = u.host;
    } catch {
      /* not an address */
    }
    const doc = this.docs.get(token);
    if (!doc) return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain' } });
    return new Response(doc.html, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': doc.csp,
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-store',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), usb=(), serial=(), hid=(), clipboard-read=(), payment=(), display-capture=()',
      },
    });
  }

  get size(): number {
    return this.docs.size;
  }
}

/**
 * Whether a frame inside the window may go to this address. The window itself is handled by will-navigate. A frame
 * drawn for a block (or the window's own previews, which are `about:srcdoc`) may load its own address and nothing else.
 */
export function subframeNavigationAllowed(url: string): boolean {
  if (url === 'about:blank' || url === 'about:srcdoc') return true;
  return /^cave-frame:\/\/[0-9a-f]{32}\/$/.test(url);
}
