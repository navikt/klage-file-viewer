import { describe, expect, it } from 'bun:test';
import type { OcrWord } from '@/files/pdf/ocr/ocr-words';
import { composePageGeometry, type NativePageRuns } from '@/files/pdf/selection/compose-page-geometry';
import { reflowSelection } from '@/files/pdf/selection/copy/reflow';
import { toPlainText } from '@/files/pdf/selection/copy/serialize';
import { snapToNearest } from '@/files/pdf/selection/hit-test';
import { expandToLineBoundary } from '@/files/pdf/selection/text-boundaries';
import type { ScreenPageGeometry, ScreenRun, ScreenRunGlyph } from '@/files/pdf/selection/types';

const PAGE_WIDTH = 600;
const PAGE_HEIGHT = 800;
const ADVANCE = 6;
const LINE_HEIGHT = 12;

interface NativeLine {
  text: string;
  y: number;
}

const nativeRuns = (lines: NativeLine[], withText = true): NativePageRuns => {
  const runs: ScreenRun[] = lines.map(({ text, y }, index) => {
    const charStart = lines.slice(0, index).reduce((sum, line) => sum + line.text.length + 1, 0);
    const glyphs: ScreenRunGlyph[] = [...text].map((char, i) => ({
      x: 10 + i * ADVANCE,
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
      rect: { x: 10, y, width: text.length * ADVANCE, height: LINE_HEIGHT },
      charStart,
      glyphs,
      fontSize: 10,
      fontWeight: 400,
      italic: false,
      fontName: 'Test',
      source: 'pdf',
    };
  });

  return {
    runs,
    pageText: withText ? lines.map((line) => line.text).join('\n') : undefined,
    pageWidth: PAGE_WIDTH,
    pageHeight: PAGE_HEIGHT,
    pageRotation: 0,
  };
};

/** One OCR word on its own line, `y` in screen pixels. */
const ocrWord = (text: string, y: number): OcrWord => {
  const x = 10 / PAGE_WIDTH;
  const width = (text.length * ADVANCE) / PAGE_WIDTH;
  const charWidth = width / text.length;

  return {
    text,
    x,
    y: y / PAGE_HEIGHT,
    width,
    height: LINE_HEIGHT / PAGE_HEIGHT,
    lineY: y / PAGE_HEIGHT,
    lineHeight: LINE_HEIGHT / PAGE_HEIGHT,
    endOfLine: true,
    confidence: 90,
    rotation: 0,
    chars: [...text].map((char, i) => ({ text: char, x: x + i * charWidth, width: charWidth })),
  };
};

/** The text each run indexes, in run order. */
const runTexts = (geometry: ScreenPageGeometry): string[] =>
  geometry.runs.map((run) => (geometry.pageText ?? '').slice(run.charStart, run.charStart + run.glyphs.length));

describe('composePageGeometry', () => {
  it('sorts OCR lines between the native lines they appear between', () => {
    const geometry = composePageGeometry(
      nativeRuns([
        { text: 'Top', y: 100 },
        { text: 'Bottom', y: 300 },
      ]),
      [ocrWord('Stamp', 200)],
    );

    expect(geometry.pageText).toBe('Top\nStamp\nBottom');
    expect(runTexts(geometry)).toEqual(['Top', 'Stamp', 'Bottom']);
    expect(geometry.runs.map((run) => run.source)).toEqual(['pdf', 'ocr', 'pdf']);
  });

  it('indexes OCR text after the native text when it already comes last', () => {
    const geometry = composePageGeometry(nativeRuns([{ text: 'Top', y: 100 }]), [ocrWord('Stamp', 200)]);

    expect(geometry.pageText).toBe('Top\nStamp');
    expect(geometry.runs.map((run) => run.charStart)).toEqual([0, 4]);
  });

  it('uses OCR text alone on pages without native text', () => {
    const geometry = composePageGeometry(nativeRuns([]), [ocrWord('Scan', 100)]);

    expect(geometry.pageText).toBe('Scan');
    expect(geometry.runs[0]?.charStart).toBe(0);
  });

  it('keeps native char indices when the native page text is missing', () => {
    const native = nativeRuns(
      [
        { text: 'Top', y: 100 },
        { text: 'Bottom', y: 300 },
      ],
      false,
    );

    const geometry = composePageGeometry(native, [ocrWord('Stamp', 200)]);

    expect(geometry.pageText).toBeUndefined();
    expect(geometry.runs).toEqual(native.runs);
  });

  it('keeps OCR text after native text on pages with an inherent rotation', () => {
    const native: NativePageRuns = { ...nativeRuns([{ text: 'Native', y: 300 }]), pageRotation: 1 };

    const geometry = composePageGeometry(native, [ocrWord('Stamp', 100)]);

    expect(geometry.pageText).toBe('Native\nStamp');
    expect(runTexts(geometry)).toEqual(['Native', 'Stamp']);
  });

  it('sorts native text into reading order on rotated pages with OCR text', () => {
    const native: NativePageRuns = {
      ...nativeRuns([
        { text: 'Second', y: 100 },
        { text: 'First', y: 300 },
      ]),
      pageRotation: 2,
    };

    const geometry = composePageGeometry(native, [ocrWord('Stamp', 200)]);

    expect(geometry.pageText).toBe('First\nSecond\nStamp');
    expect(runTexts(geometry)).toEqual(['First', 'Second', 'Stamp']);
  });

  it('reads OCR text upright on rotated pages without native text', () => {
    const geometry = composePageGeometry({ ...nativeRuns([]), pageRotation: 2 }, [
      ocrWord('First', 100),
      ocrWord('Second', 300),
    ]);

    expect(geometry.pageText).toBe('First\nSecond');
    expect(snapToNearest(geometry, 0, 0)).toBe(0);
    expect(snapToNearest(geometry, PAGE_WIDTH, PAGE_HEIGHT)).toBe('First\nSecond'.length - 1);
  });

  it('reads sideways OCR text from top to bottom on pages without native text', () => {
    const geometry = composePageGeometry(nativeRuns([]), [
      { ...ocrWord('First', 100), rotation: 1 },
      { ...ocrWord('Second', 300), rotation: 1 },
    ]);

    expect(geometry.pageText).toBe('First\nSecond');
    expect(geometry.pageRotation).toBe(1);
    expect(snapToNearest(geometry, PAGE_WIDTH, 0)).toBe(0);
    expect(snapToNearest(geometry, 0, PAGE_HEIGHT)).toBe('First\nSecond'.length - 1);
  });

  it('copies OCR text turned another way than the native text without indenting it', () => {
    const geometry = composePageGeometry(nativeRuns([{ text: 'Heading', y: 50 }]), [
      { ...ocrWord('First', 100), rotation: 3 },
      { ...ocrWord('Second', 200), rotation: 3 },
      { ...ocrWord('Third', 300), rotation: 3 },
    ]);
    const pageText = geometry.pageText ?? '';
    const range = { pageIndex: 0, startCharIndex: 0, endCharIndex: pageText.length - 1 };

    expect(toPlainText(reflowSelection(pageText, geometry, range))).toBe('Heading\nFirst Second Third');
  });

  it('selects one line of OCR text turned another way than the native text', () => {
    const geometry = composePageGeometry(nativeRuns([{ text: 'Heading', y: 50 }]), [
      { ...ocrWord('First', 100), rotation: 3 },
      { ...ocrWord('Second', 200), rotation: 3 },
    ]);
    const start = 'Heading\n'.length;

    expect(expandToLineBoundary(geometry, start)).toEqual({ from: start, to: start + 'First'.length - 1 });
  });

  it('marks each OCR line with the way its own text is turned', () => {
    const geometry = composePageGeometry(nativeRuns([{ text: 'Heading', y: 50 }]), [
      { ...ocrWord('Up', 100), rotation: 3 },
      { ...ocrWord('Down', 200), rotation: 1 },
    ]);

    expect(runTexts(geometry)).toEqual(['Heading', 'Up', 'Down']);
    expect(geometry.runs.map((run) => run.rotation)).toEqual([undefined, 3, 1]);
  });

  it('keeps OCR text turned another way than the rest of a scan after it', () => {
    const geometry = composePageGeometry(nativeRuns([]), [
      ocrWord('Body', 100),
      { ...ocrWord('Stamp', 50), rotation: 3 },
    ]);

    expect(geometry.pageText).toBe('Body\nStamp');
    expect(geometry.runs.map((run) => run.rotation)).toEqual([undefined, 3]);
  });
});
