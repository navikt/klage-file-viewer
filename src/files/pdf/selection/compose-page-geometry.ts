import type { Rotation } from '@embedpdf/models';
import type { OcrWord } from '@/files/pdf/ocr/ocr-words';
import { repairSoftBreakGeometry } from '@/files/pdf/selection/copy/repair-soft-break-geometry';
import { buildOcrRuns } from '@/files/pdf/selection/ocr-geometry';
import { reorderRunsVisually } from '@/files/pdf/selection/reorder-runs';
import type { ScreenPageGeometry, ScreenRun } from '@/files/pdf/selection/types';

/** A page's own text in screen coordinates, still in PDFium's char order. */
export interface NativePageRuns {
  runs: ScreenRun[];
  pageText: string | undefined;
  /** Displayed width of the unrotated page in screen pixels. */
  pageWidth: number;
  /** Displayed height of the unrotated page in screen pixels. */
  pageHeight: number;
  /** Inherent page rotation from the PDF /Rotate attribute. */
  pageRotation: Rotation;
}

/**
 * Combine a page's own text with its OCR text into one selection geometry.
 *
 * OCR runs that run the same way as the native text are indexed after it,
 * then sorted into visual reading order together with it, so a selection can
 * run from PDF text into OCR text and back. OCR text turned other ways, such as
 * sideways stamps, is kept after that, grouped by how it is turned.
 *
 * Native text is kept without OCR when its page text is missing: copying then
 * falls back to `engine.getTextSlices`, which only understands PDFium's own
 * char indices. Pages with only OCR text are read the way their first OCR text
 * is turned, whatever their /Rotate.
 */
export const composePageGeometry = (native: NativePageRuns, ocrWords: OcrWord[]): ScreenPageGeometry => {
  const { runs, pageText, pageWidth, pageHeight } = native;
  const [firstOcrWord] = ocrWords;

  if (firstOcrWord === undefined || (runs.length > 0 && pageText === undefined)) {
    return repairSoftBreakGeometry(reorderRunsVisually(runs, pageText, pageWidth, pageHeight, native.pageRotation));
  }

  const pageRotation = runs.length === 0 ? firstOcrWord.rotation : native.pageRotation;
  const combined = appendOcrRuns(
    native,
    ocrWords.filter((word) => word.rotation === pageRotation),
  );
  const sorted = reorderRunsVisually(combined.runs, combined.pageText, pageWidth, pageHeight, pageRotation);
  const turned = Map.groupBy(
    ocrWords.filter((word) => word.rotation !== pageRotation),
    (word) => word.rotation,
  );

  return repairSoftBreakGeometry(
    [...turned].reduce((geometry, [rotation, words]) => appendOcrRuns(geometry, words, rotation), {
      ...native,
      runs: sorted.runs,
      pageText: sorted.pageText,
      pageRotation,
    }),
  );
};

/**
 * Index the OCR words after the text so far, separated by a line break.
 * `rotation` marks OCR runs whose lines run another way than the page text.
 */
const appendOcrRuns = (native: NativePageRuns, ocrWords: OcrWord[], rotation?: Rotation): NativePageRuns => {
  if (ocrWords.length === 0) {
    return native;
  }

  const nativeCharCount = getCharCount(native.runs);
  const nativeText = (native.pageText ?? '').slice(0, nativeCharCount).padEnd(nativeCharCount);
  const separator = nativeCharCount === 0 ? '' : '\n';
  const ocr = buildOcrRuns(ocrWords, native.pageWidth, native.pageHeight, nativeCharCount + separator.length);
  const ocrRuns = rotation === undefined ? ocr.runs : ocr.runs.map((run) => ({ ...run, rotation }));

  return { ...native, runs: [...native.runs, ...ocrRuns], pageText: `${nativeText}${separator}${ocr.text}` };
};

const getCharCount = (runs: ScreenRun[]): number => {
  const last = runs.at(-1);

  return last === undefined ? 0 : last.charStart + last.glyphs.length;
};
