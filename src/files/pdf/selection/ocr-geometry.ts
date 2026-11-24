import type { Rotation } from '@embedpdf/models';
import type { NormalizedRect } from '@/files/pdf/highlights/types';
import { isSideways, toDisplayedRect } from '@/files/pdf/ocr/ocr-rotation';
import type { OcrWord } from '@/files/pdf/ocr/ocr-words';
import type { ScreenPageGeometry, ScreenRun, ScreenRunGlyph } from '@/files/pdf/selection/types';
import { GLYPH_FLAG_CLUSTER, GLYPH_FLAG_EMPTY, GLYPH_FLAG_SPACE } from '@/files/pdf/selection/types';

/** OCR runs and the text they index into. */
export interface OcrRuns {
  runs: ScreenRun[];
  text: string;
}

/**
 * Lay out OCR words as selection runs in Tesseract's reading order.
 *
 * Each word becomes one run, followed by a space glyph when another word follows
 * on the same line. Lines are separated by a `\n` that has an index in the text
 * but no glyph, like the line breaks added when native PDF runs are reordered.
 * Every UTF-16 code unit of the text has exactly one glyph, so char indices
 * address the same characters in `runs` and `text`.
 *
 * Glyphs use the line's height as their loose box (selection rects) and the
 * detected word height as their tight box (hit-testing). They are laid out on
 * the upright page, then turned onto the page as displayed.
 *
 * @param width Displayed width of the unrotated page in screen pixels.
 * @param height Displayed height of the unrotated page in screen pixels.
 * @param charOffset Index of the first OCR character in the page text.
 */
export const buildOcrRuns = (words: OcrWord[], width: number, height: number, charOffset = 0): OcrRuns =>
  words.reduce<OcrRuns>(
    ({ runs, text }, word, index) => {
      const next = word.endOfLine ? undefined : words[index + 1];
      const lineBreak = word.endOfLine && index < words.length - 1;
      const page = getUprightPage(word.rotation, width, height);
      const glyphs = buildWordGlyphs(word, page);

      if (next !== undefined) {
        glyphs.push(buildSpaceGlyph(word, next, page));
      }

      runs.push({
        rect: getRunRect(word, next, page),
        charStart: charOffset + text.length,
        glyphs,
        fontSize: undefined,
        fontWeight: undefined,
        italic: undefined,
        fontName: undefined,
        source: 'ocr',
      });

      return { runs, text: `${text}${word.text}${next === undefined ? '' : ' '}${lineBreak ? '\n' : ''}` };
    },
    { runs: [], text: '' },
  );

/**
 * Selection geometry for a page whose only text is OCR text.
 *
 * The page is read the way its first OCR text is turned. Runs turned another way,
 * such as sideways stamps beside upright text, are marked with their own rotation.
 */
export const buildOcrPageGeometry = (words: OcrWord[], width: number, height: number): ScreenPageGeometry => {
  const { runs, text } = buildOcrRuns(words, width, height);
  const pageRotation = words[0]?.rotation ?? 0;

  return {
    runs: runs.map((run, index) => withRotation(run, words[index]?.rotation, pageRotation)),
    pageText: text,
    pageWidth: width,
    pageHeight: height,
    pageRotation,
  };
};

/** Marks a run whose line runs another way than the page. Each word is one run. */
const withRotation = (run: ScreenRun, rotation: Rotation | undefined, pageRotation: Rotation): ScreenRun =>
  rotation === undefined || rotation === pageRotation ? run : { ...run, rotation };

/** The page turned so the text is upright, in screen pixels. */
interface UprightPage {
  width: number;
  height: number;
  /** Turns a rect on the upright page onto the page as displayed. */
  toDisplayed: (rect: NormalizedRect) => NormalizedRect;
}

const getUprightPage = (rotation: Rotation, width: number, height: number): UprightPage => {
  const uprightWidth = isSideways(rotation) ? height : width;
  const uprightHeight = isSideways(rotation) ? width : height;

  return {
    width: uprightWidth,
    height: uprightHeight,
    toDisplayed: (rect) => toDisplayedRect(rect, rotation, uprightWidth, uprightHeight),
  };
};

const buildWordGlyphs = (word: OcrWord, page: UprightPage): ScreenRunGlyph[] =>
  word.chars.flatMap((char) => {
    const x = char.x * page.width;
    const charWidth = char.width * page.width;
    const first = buildGlyph(word, x, charWidth, 0, page);
    const continuation = buildGlyph(word, x + charWidth, 0, GLYPH_FLAG_EMPTY | GLYPH_FLAG_CLUSTER, page);

    return [first, ...Array.from({ length: char.text.length - 1 }, () => continuation)];
  });

const buildSpaceGlyph = (word: OcrWord, next: OcrWord, page: UprightPage): ScreenRunGlyph => {
  const x = (word.x + word.width) * page.width;

  return buildGlyph(word, x, Math.max(0, next.x * page.width - x), GLYPH_FLAG_SPACE, page);
};

const buildGlyph = (word: OcrWord, x: number, glyphWidth: number, flags: number, page: UprightPage): ScreenRunGlyph => {
  const loose = page.toDisplayed({
    x,
    y: word.lineY * page.height,
    width: glyphWidth,
    height: word.lineHeight * page.height,
  });
  const tight = page.toDisplayed({ x, y: word.y * page.height, width: glyphWidth, height: word.height * page.height });

  return { ...loose, flags, tightX: tight.x, tightY: tight.y, tightWidth: tight.width, tightHeight: tight.height };
};

/** The word's line box, including the space after it. */
const getRunRect = (word: OcrWord, next: OcrWord | undefined, page: UprightPage): ScreenRun['rect'] => {
  const left = word.x;
  const right = next === undefined ? word.x + word.width : Math.max(word.x + word.width, next.x);
  const top = Math.min(word.lineY, word.y);
  const bottom = Math.max(word.lineY + word.lineHeight, word.y + word.height);

  return page.toDisplayed({
    x: left * page.width,
    y: top * page.height,
    width: (right - left) * page.width,
    height: (bottom - top) * page.height,
  });
};
