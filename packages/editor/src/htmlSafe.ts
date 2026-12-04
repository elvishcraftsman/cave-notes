/**
 * HTML written in a page, drawn in the editor itself (not in a frame): only a fixed list of tags and attributes, and a few
 * CSS properties, rebuilt element by element into new nodes. Nothing the page wrote is ever put into the window as HTML
 * text, so there is no way for a trick of the HTML parser to bring back what was taken out. Scripts, event handlers,
 * forms, frames, links to code and CSS that could load anything or cover the app's own controls never come through.
 *
 * Anything that needs more (its own CSS, scripts) goes in an ```html block, which is drawn in a sealed frame instead.
 */

/** Tags drawn in a line of text: `<kbd>Ctrl</kbd>`, `<sup>2</sup>`, `<span style="color: teal">`. */
export const INLINE_TAGS = new Set(['b', 'strong', 'i', 'em', 'u', 's', 'del', 'ins', 'mark', 'small', 'sub', 'sup', 'kbd', 'abbr', 'q', 'cite', 'code', 'span', 'var', 'samp', 'dfn', 'time', 'bdi', 'bdo', 'font']);
/** Tags with no closing tag. */
export const EMPTY_TAGS = new Set(['br', 'wbr', 'img', 'hr']);
/** Tags drawn as blocks, in a block of HTML of its own. */
const BLOCK_TAGS = new Set([
  'div', 'p', 'center', 'details', 'summary', 'blockquote', 'pre', 'figure', 'figcaption', 'section', 'article', 'aside', 'header', 'footer',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'table', 'caption', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'a', 'ruby', 'rt', 'rp',
]);
/** Tags whose content goes with them: not shown at all. */
const DROP_WITH_CONTENT = new Set(['script', 'style', 'template', 'noscript', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'svg', 'math', 'title', 'head', 'meta', 'link', 'base', 'textarea', 'select', 'option', 'button', 'input', 'form', 'canvas', 'video', 'audio', 'source', 'track', 'portal', 'dialog']);

export const ALLOWED_TAGS = new Set([...INLINE_TAGS, ...EMPTY_TAGS, ...BLOCK_TAGS]);

const GLOBAL_ATTRS = new Set(['title', 'lang', 'dir', 'style', 'align']);
const TAG_ATTRS: Record<string, Set<string>> = {
  img: new Set(['src', 'alt', 'width', 'height']),
  a: new Set(['href']),
  td: new Set(['colspan', 'rowspan', 'valign']),
  th: new Set(['colspan', 'rowspan', 'valign', 'scope']),
  col: new Set(['span', 'width']),
  colgroup: new Set(['span']),
  ol: new Set(['start', 'type', 'reversed']),
  li: new Set(['value']),
  details: new Set(['open']),
  abbr: new Set(['title']),
  time: new Set(['datetime']),
  font: new Set(['color', 'size', 'face']),
  table: new Set(['width']),
};

/**
 * CSS properties a page may set on its HTML. Nothing that places an element elsewhere (`position`, `transform`, negative
 * margins) or sizes it past the page, so drawn HTML can never sit on top of the app's buttons or dialogs; nothing that
 * loads anything (`url(…)` is refused in every value).
 */
const STYLE_PROPS = new Set([
  'color', 'background-color', 'font-weight', 'font-style', 'font-variant', 'font-size', 'font-family', 'text-decoration', 'text-decoration-color',
  'text-decoration-style', 'text-decoration-line', 'text-align', 'text-transform', 'text-indent', 'letter-spacing', 'word-spacing', 'line-height',
  'white-space', 'vertical-align', 'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin', 'margin-top',
  'margin-right', 'margin-bottom', 'margin-left', 'border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-color',
  'border-style', 'border-width', 'border-radius', 'border-collapse', 'width', 'max-width', 'min-width', 'opacity', 'list-style-type',
  'display', 'float', 'clear',
]);
const DISPLAY_VALUES = new Set(['block', 'inline', 'inline-block', 'none', 'flex', 'grid', 'table', 'table-cell', 'table-row', 'list-item']);

