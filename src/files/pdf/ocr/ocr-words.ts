import type { Rotation } from '@embedpdf/models';
import type { NormalizedRect } from '@/files/pdf/highlights/types';
import { fitWordChars, type OcrChar } from '@/files/pdf/ocr/ocr-chars';
import { toDisplayedRect } from '@/files/pdf/ocr/ocr-rotation';
import type { OcrLine, OcrRawWord } from '@/files/pdf/ocr/recognize';

/** A recognised word. Positions are fractions (0–1) of the page turned so the word is upright. */
export interface OcrWord {
  text: string;
  /** Detected (tight) bounding box. Excludes the space after the word. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Line-level top. */
  lineY: number;
  /** Line-level height. */
  lineHeight: number;
  /** Whether this is the last word on its line. */
  endOfLine: boolean;
  confidence: number;
  /** The word's grapheme clusters, partitioning the word box. Their texts join to `text`. */
  chars: OcrChar[];
  /** Clockwise quarter turns from the upright page to the page as displayed. */
  rotation: Rotation;
}

type OcrWordFilter = (word: OcrRawWord) => boolean;

/** Minimum word confidence to include in results. */
const MIN_CONFIDENCE = 30;

/** Pages with real text mostly need OCR for logos and stamps, where low-confidence words are usually noise. */
const MIN_CONFIDENCE_ON_TEXT_PAGES = 60;

/** Share of a word's area that must be covered by other text for the word to count as the same text. */
const MAX_TEXT_COVERAGE = 0.3;

/**
 * Minimum line confidence. Tesseract reads photos and sideways stamps as lines of stray characters,
 * which can score up to about 70, while real text scores above 90.
 */
const MIN_LINE_CONFIDENCE = 70;

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** Garbage lines rarely have a word with two letters or digits in a row, while real text nearly always has. */
const TWO_LETTERS_OR_DIGITS = /[\p{L}\p{N}]{2}/u;

/** Keeps words that are certain enough. */
const isConfidentWord: OcrWordFilter = (word) => word.confidence >= MIN_CONFIDENCE;

/**
 * For pages that already have PDF text: keeps only certain words with letters or digits
 * that are not covered by the PDF text, so the same text is not selectable twice.
 */
export const createTextPageWordFilter =
  (textRects: NormalizedRect[]): OcrWordFilter =>
  (word) =>
    word.confidence >= MIN_CONFIDENCE_ON_TEXT_PAGES &&
    LETTER_OR_DIGIT.test(word.text) &&
    !isCovered(toDisplayedRect(word, word.rotation), textRects);

/**
 * Turn recognised lines into positioned words, skipping lines that look like noise.
 * Filtering happens first, so line ends stay correct.
 */
export const toOcrWords = (lines: OcrLine[], filter: OcrWordFilter = isConfidentWord): OcrWord[] =>
  lines.filter(isTextLine).flatMap((line) => toLineWords(line, line.words.filter(filter)));

/** Lines that look like noise are uncertain or lack a word with two letters or digits in a row. */
export const isTextLine = (line: OcrLine): boolean =>
  line.confidence >= MIN_LINE_CONFIDENCE && line.words.some((word) => TWO_LETTERS_OR_DIGITS.test(word.text));

const toLineWords = (line: OcrLine, words: OcrRawWord[]): OcrWord[] =>
  words.map((word, index) => ({
    text: word.text,
    x: word.x,
    y: word.y,
    width: word.width,
    height: word.height,
    lineY: line.y,
    lineHeight: line.height,
    endOfLine: index === words.length - 1,
    confidence: word.confidence,
    chars: fitWordChars(word),
    rotation: word.rotation,
  }));

/** Whether enough of `rect` is covered by `rects` to count as the same text. */
export const isCovered = (rect: NormalizedRect, rects: NormalizedRect[]): boolean =>
  getCoveredArea(rect, rects) >= rect.width * rect.height * MAX_TEXT_COVERAGE;

const getCoveredArea = (word: NormalizedRect, rects: NormalizedRect[]): number =>
  rects.reduce(
    (area, rect) =>
      area + getOverlap(word.x, word.width, rect.x, rect.width) * getOverlap(word.y, word.height, rect.y, rect.height),
    0,
  );

const getOverlap = (aStart: number, aLength: number, bStart: number, bLength: number): number =>
  Math.max(0, Math.min(aStart + aLength, bStart + bLength) - Math.max(aStart, bStart));
