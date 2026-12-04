import type { ViewBlockApi, ViewBlockHandle } from '@cave-notes/editor';

/**
 * ```html blocks: HTML with its own CSS, and scripts, drawn in a sealed frame (see main/frames.ts for the rules it is
 * served with). The frame cannot reach the window, the app, the files or the network; it can only tell the window how
 * tall it is, and, when its scripts run, ask for the page's title and properties.
 *
 * A block's scripts run only when the person wrote the block in this app, or allowed it: a block that came by sync, from
 * a plugin or from another program is drawn without them, with a Run scripts button.
 */

/** What a frame needs from the app. */
export interface FrameHost {
  /** The workspace the page is in. */
  root(): string | null;
  /** The address of a sealed frame for this document (desktop); throws where there is none (Android: srcdoc instead). */
  frameUrl(req: { html: string; scripts: boolean; nonce: string }): Promise<string>;
  scriptsKnown(code: string): Promise<boolean>;
  allowScripts(code: string): Promise<void>;
  /** A picture's address as written, to one the frame may load (a workspace picture), or null. */
  assetUrl(href: string): string | null;
  /** The page the block is in, for `cave.page()`. */
  page(): { title: string | null; path: string | null; properties: Record<string, string> };
}

/** Whether a block's HTML has anything that would run. */
export function hasScripts(src: string): boolean {
  return /<script\b|<[^>]*\son[a-z]+\s*=|javascript:|<iframe\b|<object\b|<embed\b/i.test(src);
}

const nonceNow = (): string => {
  const b = new Uint8Array(18);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c]!);
};

/** The script that tells the window how tall the frame is, and gives the block's scripts `cave.page()`. */
function measureScript(id: string): string {
  return `(function(){var id=${JSON.stringify(id)};var last=-1;function post(){var b=document.body;if(!b)return;var h=Math.ceil(Math.max(b.scrollHeight,b.getBoundingClientRect().height));if(h!==last){last=h;parent.postMessage({caveFrame:id,height:h},'*')}}
document.addEventListener('DOMContentLoaded',function(){try{new ResizeObserver(post).observe(document.body)}catch(e){}});addEventListener('load',post);document.addEventListener('DOMContentLoaded',post);setTimeout(post,50);
var n=0;Object.defineProperty(window,'cave',{value:Object.freeze({page:function(){var k=id+':'+(++n);return new Promise(function(res,rej){function h(e){if(e.source===parent&&e.data&&e.data.caveReply===k){removeEventListener('message',h);e.data.error?rej(new Error(e.data.error)):res(e.data.page)}}addEventListener('message',h);parent.postMessage({caveFrame:id,ask:'page',k:k},'*')})}})});})();`;
}

/**
 * The document a frame shows: the window's measuring script and a few base styles (the page's colours and font), then the
 * block's own styles and HTML. Pictures are pointed at the workspace (others are left out); `<base>`, `<meta>` and
 * `<link>` are taken out (the frame's rules would refuse what they load anyway). Without scripts, scripts and event
 * handlers are taken out too, as well as being refused by the rules.
 */
