import { describe, expect, it } from 'bun:test';
import { selectionToHighlights } from '@/files/pdf/highlights/selection-to-highlights';
import type { ScreenPageGeometry, ScreenRun, ScreenRunGlyph } from '@/files/pdf/selection/types';

const ADVANCE = 10;
const LINE_HEIGHT = 20;

const run = (text: string, y: number, charStart: number, source: ScreenRun['source']): ScreenRun => {
  const glyphs: ScreenRunGlyph[] = [...text].map((char, i) => ({
    x: i * ADVANCE,
    y,
    width: ADVANCE,
    height: LINE_HEIGHT,
    flags: char === ' ' ? 1 : 0,
    tightX: undefined,
    tightY: undefined,
    tightWidth: undefined,
    tightHeight: undefined,
  }));

  return {
    rect: { x: 0, y, width: text.length * ADVANCE, height: LINE_HEIGHT },
    charStart,
    glyphs,
    fontSize: undefined,
    fontWeight: undefined,
    italic: undefined,
    fontName: undefined,
    source,
  };
};

// "Native\nScanned\nNative again" — the middle line was recognised by OCR.
const geo: ScreenPageGeometry = {
  runs: [run('Native', 0, 0, 'pdf'), run('Scanned', 40, 7, 'ocr'), run('Native again', 80, 15, 'pdf')],
  pageText: 'Native\nScanned\nNative again',
  pageWidth: 200,
  pageHeight: 200,
  pageRotation: 0,
};

const highlightsFor = (startCharIndex: number, endCharIndex: number) =>
  selectionToHighlights({ ranges: [{ pageIndex: 0, startCharIndex, endCharIndex }] }, new Map([[0, geo]])).map(
    ({ source, text, rects }) => ({ source, text, lines: rects.length }),
  );

describe('selectionToHighlights', () => {
  it('keeps a selection across native and OCR text as one mixed highlight', () => {
    expect(highlightsFor(3, 18)).toEqual([{ source: 'mixed', text: 'ive\nScanned\nNati', lines: 3 }]);
  });

  it('keeps a native-only selection as a PDF highlight', () => {
    expect(highlightsFor(1, 4)).toEqual([{ source: 'pdf', text: 'ativ', lines: 1 }]);
  });

  it('keeps an OCR-only selection as an OCR highlight', () => {
    expect(highlightsFor(8, 10)).toEqual([{ source: 'ocr', text: 'can', lines: 1 }]);
  });
});
