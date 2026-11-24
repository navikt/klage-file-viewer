import type { PdfDocumentObject, PdfEngine, Rect, SearchAllPagesResult } from '@embedpdf/models';
import { MatchFlag } from '@embedpdf/models';
import type { NormalizedRect } from '@/files/pdf/highlights/types';
import type { OcrWord } from '@/files/pdf/ocr/ocr-words';
import { findOcrMatches } from '@/files/pdf/search/ocr-search';
import type { PageHighlights, SearchMatch } from '@/files/pdf/search/types';

interface ComputeHighlightsResult {
  highlights: PageHighlights[];
  matches: SearchMatch[];
}

interface SearchablePdf {
  engine: PdfEngine;
  doc: PdfDocumentObject;
}

/** The searchable text of one file section. */
export interface SearchableSection {
  /** The PDF text, for PDF sections. */
  pdf: SearchablePdf | null;
  /** OCR words per page index. */
  ocrWords: ReadonlyMap<number, OcrWord[]>;
}

export interface SearchableDocument extends SearchableSection {
  /** The first global page number for this document (1-based). */
  pageNumberOffset: number;
}

/** One match's rects, as fractions of the page. */
type MatchRects = NormalizedRect[];

/** Matches closer than this (fraction of the page height) count as being on the same line when ordering. */
const SAME_LINE_TOLERANCE = 0.005;

/** Tolerance in PDF points for merging the rects of one match into one rect per line. */
const MERGE_TOLERANCE = 1;

// Searching all pages is slow, and searches re-run whenever OCR finds more words.
const pdfSearchCache = new WeakMap<PdfDocumentObject, Map<string, Promise<Map<number, MatchRects[]>>>>();

export const computeHighlights = async (
  query: string,
  documents: SearchableDocument[],
  caseSensitive: boolean,
): Promise<ComputeHighlightsResult> => {
  if (query.length === 0) {
    return { highlights: [], matches: [] };
  }

  const highlights: PageHighlights[] = [];
  const matches: SearchMatch[] = [];

  for (const document of documents) {
    const pdfMatches = document.pdf === null ? NO_MATCHES : await searchPdf(document.pdf, query, caseSensitive);
    const pageIndexes = [...new Set([...pdfMatches.keys(), ...document.ocrWords.keys()])].toSorted((a, b) => a - b);

    for (const pageIndex of pageIndexes) {
      const ocrWords = document.ocrWords.get(pageIndex);
      const pageMatches = [
        ...(pdfMatches.get(pageIndex) ?? []),
        ...(ocrWords === undefined ? [] : findOcrMatches(ocrWords, query, caseSensitive)),
      ].toSorted(compareMatches);

      if (pageMatches.length === 0) {
        continue;
      }

      const pageNumber = document.pageNumberOffset + pageIndex + 1;
      const firstMatchIndex = matches.length;

      highlights.push({
        pageNumber,
        highlights: pageMatches.flatMap((rects, index) =>
          rects.map((rect) => ({ ...rect, matchIndex: firstMatchIndex + index })),
        ),
      });

      for (const [index, [rect]] of pageMatches.entries()) {
        if (rect !== undefined) {
          matches.push({ pageNumber, matchIndex: firstMatchIndex + index, rect });
        }
      }
    }
  }

  return { highlights, matches };
};

const NO_MATCHES: ReadonlyMap<number, MatchRects[]> = new Map();

const searchPdf = (pdf: SearchablePdf, query: string, caseSensitive: boolean): Promise<Map<number, MatchRects[]>> => {
  const cache = pdfSearchCache.get(pdf.doc) ?? new Map<string, Promise<Map<number, MatchRects[]>>>();
  pdfSearchCache.set(pdf.doc, cache);

  const key = `${caseSensitive ? 'case' : 'nocase'}:${query}`;
  const cached = cache.get(key);

  if (cached !== undefined) {
    return cached;
  }

  const search = searchPdfPages(pdf, query, caseSensitive);
  cache.set(key, search);

  return search;
};

const searchPdfPages = async (
  { engine, doc }: SearchablePdf,
  query: string,
  caseSensitive: boolean,
): Promise<Map<number, MatchRects[]>> => {
  const flags = caseSensitive ? [MatchFlag.MatchCase] : [];
  const result = await engine
    .searchAllPages(doc, query, { flags })
    .toPromise()
    .catch((): SearchAllPagesResult | null => null);

  const matchesByPage = new Map<number, MatchRects[]>();

  for (const { pageIndex, rects } of result?.results ?? []) {
    const page = doc.pages[pageIndex];

    if (page === undefined) {
      continue;
    }

    const matchRects = mergeRects(rects.filter(hasArea)).map((rect) => ({
      x: rect.origin.x / page.size.width,
      y: rect.origin.y / page.size.height,
      width: rect.size.width / page.size.width,
      height: rect.size.height / page.size.height,
    }));

    if (matchRects.length > 0) {
      matchesByPage.set(pageIndex, [...(matchesByPage.get(pageIndex) ?? []), matchRects]);
    }
  }

  return matchesByPage;
};

/** Orders matches top to bottom, then left to right, so PDF text and OCR matches interleave in reading order. */
const compareMatches = (a: MatchRects, b: MatchRects): number => {
  const first = a[0];
  const second = b[0];

  if (first === undefined || second === undefined) {
    return 0;
  }

  const yDiff = first.y - second.y;

  return Math.abs(yDiff) > SAME_LINE_TOLERANCE ? yDiff : first.x - second.x;
};

const hasArea = (rect: Rect): boolean => rect.size.width > 0 && rect.size.height > 0;

/**
 * Merge horizontally adjacent rects on the same line into single wider rects.
 * The engine returns rects in device space (origin top-left, Y-down), often one per character.
 */
const mergeRects = (rects: Rect[]): Rect[] =>
  rects
    .toSorted((a, b) => {
      const yDiff = a.origin.y - b.origin.y;

      return Math.abs(yDiff) > MERGE_TOLERANCE ? yDiff : a.origin.x - b.origin.x;
    })
    .reduce<Rect[]>((merged, rect) => {
      const previous = merged.at(-1);

      if (previous === undefined || !isSameLineNeighbour(previous, rect)) {
        merged.push(rect);

        return merged;
      }

      const right = Math.max(previous.origin.x + previous.size.width, rect.origin.x + rect.size.width);
      merged[merged.length - 1] = {
        origin: previous.origin,
        size: { ...previous.size, width: right - previous.origin.x },
      };

      return merged;
    }, []);

const isSameLineNeighbour = (previous: Rect, rect: Rect): boolean =>
  Math.abs(rect.origin.y - previous.origin.y) <= MERGE_TOLERANCE &&
  Math.abs(rect.size.height - previous.size.height) <= MERGE_TOLERANCE &&
  rect.origin.x <= previous.origin.x + previous.size.width + MERGE_TOLERANCE;