export function frameDocument(src: string, o: { id: string; nonce: string; scripts: boolean; assetUrl: (href: string) => string | null; look: { color: string; font: string; size: string; scheme: string }; csp?: string }): string {
  const doc = new DOMParser().parseFromString(src, 'text/html');
  for (const el of Array.from(doc.querySelectorAll('base, meta, link'))) el.remove();
  if (!o.scripts) {
    for (const el of Array.from(doc.querySelectorAll('script, iframe, object, embed'))) el.remove();
    for (const el of Array.from(doc.querySelectorAll('*'))) for (const a of Array.from(el.attributes)) if (/^on/i.test(a.name)) el.removeAttribute(a.name);
  }
  for (const el of Array.from(doc.querySelectorAll('img[src], source[src], video[src], audio[src], video[poster]'))) {
    for (const attr of ['src', 'poster']) {
      const v = el.getAttribute(attr);
      if (v === null) continue;
      if (/^data:image\//i.test(v.trim())) continue;
      const u = o.assetUrl(v.trim());
      if (u) el.setAttribute(attr, u);
      else el.removeAttribute(attr);
    }
  }
  for (const el of Array.from(doc.querySelectorAll('[srcset]'))) el.removeAttribute('srcset');
  const css = (s: string): string => s.replace(/[<>{};]/g, '');
  const base = `:root{color-scheme:${css(o.look.scheme)}}html,body{margin:0;padding:0;background:transparent;color:${css(o.look.color)};font-family:${css(o.look.font)};font-size:${css(o.look.size)};overflow-wrap:anywhere}body{padding:1px 0}img,video{max-width:100%}`;
  const meta = o.csp ? `<meta http-equiv="Content-Security-Policy" content="${o.csp.replace(/"/g, '&quot;')}">` : '';
  return `<!doctype html><html><head><meta charset="utf-8">${meta}<script nonce="${o.nonce}">${measureScript(o.id)}</script><style>${base}</style>${doc.head.innerHTML}</head><body>${doc.body.innerHTML}</body></html>`;
}

/** The rules of a frame drawn from text in the window (Android: the window has no rules of its own to pass on to it). */
export function srcdocCsp(nonce: string, assetOrigin: string | null): string {
  const pics = ['data:', 'blob:', ...(assetOrigin ? [assetOrigin] : [])].join(' ');
  return `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src ${pics}; media-src ${pics}; font-src data:; form-action 'none'; base-uri 'none'`;
}

const MIN_HEIGHT = 24;
const MAX_HEIGHT = 20_000;
let frameCount = 0;

/** Draw an ```html block into `el`. */
export function mountHtmlFrame(el: HTMLElement, source: string, api: ViewBlockApi, host: FrameHost): ViewBlockHandle {
  el.classList.add('hf-block');
  let current = source;
  let allowed = false; // the person pressed Run scripts on this block, in this window
  let gone = false;
  let frame: HTMLIFrameElement | null = null;
  let id = '';
  const bar = document.createElement('div');
  bar.className = 'hf-bar';
  const box = document.createElement('div');
  box.className = 'hf-frame-box';
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'hf-edit';
  edit.textContent = 'Edit HTML';
  edit.addEventListener('mousedown', (e) => e.preventDefault());
  edit.addEventListener('click', () => api.edit());
  el.append(box, bar, edit);

  const onMessage = (e: MessageEvent): void => {
    if (!frame || e.source !== frame.contentWindow) return;
    const d = e.data as { caveFrame?: unknown; height?: unknown; ask?: unknown; k?: unknown } | null;
    if (!d || d.caveFrame !== id) return;
    if (typeof d.height === 'number' && Number.isFinite(d.height)) {
      frame.style.height = `${Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.round(d.height)))}px`;
    } else if (d.ask === 'page' && typeof d.k === 'string' && d.k.length < 100) {
      const ok = frame.dataset.scripts === 'on';
      frame.contentWindow?.postMessage(ok ? { caveReply: d.k, page: host.page() } : { caveReply: d.k, error: 'not allowed' }, '*');
    }
  };
  window.addEventListener('message', onMessage);

  const look = (): { color: string; font: string; size: string; scheme: string } => {
    const cs = getComputedStyle(el);
    return { color: cs.color, font: cs.fontFamily, size: cs.fontSize, scheme: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark' };
  };

  const draw = async (): Promise<void> => {
    const src = current;
    const scripted = hasScripts(src);
    const known = scripted && (allowed || (await host.scriptsKnown(src).catch(() => false)));
    if (gone || src !== current) return;
    const nonce = nonceNow();
    id = `f${++frameCount}`;
    const next = document.createElement('iframe');
    // no allow-same-origin: the frame has an origin of its own that matches nothing (see main/frames.ts)
    next.setAttribute('sandbox', 'allow-scripts');
    next.setAttribute('referrerpolicy', 'no-referrer');
    next.setAttribute('title', 'HTML block');
    next.className = 'hf-frame';
    next.style.height = `${MIN_HEIGHT}px`;
    let runs = known;
    try {
      const html = frameDocument(src, { id, nonce, scripts: known, assetUrl: (h) => host.assetUrl(h), look: look() });
      next.src = await host.frameUrl({ html, scripts: known, nonce });
    } catch {
      // no frames of their own here (Android): drawn from text, with its own rules, and never with the block's scripts
      runs = false;
      const first = host.assetUrl('x.png');
      const origin = first ? new URL(first, location.href).origin : null;
      next.srcdoc = frameDocument(src, { id, nonce, scripts: false, assetUrl: (h) => host.assetUrl(h), look: look(), csp: srcdocCsp(nonce, origin) });
      next.dataset.noScripts = '1';
    }
    if (gone || src !== current) return;
    next.dataset.scripts = runs ? 'on' : 'off';
    frame?.remove();
    frame = next;
    box.append(next);
    bar.replaceChildren();
    if (scripted && !runs) {
      const note = document.createElement('span');
      note.className = 'hf-note';
      if (next.dataset.noScripts) note.textContent = 'Scripts in HTML blocks run in the desktop app only.';
      else {
        note.textContent = 'Its scripts have not run: this block was written or changed outside this editor.';
        const run = document.createElement('button');
        run.type = 'button';
        run.className = 'hf-run';
        run.textContent = 'Run scripts';
        run.addEventListener('mousedown', (e) => e.preventDefault());
        run.addEventListener('click', () => {
          allowed = true;
          void host.allowScripts(src).catch(() => undefined);
          void draw();
        });
        bar.append(note, run);
        return;
      }
      bar.append(note);
    }
  };
  void draw();

  return {
    update: (next: string) => {
      if (next === current) return;
      current = next;
      allowed = false;
      void draw();
    },
    destroy: () => {
      gone = true;
      window.removeEventListener('message', onMessage);
      frame?.remove();
      el.replaceChildren();
    },
  };
}
