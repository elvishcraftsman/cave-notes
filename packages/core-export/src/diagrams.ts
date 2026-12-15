import type { DiagramImage } from './doc';
import { PAGE_CM, type StyleSet } from './styles';

/** Base64 as bytes, in Node and in a browser. */
export const fromBase64 = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

/** A diagram's size in CSS pixels, made smaller to fit between the margins and within most of a page's height. */
export function fitDiagram(image: DiagramImage, style: StyleSet): { width: number; height: number } {
  const [w, h] = PAGE_CM[style.page.size];
  const px = (cm: number): number => (cm / 2.54) * 96;
  const k = Math.min(1, px(w - 2 * style.page.marginCm) / image.width, (0.85 * px(h - 2 * style.page.marginCm)) / image.height);
  return { width: Math.max(1, Math.round(image.width * k)), height: Math.max(1, Math.round(image.height * k)) };
}

/** What a picture of it is called. */
export const diagramName = (lang: string): string => (/^vega/i.test(lang) ? 'chart' : `${lang} diagram`);
