import { describe, expect, it } from 'bun:test';
import { getOcrStatus } from '@/files/pdf/ocr/ocr-status';

describe('getOcrStatus', () => {
  it('is loading until every page has finished, even when text is found', () => {
    expect(getOcrStatus({ recognizedPages: 1, failedPages: 1, pageCount: 3, hasWords: true })).toEqual({
      type: 'loading',
      finishedPages: 2,
      pageCount: 3,
    });
  });

  it('reports failed pages over found text', () => {
    expect(getOcrStatus({ recognizedPages: 2, failedPages: 1, pageCount: 3, hasWords: true })).toEqual({
      type: 'failed',
      failedPages: 1,
      pageCount: 3,
      hasWords: true,
    });
  });

  it('reports whether text was found once every page is recognised', () => {
    expect(getOcrStatus({ recognizedPages: 3, failedPages: 0, pageCount: 3, hasWords: true })).toEqual({
      type: 'found',
    });
    expect(getOcrStatus({ recognizedPages: 3, failedPages: 0, pageCount: 3, hasWords: false })).toEqual({
      type: 'not-found',
    });
  });
});
