import { describe, expect, it } from 'bun:test';
import type { OcrWord } from '@/files/pdf/ocr/ocr-words';
import { findOcrMatches } from '@/files/pdf/search/ocr-search';

const CHAR_WIDTH = 0.02;

const word = (text: string, x: number, lineY: number, endOfLine = false): OcrWord => ({
  text,
  x,
  y: lineY,
  width: text.length * CHAR_WIDTH,
  height: 0.02,
  lineY,
  lineHeight: 0.03,
  endOfLine,
  confidence: 90,
  rotation: 0,
  chars: Array.from(text, (char, index) => ({ text: char, x: x + index * CHAR_WIDTH, width: CHAR_WIDTH })),
});

// "Vedtak om" on the first line, "klage er" on the second.
const WORDS = [
  word('Vedtak', 0.1, 0.1),
  word('om', 0.3, 0.1, true),
  word('klage', 0.1, 0.2),
  word('er', 0.3, 0.2, true),
];

describe('findOcrMatches', () => {
  it('matches case-insensitively unless case sensitive', () => {
    expect(findOcrMatches(WORDS, 'vedtak', false)).toHaveLength(1);
    expect(findOcrMatches(WORDS, 'vedtak', true)).toHaveLength(0);
  });

  it('matches phrases across line breaks with one rect per line', () => {
    const [match] = findOcrMatches(WORDS, 'om klage', false);

    expect(match?.map(({ y }) => y)).toEqual([0.1, 0.2]);
  });

  it('highlights only the matched part of a word', () => {
    const [match] = findOcrMatches(WORDS, 'lag', false);
    const [rect] = match ?? [];

    // "lag" is characters 1–4 of "klage".
    expect(rect?.x).toBeCloseTo(0.1 + CHAR_WIDTH);
    expect(rect?.width).toBeCloseTo(3 * CHAR_WIDTH);
  });

  it('uses the boxes of unequally wide characters', () => {
    const wide: OcrWord = {
      ...word('Wil', 0.1, 0.1, true),
      chars: [
        { text: 'W', x: 0.1, width: 0.05 },
        { text: 'i', x: 0.15, width: 0.01 },
        { text: 'l', x: 0.16, width: 0.01 },
      ],
    };
    const [rect] = findOcrMatches([wide], 'il', false)[0] ?? [];

    expect(rect?.x).toBeCloseTo(0.15);
    expect(rect?.width).toBeCloseTo(0.02);
  });

  it('covers a whole grapheme cluster when the match starts inside it', () => {
    const accented: OcrWord = {
      ...word('ae', 0.1, 0.1, true),
      text: 'e\u0301e',
      chars: [
        { text: 'e\u0301', x: 0.1, width: 0.02 },
        { text: 'e', x: 0.12, width: 0.02 },
      ],
    };
    const [rect] = findOcrMatches([accented], '\u0301e', false)[0] ?? [];

    expect(rect?.x).toBeCloseTo(0.1);
    expect(rect?.width).toBeCloseTo(0.04);
  });

  it('spans the gap between matched words on one line', () => {
    const [rect] = findOcrMatches(WORDS, 'vedtak om', false)[0] ?? [];

    expect(rect?.x).toBeCloseTo(0.1);
    expect(rect?.width).toBeCloseTo(0.3 + 2 * CHAR_WIDTH - 0.1);
  });

  it('treats the query literally', () => {
    expect(findOcrMatches(WORDS, 'k.age', false)).toHaveLength(0);
  });
});
