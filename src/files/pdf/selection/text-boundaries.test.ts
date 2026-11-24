import { describe, expect, it } from 'bun:test';
import type { OcrChar } from '@/files/pdf/ocr/ocr-chars';
import type { OcrWord } from '@/files/pdf/ocr/ocr-words';
import { buildOcrPageGeometry } from '@/files/pdf/selection/ocr-geometry';
import { expandToClusters, expandToWordBoundary } from '@/files/pdf/selection/text-boundaries';

const CHAR_WIDTH = 0.02;

const word = (graphemes: string[], x: number, endOfLine: boolean): OcrWord => {
  const chars: OcrChar[] = graphemes.map((text, i) => ({ text, x: x + i * CHAR_WIDTH, width: CHAR_WIDTH }));

  return {
    text: graphemes.join(''),
    x,
    y: 0.11,
    width: graphemes.length * CHAR_WIDTH,
    height: 0.02,
    lineY: 0.1,
    lineHeight: 0.04,
    endOfLine,
    confidence: 90,
    rotation: 0,
    chars,
  };
};

// "Ole 𝐀é5 ja" — 𝐀 is a surrogate pair, é is "e" followed by a combining acute accent.
const geo = buildOcrPageGeometry(
  [word(['O', 'l', 'e'], 0.1, false), word(['𝐀', 'e\u0301', '5'], 0.2, false), word(['j', 'a'], 0.3, true)],
  1000,
  1000,
);
const SECOND_WORD_START = 'Ole '.length;
const SECOND_WORD_END = 'Ole 𝐀e\u03015'.length - 1;

describe('expandToClusters', () => {
  it('widens a range that starts or ends inside a cluster to the whole cluster', () => {
    const range = { pageIndex: 0, startCharIndex: SECOND_WORD_START + 1, endCharIndex: SECOND_WORD_START + 2 };

    expect(expandToClusters(geo, range)).toEqual({
      pageIndex: 0,
      startCharIndex: SECOND_WORD_START,
      endCharIndex: SECOND_WORD_START + 3,
    });
  });

  it('leaves a range on cluster boundaries unchanged', () => {
    const range = { pageIndex: 0, startCharIndex: 0, endCharIndex: 2 };

    expect(expandToClusters(geo, range)).toEqual(range);
  });
});

describe('expandToWordBoundary', () => {
  it('treats surrogate pairs and combining marks as part of the word', () => {
    expect(expandToWordBoundary(geo, SECOND_WORD_START)).toEqual({ from: SECOND_WORD_START, to: SECOND_WORD_END });
    expect(expandToWordBoundary(geo, SECOND_WORD_END)).toEqual({ from: SECOND_WORD_START, to: SECOND_WORD_END });
  });

  it('stops at the spaces between OCR words', () => {
    expect(expandToWordBoundary(geo, 1)).toEqual({ from: 0, to: 2 });
  });
});
