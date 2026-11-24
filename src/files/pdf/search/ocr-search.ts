import { roundRect } from '@/files/pdf/highlights/highlight-list';
import type { NormalizedRect } from '@/files/pdf/highlights/types';
import type { OcrWord } from '@/files/pdf/ocr/ocr-words';
import { buildOcrPageGeometry } from '@/files/pdf/selection/ocr-geometry';
import { buildSelectionRects } from '@/files/pdf/selection/selection-rects';
import { expandToClusters } from '@/files/pdf/selection/text-boundaries';

const REGEXP_SPECIAL_CHARACTERS = /[.*+?^${}()|[\]\\]/g;

/**
 * Find the query in a page's OCR words, using the same text and geometry as text selection.
 * Line breaks match spaces, so phrases match across lines.
 * Returns the rects of each match as fractions of the page, the same rects selecting the match would give.
 */
export const findOcrMatches = (words: OcrWord[], query: string, caseSensitive: boolean): NormalizedRect[][] => {
  if (query.length === 0) {
    return [];
  }

  // Built at 1 × 1, so the geometry is in fractions of the page.
  const geometry = buildOcrPageGeometry(words, 1, 1);
  const text = (geometry.pageText ?? '').replaceAll('\n', ' ');
  const pattern = new RegExp(
    (caseSensitive ? query : query.toLowerCase()).replace(REGEXP_SPECIAL_CHARACTERS, '\\$&'),
    'g',
  );

  return Array.from((caseSensitive ? text : toLowerCase(text)).matchAll(pattern)).flatMap((match) => {
    const range = { pageIndex: 0, startCharIndex: match.index, endCharIndex: match.index + match[0].length - 1 };
    const rects = buildSelectionRects(geometry, expandToClusters(geometry, range)).map(roundRect);

    return rects.length === 0 ? [] : [rects];
  });
};

/** Lowercases text, unless that changes its length, since char indices must keep matching the geometry. */
const toLowerCase = (text: string): string => {
  const lower = text.toLowerCase();

  return lower.length === text.length ? lower : text;
};
