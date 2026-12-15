import { diagramBlocks, type DiagramImage } from '@cave-notes/core-export';
import type { Controller } from '../controller';
import { chartImage } from './chart';
import { CHART_LANGS } from './chartSpec';
import { mermaidImage } from './mermaid';

/**
 * Every diagram and chart of a page drawn for an export, by its text (see `parseDoc`'s `diagrams`). One that cannot be drawn is
 * left out, so it is printed as its text.
 */
export async function exportDiagrams(ctl: Controller, markdown: string): Promise<Record<string, DiagramImage>> {
  const page = ctl.current.value?.path ?? null;
  const out: Record<string, DiagramImage> = {};
  for (const { lang, source } of diagramBlocks(markdown)) {
    const image = CHART_LANGS.includes(lang) ? await chartImage(ctl, source, page).catch(() => null) : await mermaidImage(source);
    if (image) out[source] = image;
  }
  return out;
}
