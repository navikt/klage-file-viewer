import { describe, expect, it } from 'bun:test';
import { createTextPageWordFilter, toOcrWords } from '@/files/pdf/ocr/ocr-words';
import type { OcrLine, OcrRawWord } from '@/files/pdf/ocr/recognize';

const rawWord = (text: string, x: number, confidence = 90): OcrRawWord => ({
  text,
  x,
  y: 0.1,
  width: 0.1,
  height: 0.02,
  confidence,
  rotation: 0,
  symbols: [],
});

const line = (...words: OcrRawWord[]): OcrLine => ({ y: 0.1, height: 0.03, confidence: 90, words });

describe('toOcrWords', () => {
  it('ends the line at the last kept word and keeps the detected word boxes', () => {
    const words = toOcrWords([line(rawWord('alfa', 0.25), rawWord('beta', 0.5), rawWord('???', 0.75, 10))]);

    expect(words.map(({ text, width, endOfLine }) => ({ text, width, endOfLine }))).toEqual([
      { text: 'alfa', width: 0.1, endOfLine: false },
      { text: 'beta', width: 0.1, endOfLine: true },
    ]);
  });

  it('drops uncertain lines and lines without a word of two or more letters or digits', () => {
    const words = toOcrWords([
      line(rawWord('Vedtak', 0.1), rawWord('om', 0.3), rawWord('klage', 0.5)),
      { ...line(rawWord('Vedtak', 0.1), rawWord('om', 0.3)), confidence: 69 },
      line(rawWord('a', 0.1), rawWord('Å', 0.3)),
      line(rawWord('Z', 0.1), rawWord('©', 0.3), rawWord('O', 0.5)),
      line(rawWord('2024', 0.1)),
    ]);

    expect(words.map((word) => word.text)).toEqual(['Vedtak', 'om', 'klage', '2024']);
  });

  it('splits each word into chars covering the word box', () => {
    const [word] = toOcrWords([line(rawWord('alfa', 0.25))]);
    const chars = word?.chars ?? [];

    expect(chars.map((char) => char.text).join('')).toBe('alfa');
    expect(chars[0]?.x).toBe(0.25);
    expect((chars.at(-1)?.x ?? 0) + (chars.at(-1)?.width ?? 0)).toBeCloseTo(0.35);
  });
});

describe('createTextPageWordFilter', () => {
  const textRect = { x: 0.1, y: 0.1, width: 0.1, height: 0.02 };
  const filter = createTextPageWordFilter([textRect]);

  it('drops words covered by PDF text', () => {
    expect(filter(rawWord('alfa', 0.1))).toBe(false);
    expect(filter(rawWord('alfa', 0.16))).toBe(false);
  });

  it('keeps words mostly outside PDF text', () => {
    expect(filter(rawWord('alfa', 0.18))).toBe(true);
    expect(filter(rawWord('alfa', 0.5))).toBe(true);
  });

  it('compares turned words with PDF text where they are displayed', () => {
    expect(filter({ ...rawWord('alfa', 0.1), rotation: 2 })).toBe(true);
  });

  it('drops uncertain words and words without letters or digits', () => {
    expect(filter(rawWord('alfa', 0.5, 50))).toBe(false);
    expect(filter(rawWord('|~', 0.5))).toBe(false);
  });
});
