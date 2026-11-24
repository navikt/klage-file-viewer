import { normalizeRect } from '@/files/pdf/highlights/highlight-list';
import type { HighlightSource, NewHighlight } from '@/files/pdf/highlights/types';
import { reflowSelection } from '@/files/pdf/selection/copy/reflow';
import { buildSelectionRects } from '@/files/pdf/selection/selection-rects';
import type { PageSelectionRange, ScreenPageGeometry, TextSelection } from '@/files/pdf/selection/types';

/**
 * Convert a text selection into marker highlights, with the same line rects the
 * selection overlay draws, normalized to the page.
 *
 * Each page gets one highlight, marked `mixed` when it spans both the page's
 * own text and its OCR text.
 */
export const selectionToHighlights = (
  selection: TextSelection,
  geometryRegistry: Map<number, ScreenPageGeometry>,
): NewHighlight[] =>
  selection.ranges.flatMap((range) => {
    const geo = geometryRegistry.get(range.pageIndex);

    if (geo === undefined) {
      return [];
    }

    const highlight = toHighlight(geo, range);

    return highlight === null ? [] : [highlight];
  });

const toHighlight = (geo: ScreenPageGeometry, range: PageSelectionRange): NewHighlight | null => {
  const { pageWidth, pageHeight, pageText } = geo;

  if (pageWidth === undefined || pageHeight === undefined || pageWidth <= 0 || pageHeight <= 0) {
    return null;
  }

  const text = pageText?.slice(range.startCharIndex, range.endCharIndex + 1) ?? '';

  // Highlighting nothing but whitespace is never intended.
  if (pageText !== undefined && text.trim().length === 0) {
    return null;
  }

  const rects = buildSelectionRects(geo, range).map((rect) => normalizeRect(rect, pageWidth, pageHeight));
  const source = getRangeSource(geo, range);

  if (rects.length === 0 || source === null) {
    return null;
  }

  const highlight: NewHighlight = { pageIndex: range.pageIndex, source, rects, text };

  // Copying from the highlight list can't reflow later: the page may not be loaded.
  return pageText === undefined ? highlight : { ...highlight, blocks: reflowSelection(text, geo, range) };
};

/** The source shared by every run the range touches, `mixed` when they differ, or `null` when it touches none. */
const getRangeSource = (geo: ScreenPageGeometry, range: PageSelectionRange): HighlightSource | null => {
  const sources = new Set(
    geo.runs
      .filter(
        (run) => run.charStart <= range.endCharIndex && run.charStart + run.glyphs.length - 1 >= range.startCharIndex,
      )
      .map((run) => run.source),
  );

  const [first] = sources;

  if (first === undefined) {
    return null;
  }

  return sources.size === 1 ? first : 'mixed';
};
