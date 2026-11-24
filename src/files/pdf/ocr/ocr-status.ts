/** How far text recognition (OCR) has come in a document. */
export type OcrStatus =
  | { type: 'loading'; finishedPages: number; pageCount: number }
  | { type: 'found' }
  | { type: 'not-found' }
  | { type: 'disabled' }
  /** Recognition failed on some pages. Text found on the other pages is still shown. */
  | { type: 'failed'; failedPages: number; pageCount: number; hasWords: boolean };

export interface OcrProgress {
  recognizedPages: number;
  failedPages: number;
  pageCount: number;
  hasWords: boolean;
}

export const getOcrStatus = ({ recognizedPages, failedPages, pageCount, hasWords }: OcrProgress): OcrStatus => {
  const finishedPages = recognizedPages + failedPages;

  if (finishedPages < pageCount) {
    return { type: 'loading', finishedPages, pageCount };
  }

  if (failedPages > 0) {
    return { type: 'failed', failedPages, pageCount, hasWords };
  }

  return hasWords ? { type: 'found' } : { type: 'not-found' };
};
