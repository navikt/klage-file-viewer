import type { NormalizedRect } from '@/files/pdf/highlights/types';

/** A search match rect, as fractions (0–1) of the unrotated page. */
export interface HighlightRect extends NormalizedRect {
  matchIndex: number;
}

export interface PageHighlights {
  pageNumber: number;
  highlights: HighlightRect[];
}

export interface SearchMatch {
  pageNumber: number;
  matchIndex: number;
  /** The first rect of the match, identifying it when results are recomputed. */
  rect: NormalizedRect;
}
