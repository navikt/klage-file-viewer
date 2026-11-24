import { describe, expect, it } from 'bun:test';
import { fitWordChars, type MeasureText } from '@/files/pdf/ocr/ocr-chars';
import type { OcrRawSymbol, OcrRawWord } from '@/files/pdf/ocr/recognize';

const symbol = (text: string, x0: number, x1: number): OcrRawSymbol => ({
  text,
  x: x0,
  y: 0.1,
  width: x1 - x0,
  height: 0.02,
});

const word = (text: string, x0: number, x1: number, symbols: OcrRawSymbol[]): OcrRawWord => ({
  text,
  x: x0,
  y: 0.1,
  width: x1 - x0,
  height: 0.02,
  confidence: 99,
  rotation: 0,
  symbols,
});

/** "i" is one unit wide, every other code unit three. */
const measure: MeasureText = (text) => Array.from(text).reduce((sum, char) => sum + (char === 'i' ? 1 : 3), 0);

const edges = (chars: { text: string; x: number; width: number }[]): [string, number, number][] =>
  chars.map(({ text, x, width }) => [text, round(x), round(x + width)]);

const round = (value: number): number => Math.round(value * 1000) / 1000;

describe('fitWordChars', () => {
  it('splits the word box at the midpoints between symbol boxes', () => {
    // From a real recognition: neighbouring boxes overlap ("t"/"i") and leave gaps ("i"/"l").
    const chars = fitWordChars(
      word('til', 0.418, 0.456, [symbol('t', 0.418, 0.425), symbol('i', 0.418, 0.443), symbol('l', 0.45, 0.456)]),
      measure,
    );

    expect(edges(chars)).toEqual([
      ['t', 0.418, 0.422],
      ['i', 0.422, 0.447],
      ['l', 0.447, 0.456],
    ]);
  });

  it('keeps unequal symbol widths', () => {
    const chars = fitWordChars(word('mi', 0, 0.4, [symbol('m', 0, 0.3), symbol('i', 0.3, 0.4)]), measure);

    expect(edges(chars)).toEqual([
      ['m', 0, 0.3],
      ['i', 0.3, 0.4],
    ]);
  });

  it('falls back to measured advances when symbols are missing', () => {
    const chars = fitWordChars(word('mim', 0, 0.7, []), measure);

    expect(edges(chars)).toEqual([
      ['m', 0, 0.3],
      ['i', 0.3, 0.4],
      ['m', 0.4, 0.7],
    ]);
  });

  it('falls back to measured advances when symbol text does not match the word', () => {
    const chars = fitWordChars(word('mi', 0, 0.4, [symbol('n', 0, 0.2), symbol('i', 0.2, 0.4)]), measure);

    expect(edges(chars)).toEqual([
      ['m', 0, 0.3],
      ['i', 0.3, 0.4],
    ]);
  });

  it('falls back to measured advances when a symbol box is empty', () => {
    const chars = fitWordChars(word('mi', 0, 0.4, [symbol('m', 0, 0), symbol('i', 0, 0.4)]), measure);

    expect(edges(chars)).toEqual([
      ['m', 0, 0.3],
      ['i', 0.3, 0.4],
    ]);
  });

  it('splits a multi-character symbol by measured advances', () => {
    const chars = fitWordChars(word('mit', 0, 1, [symbol('mi', 0, 0.4), symbol('t', 0.4, 1)]), measure);

    expect(edges(chars)).toEqual([
      ['m', 0, 0.3],
      ['i', 0.3, 0.4],
      ['t', 0.4, 1],
    ]);
  });

  it('keeps combining marks and surrogate pairs whole without losing characters', () => {
    const text = 'e\u0301😀a';
    const chars = fitWordChars(
      word(text, 0, 0.6, [
        symbol('e', 0, 0.1),
        symbol('\u0301', 0.1, 0.2),
        symbol('😀', 0.2, 0.4),
        symbol('a', 0.4, 0.6),
      ]),
      measure,
    );

    expect(chars.map((char) => char.text)).toEqual(['e\u0301', '😀', 'a']);
    expect(chars.map((char) => char.text).join('')).toBe(text);
    expect(edges(chars)).toEqual([
      ['e\u0301', 0, 0.2],
      ['😀', 0.2, 0.4],
      ['a', 0.4, 0.6],
    ]);
  });
});