/** The style a page wrote, cut down to what may be drawn ('' when nothing is left). */
export function safeStyle(style: string): string {
  const out: string[] = [];
  for (const decl of style.split(';')) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    const prop = decl.slice(0, i).trim().toLowerCase();
    let value = decl.slice(i + 1).trim().replace(/\s*!important\s*$/i, '');
    if (!STYLE_PROPS.has(prop) || value === '' || value.length > 200) continue;
    // only plain values: words, numbers with units, colours, commas and simple functions such as rgb(); never a loader,
    // an escape, a comment, or a value made from somewhere else
    if (!/^[\w\s#%.,'"()+\-/]*$/.test(value) || /url\s*\(|image|expression|attr\s*\(|var\s*\(|env\s*\(|\\|\/\*/i.test(value)) continue;
    if (prop.startsWith('margin') && /-\s*\d/.test(value)) continue;
    if (prop === 'display' && !DISPLAY_VALUES.has(value.toLowerCase())) continue;
    if (prop === 'font-size') {
      const m = /^(\d+(?:\.\d+)?)(px|pt|em|rem|%)$/.exec(value);
      if (!m && !/^(?:xx-small|x-small|small|medium|large|x-large|xx-large|smaller|larger)$/.test(value)) continue;
      const n = m ? Number(m[1]) : 0;
      if (m && (m[2] === 'px' ? n > 72 : m[2] === 'pt' ? n > 54 : m[2] === '%' ? n > 400 : n > 4)) value = m[2] === '%' ? '400%' : m[2] === 'px' ? '72px' : m[2] === 'pt' ? '54pt' : '4em';
    }
    if (/^(?:width|min-width|max-width)$/.test(prop) && !/^(\d+(?:\.\d+)?(px|em|rem|%|ch)|auto|fit-content|max-content|min-content)$/.test(value)) continue;
    out.push(`${prop}: ${value}`);
  }
  return out.join('; ');
}

/** A link a page may draw: to the web, an email address, or a place in the page; never `javascript:` or `data:`. */
export function safeHref(href: string): string | null {
  const h = href.trim();
  if (/^#[\w\-.:%]*$/.test(h)) return h;
  try {
    const u = new URL(h);
    return ['http:', 'https:', 'mailto:'].includes(u.protocol) ? u.toString() : null;
  } catch {
    return null;
  }
}

export interface SafeHtmlOptions {
  /** A picture's address as written (`pics/a.png`) to the address the window can load, or null to leave it out. */
  resolveAsset?: (src: string) => string | null;
  /** Open a link (the editor's own link handling); without it, links are drawn as text. */
  openLink?: (href: string) => void;
}

export interface SafeHtml {
  fragment: DocumentFragment;
  /** What was left out (tags, attributes, styles), for a short note under the block. Empty when all of it is drawn. */
  dropped: string[];
}

/** HTML text, rebuilt into new nodes with only what may be drawn. Parsed in a document of its own, where nothing runs or loads. */
export function safeHtml(html: string, o: SafeHtmlOptions = {}): SafeHtml {
  const parsed = new DOMParser().parseFromString(`<!doctype html><body>${html}`, 'text/html');
  const dropped = new Set<string>();
  const fragment = document.createDocumentFragment();
  copyChildren(parsed.body, fragment, o, dropped, 0);
  return { fragment, dropped: [...dropped] };
}

const MAX_DEPTH = 40;

function copyChildren(from: Node, to: Node, o: SafeHtmlOptions, dropped: Set<string>, depth: number): void {
  for (const n of Array.from(from.childNodes)) {
    if (n.nodeType === 3) to.appendChild(document.createTextNode(n.nodeValue ?? ''));
    else if (n.nodeType === 1) copyElement(n as Element, to, o, dropped, depth);
    // comments, processing instructions and the like are not shown
  }
}

function copyElement(el: Element, to: Node, o: SafeHtmlOptions, dropped: Set<string>, depth: number): void {
  const tag = el.localName.toLowerCase();
  if (depth > MAX_DEPTH) {
    dropped.add('very deep nesting');
    return;
  }
  if (DROP_WITH_CONTENT.has(tag)) {
    dropped.add(`<${tag}>`);
    return;
  }
  if (!ALLOWED_TAGS.has(tag)) {
    // an unknown tag: its text still shows
    dropped.add(`<${tag}>`);
    copyChildren(el, to, o, dropped, depth + 1);
    return;
  }
  const outTag = tag === 'center' ? 'div' : tag === 'font' ? 'span' : tag === 'a' && !o.openLink ? 'span' : tag;
  const out = document.createElement(outTag);
  const allowed = TAG_ATTRS[tag];
  const styles: string[] = [];
  if (tag === 'center') styles.push('text-align: center');
  for (const a of Array.from(el.attributes)) {
    const name = a.name.toLowerCase();
    if (!GLOBAL_ATTRS.has(name) && !allowed?.has(name)) {
      dropped.add(name.startsWith('on') ? 'event handlers' : `${name}=`);
      continue;
    }
    const v = a.value;
    switch (name) {
      case 'style': {
        const s = safeStyle(v);
        if (s !== v.trim().replace(/;\s*$/, '')) dropped.add('some styles');
        if (s) styles.push(s);
        break;
      }
      case 'align':
        if (/^(left|right|center|justify)$/i.test(v)) styles.push(`text-align: ${v.toLowerCase()}`);
        break;
      case 'valign':
        if (/^(top|middle|bottom|baseline)$/i.test(v)) styles.push(`vertical-align: ${v.toLowerCase()}`);
        break;
      case 'color':
        if (/^#?[\w]{1,20}$/.test(v)) styles.push(`color: ${v}`);
        break;
      case 'face':
        if (/^[\w\s,'"-]{1,80}$/.test(v)) styles.push(`font-family: ${v}`);
        break;
      case 'size':
        if (tag === 'font' && /^[1-7]$/.test(v)) styles.push(`font-size: ${['x-small', 'small', 'medium', 'large', 'x-large', 'xx-large', 'xx-large'][Number(v) - 1]}`);
        break;
      case 'href': {
        const h = safeHref(v);
        if (!h) dropped.add('a link that is not to the web');
        else if (outTag === 'a') {
          out.setAttribute('href', h);
          out.setAttribute('rel', 'noopener noreferrer');
          out.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            o.openLink?.(h);
          });
        }
        break;
      }
      case 'src': {
        const s = /^\s*(?:javascript|vbscript|data:text)/i.test(v) ? null : (o.resolveAsset?.(v.trim()) ?? null);
        if (s) out.setAttribute('src', s);
        else dropped.add('a picture that is not in the workspace');
        break;
      }
      case 'width':
      case 'height':
      case 'colspan':
      case 'rowspan':
      case 'span':
      case 'start':
      case 'value':
        if (/^\d{1,4}%?$/.test(v)) out.setAttribute(name, v);
        break;
      case 'dir':
        if (/^(ltr|rtl|auto)$/i.test(v)) out.setAttribute(name, v);
        break;
      case 'type':
        if (/^[1aAiI]$/.test(v)) out.setAttribute(name, v);
        break;
      case 'open':
      case 'reversed':
        out.setAttribute(name, '');
        break;
      default:
        // title, lang, alt, scope, datetime: plain text
        out.setAttribute(name, v.slice(0, 500));
    }
  }
  if (styles.length) out.setAttribute('style', styles.join('; '));
  if (tag === 'img') {
    if (!out.getAttribute('src')) {
      const alt = el.getAttribute('alt');
      if (alt) to.appendChild(document.createTextNode(`🖼 ${alt}`));
      return;
    }
    out.setAttribute('draggable', 'false');
    out.setAttribute('loading', 'lazy');
    out.classList.add('cm-html-img');
  }
  copyChildren(el, out, o, dropped, depth + 1);
  to.appendChild(out);
}

/** Read a single tag as written (`<span style="…">`, `</kbd>`, `<br/>`): its name, whether it closes, and its attributes. */
export function parseTag(text: string): { name: string; closing: boolean; selfClosing: boolean; attrs: Record<string, string> } | null {
  const m = /^<(\/?)([A-Za-z][\w-]*)([^>]*?)(\/?)>$/s.exec(text.trim());
  if (!m) return null;
  const attrs: Record<string, string> = {};
  for (const a of m[3]!.matchAll(/([^\s"'=<>`/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    attrs[a[1]!.toLowerCase()] = decodeEntities(a[2] ?? a[3] ?? a[4] ?? '');
  }
  return { name: m[2]!.toLowerCase(), closing: m[1] === '/', selfClosing: m[4] === '/', attrs };
}

function decodeEntities(s: string): string {
  return s.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (all, e: string) => {
    const k = e.toLowerCase();
    if (k.startsWith('#x')) return String.fromCodePoint(Math.min(parseInt(k.slice(2), 16), 0x10ffff));
    if (k.startsWith('#')) return String.fromCodePoint(Math.min(parseInt(k.slice(1), 10), 0x10ffff));
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[k] ?? all;
  });
}

/** The style and title an inline tag gives its text in the editor (the same limits as above). */
export function inlineAttributes(tag: string, attrs: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  const styles: string[] = [];
  if (attrs.style) {
    const s = safeStyle(attrs.style);
    if (s) styles.push(s);
  }
  if (tag === 'font') {
    if (attrs.color && /^#?[\w]{1,20}$/.test(attrs.color)) styles.push(`color: ${attrs.color}`);
    if (attrs.face && /^[\w\s,'"-]{1,80}$/.test(attrs.face)) styles.push(`font-family: ${attrs.face}`);
  }
  // in a line of text an element is never taken out of the line
  const st = styles.join('; ').replace(/(?:^|;\s*)(?:display|float|clear|width|max-width|min-width)\s*:[^;]*/g, '').replace(/^;\s*/, '');
  if (st) out.style = st;
  if (attrs.title) out.title = attrs.title.slice(0, 500);
  if (attrs.lang && /^[\w-]{1,20}$/.test(attrs.lang)) out.lang = attrs.lang;
  if (attrs.dir && /^(ltr|rtl|auto)$/i.test(attrs.dir)) out.dir = attrs.dir;
  return out;
}
