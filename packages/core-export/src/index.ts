export { DIAGRAM_LANGS, diagramBlocks, diagramKey, diagramSources, hasToc, parseDoc, plainText, type Block, type DiagramImage, type Inline, type ListItem, type ListKind, type TocEntry } from './doc';
export { renderHtml, styleCss } from './html';
export { renderDocx } from './docx';
export { renderOdt } from './odt';
export { BUILTIN_NAMED, BUILTIN_STYLES, PAGE_CM, cleanNamedStyles, cleanStyleSet, resolveNamed, hasHeaderFooter, headerFooterDiffers, hfText, hfTokens, type HeaderFooter, type HeaderFooterText, type HfToken, type NamedStyle, type StyleSet, type TextStyle, type Units } from './styles';
export { lengthToCm, lengthToPt, namedStylesFromYaml, parseStyleSetsYaml, stringifyStyleSets, unwrapStyleSets, unwrapStyleYaml, styleSetFromYaml, styleSetToYaml, type ParsedStyles } from './styleYaml';
import { type DiagramImage, hasToc, parseDoc } from './doc';
import { renderDocx } from './docx';
import { renderHtml } from './html';
import { renderOdt } from './odt';
import type { StyleSet } from './styles';

export type ExportFormat = 'docx' | 'odt' | 'pdf' | 'html';

/**
 * Whether a PDF of the page has to be cut into pages by the app (`paginate`) rather than by the printer: footnotes at the foot of
 * their page, and a table of contents with page numbers.
 */
export const needsPaging = (markdown: string, style: StyleSet): boolean => hasToc(markdown) || (!style.footnotes.endnotes && /\[\^[^\]\s]+\]/.test(markdown));

/** A page's Markdown as a document in `format` (pdf is made by the app from the html). */
export async function exportPage(markdown: string, format: 'docx' | 'odt' | 'html', style: StyleSet, title = '', diagrams?: Readonly<Record<string, DiagramImage>>): Promise<Uint8Array | string> {
  const blocks = parseDoc(markdown, diagrams ? { diagrams } : {});
  if (format === 'html') return renderHtml(blocks, style, { title });
  return format === 'docx' ? renderDocx(blocks, style, { title }) : renderOdt(blocks, style, { title });
}
export { editorCss, namedDecls, namedList } from './named';
export { SLIDE_KINDS, DEFAULT_RULES, buildSlides, chooseLayout, cleanRules, layoutName, ruleMatches, hasSlideBlocks, setSlideLayout, slideBlocks, splitSlides, withoutSlides, type LayoutRule, type Slide, type SlideBlockRange, type SlideMode, type SlideBackground, type SlideBlock, type SlideKind } from './slides';
export * from './slideImages';
export { BUILTIN_THEMES, DEFAULT_HEADINGS, DEFAULT_SPACING, SLIDE_PT, cleanTheme, headingEm, headingOf, slideLength, spacingOf, themeToYaml, themeWarnings, themesFromConfig, type HeadingLevel, type HeadingStyle, type Layout, type Region, type SlideLength, type SlideTheme, type TextSpacing } from './slideThemes';
export { gridCells, fitSize, themeHeadingFit, type HeadingFit, placeSlide, slideNotesHtml, renderSlidesHtml, slideCss, type PlacedSlide, type RenderOptions } from './slidesHtml';
export { paginate, sheetPrintCss, applyPageBreaks, pageMetrics, pagedCss, countWords, cmToPx } from './paginate';
export { cellDate, cellNumber, tableToCsv, tableToOds, tableToXlsx, typedCell, type Cell } from './tableExport';
