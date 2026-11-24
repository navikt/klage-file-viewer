import type { Rotation } from '@embedpdf/models';
import type { NormalizedRect } from '@/files/pdf/highlights/types';
import { toDisplayedRect } from '@/files/pdf/ocr/ocr-rotation';
import { isCovered, isTextLine } from '@/files/pdf/ocr/ocr-words';
import type { OcrLine, OcrRawSymbol, OcrRawWord } from '@/files/pdf/ocr/recognize';

/** Margin around the noise, as a fraction of the image, so text at its edges is not cut off. */
const PADDING = 0.04;

/**
 * The areas, as displayed, around the lines that look like noise. Noise often comes from text turned another way
 * than the rest, such as a sideways stamp. Noise close together forms one area, so each stamp gets its own.
 */
export const getNoiseRegions = (lines: OcrLine[]): NormalizedRect[] =>
  lines
    .filter((line) => !isTextLine(line))
    .flatMap((line) => line.words.map((word) => pad(toDisplayed(word))))
    .reduce(addRegion, []);

/**
 * Adds the text read again, leaving out noise, and removes the words it covers, which were read the wrong way.
 * Other words in the same area, such as upright text beside a stamp, are kept.
 */
export const replaceReread = (lines: OcrLine[], rereads: OcrLine[]): OcrLine[] => {
  const textLines = rereads.filter(isTextLine);
  const rereadRects = textLines.flatMap((line) => line.words.map(toDisplayed));
  const isUncovered = (word: OcrRawWord): boolean => !isCovered(toDisplayed(word), rereadRects);
  const kept = lines
    .map((line) => ({ ...line, words: line.words.filter(isUncovered) }))
    .filter((line) => line.words.length > 0);

  return [...kept, ...textLines];
};

/**
 * Moves lines read from `region`, turned upright with `rotation`, onto the whole image turned the same way.
 * Positions go from fractions of the region to fractions of the image.
 */
export const placeInRegion = (lines: OcrLine[], region: NormalizedRect, rotation: Rotation): OcrLine[] => {
  const upright = toDisplayedRect(region, getInverse(rotation));
  const place = <T extends NormalizedRect>(rect: T): T => ({
    ...rect,
    x: upright.x + rect.x * upright.width,
    y: upright.y + rect.y * upright.height,
    width: rect.width * upright.width,
    height: rect.height * upright.height,
  });

  return lines.map((line) => ({
    ...line,
    y: upright.y + line.y * upright.height,
    height: line.height * upright.height,
    words: line.words.map(
      (word): OcrRawWord => ({ ...place(word), symbols: word.symbols.map((symbol): OcrRawSymbol => place(symbol)) }),
    ),
  }));
};

/** Adds `rect` to `regions`, joining it with every region it overlaps, until no regions overlap. */
const addRegion = (regions: NormalizedRect[], rect: NormalizedRect): NormalizedRect[] => {
  const overlapping = regions.filter((region) => overlaps(region, rect));

  if (overlapping.length === 0) {
    return [...regions, rect];
  }

  return addRegion(
    regions.filter((region) => !overlapping.includes(region)),
    overlapping.reduce(join, rect),
  );
};

const overlaps = (a: NormalizedRect, b: NormalizedRect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const join = (a: NormalizedRect, b: NormalizedRect): NormalizedRect => {
  const left = Math.min(a.x, b.x);
  const top = Math.min(a.y, b.y);

  return {
    x: left,
    y: top,
    width: Math.max(a.x + a.width, b.x + b.width) - left,
    height: Math.max(a.y + a.height, b.y + b.height) - top,
  };
};

/** Grows `rect` by `PADDING` on every side, staying on the image. */
const pad = ({ x, y, width, height }: NormalizedRect): NormalizedRect => {
  const left = Math.max(0, x - PADDING);
  const top = Math.max(0, y - PADDING);

  return {
    x: left,
    y: top,
    width: Math.min(1, x + width + PADDING) - left,
    height: Math.min(1, y + height + PADDING) - top,
  };
};

const toDisplayed = (word: OcrRawWord): NormalizedRect => toDisplayedRect(word, word.rotation);

/** For fractions, turning back is turning the rest of the way round. */
const getInverse = (rotation: Rotation): Rotation => {
  switch (rotation) {
    case 1:
      return 3;
    case 3:
      return 1;
    default:
      return rotation;
  }
};
