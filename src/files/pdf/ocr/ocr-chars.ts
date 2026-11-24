import type { OcrRawWord } from '@/files/pdf/ocr/recognize';

/**
 * One grapheme cluster of an OCR word. Its horizontal extent is a fraction (0–1) of the page width.
 * The chars of a word partition the word's box without gaps, so every point inside the word hits a char.
 */
export interface OcrChar {
  /** One grapheme cluster — may be several UTF-16 code units (surrogate pairs, combining marks). */
  text: string;
  x: number;
  width: number;
}

/** Measures the advance width of `text` in any consistent unit. */
export type MeasureText = (text: string) => number;

/**
 * Split an OCR word into grapheme clusters positioned within the word's box.
 *
 * Uses Tesseract's symbol boxes when they line up with the word text. Otherwise, or
 * within a symbol holding several clusters, splits the box by measured font advances.
 */
export const fitWordChars = (word: OcrRawWord, measure: MeasureText = measureTextAdvance): OcrChar[] => {
  const spans = getSymbolSpans(word) ?? [{ start: 0, end: word.text.length, x0: word.x, x1: word.x + word.width }];

  return splitGraphemes(word.text).map(({ text, start }) => {
    const x0 = positionAt(spans, word.text, start, measure);
    const x1 = positionAt(spans, word.text, start + text.length, measure);

    return { text, x: x0, width: x1 - x0 };
  });
};

/** A range of code-unit offsets in the word text and the horizontal extent it covers. */
interface Span {
  start: number;
  end: number;
  x0: number;
  x1: number;
}

/**
 * Symbol spans that partition the word box, or `null` when the symbols are unusable.
 *
 * Neighbouring symbol boxes often overlap or leave gaps, so each boundary is placed
 * midway between one symbol's right edge and the next symbol's left edge.
 */
const getSymbolSpans = (word: OcrRawWord): Span[] | null => {
  const { symbols } = word;

  if (symbols.length === 0) {
    return null;
  }

  if (symbols.map((symbol) => symbol.text).join('') !== word.text) {
    return null;
  }

  if (symbols.some((symbol) => symbol.text.length === 0 || !Number.isFinite(symbol.width) || symbol.width <= 0)) {
    return null;
  }

  const right = word.x + word.width;
  const spans: Span[] = [];

  for (const [i, current] of symbols.entries()) {
    const previous = spans.at(-1);
    const next = symbols[i + 1];
    const start = previous?.end ?? 0;
    const x0 = previous?.x1 ?? word.x;
    const x1 = next === undefined ? right : Math.min(right, Math.max(x0, (current.x + current.width + next.x) / 2));

    spans.push({ start, end: start + current.text.length, x0, x1 });
  }

  return spans;
};

/** Horizontal position of a code-unit offset, interpolating by measured advances inside a span. */
const positionAt = (spans: Span[], text: string, offset: number, measure: MeasureText): number => {
  const span = spans.find((s) => offset >= s.start && offset <= s.end);

  if (span === undefined) {
    return spans.at(-1)?.x1 ?? 0;
  }

  if (offset === span.start) {
    return span.x0;
  }

  if (offset === span.end) {
    return span.x1;
  }

  const total = measure(text.slice(span.start, span.end));
  const ratio =
    total > 0 ? measure(text.slice(span.start, offset)) / total : (offset - span.start) / (span.end - span.start);

  return span.x0 + (span.x1 - span.x0) * ratio;
};

interface Grapheme {
  text: string;
  start: number;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

const splitGraphemes = (text: string): Grapheme[] =>
  Array.from(segmenter.segment(text), ({ segment, index }) => ({ text: segment, start: index }));

// ---------------------------------------------------------------------------
// Default measurement
// ---------------------------------------------------------------------------

const MEASURE_FONT = '100px Arial, sans-serif';

const getMeasureContext = (): OffscreenCanvasRenderingContext2D | null => {
  if (typeof OffscreenCanvas === 'undefined') {
    return null;
  }

  const context = new OffscreenCanvas(1, 1).getContext('2d');

  if (context !== null) {
    context.font = MEASURE_FONT;
  }

  return context;
};

const measureContext = getMeasureContext();

/** Without a canvas (only in tests) every advance is 0, so spans are split evenly by code unit. */
const measureTextAdvance: MeasureText = (text) => measureContext?.measureText(text).width ?? 0;
