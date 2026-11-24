import { describe, expect, it } from 'bun:test';
import type { OcrChar } from '@/files/pdf/ocr/ocr-chars';
import type { OcrWord } from '@/files/pdf/ocr/ocr-words';
import { snapToNearest } from '@/files/pdf/selection/hit-test';
import { buildOcrPageGeometry, buildOcrRuns } from '@/files/pdf/selection/ocr-geometry';
import { expandToLineBoundary } from '@/files/pdf/selection/text-boundaries';
import { GLYPH_FLAG_CLUSTER, GLYPH_FLAG_EMPTY, GLYPH_FLAG_SPACE } from '@/files/pdf/selection/types';

const word = (chars: OcrChar[], endOfLine: boolean, lineY = 0.1): OcrWord => {
  const first = chars[0];
  const last = chars.at(-1);
  const x = first?.x ?? 0;

  return {
    text: chars.map((char) => char.text).join(''),
    x,
    y: lineY + 0.01,
    width: last === undefined ? 0 : last.x + last.width - x,
    height: 0.02,
    lineY,
    lineHeight: 0.04,
    endOfLine,
    confidence: 90,
    rotation: 0,
    chars,
  };
};

describe('buildOcrRuns', () => {
  it('indexes every text character with exactly one glyph, except line breaks', () => {
    const words = [
      word(
        [
          { text: 'a', x: 0.1, width: 0.02 },
          { text: 'b', x: 0.12, width: 0.05 },
        ],
        false,
      ),
      word([{ text: 'c', x: 0.2, width: 0.02 }], true),
      word([{ text: 'd', x: 0.1, width: 0.02 }], true, 0.2),
    ];

    const { runs, text } = buildOcrRuns(words, 1000, 2000);

    expect(text).toBe('ab c\nd');
    expect(runs.map((run) => run.charStart)).toEqual([0, 3, 5]);
    expect(runs.map((run) => run.glyphs.length)).toEqual([3, 1, 1]);
    expect(runs.every((run) => run.source === 'ocr')).toBe(true);
  });

  it('places glyphs at the symbol positions, scaled to the page', () => {
    const words = [
      word(
        [
          { text: 'W', x: 0.1, width: 0.04 },
          { text: 'i', x: 0.14, width: 0.01 },
        ],
        false,
      ),
      word([{ text: 'x', x: 0.2, width: 0.02 }], true),
    ];

    const [first] = buildOcrRuns(words, 1000, 2000).runs;
    const [w, i, space] = first?.glyphs ?? [];

    expect(w).toMatchObject({ x: 100, width: 40, y: 200, height: 80, tightY: 220, tightHeight: 40, flags: 0 });
    expect(i?.x).toBeCloseTo(140);
    expect(i?.width).toBeCloseTo(10);
    expect(space?.flags).toBe(GLYPH_FLAG_SPACE);
    expect(space?.x).toBeCloseTo(150);
    expect(space?.width).toBeCloseTo(50);
  });

  it('gives trailing code units of a grapheme cluster empty continuation glyphs', () => {
    const { runs, text } = buildOcrRuns([word([{ text: '😀', x: 0.1, width: 0.05 }], true)], 100, 100);
    const [emoji, continuation] = runs[0]?.glyphs ?? [];

    expect(text).toBe('😀');
    expect(emoji).toMatchObject({ x: 10, width: 5, flags: 0 });
    expect(continuation).toMatchObject({ x: 15, width: 0, flags: GLYPH_FLAG_EMPTY | GLYPH_FLAG_CLUSTER });
  });

  it('turns glyphs of sideways text onto the displayed page', () => {
    const sideways: OcrWord = { ...word([{ text: 'W', x: 0.1, width: 0.04 }], true), rotation: 1 };

    const [glyph] = buildOcrRuns([sideways], 1000, 2000).runs[0]?.glyphs ?? [];

    expect(glyph).toMatchObject({
      x: 860,
      y: 200,
      width: 40,
      height: 80,
      tightX: 870,
      tightY: 200,
      tightWidth: 20,
      tightHeight: 80,
    });
  });

  it('starts at the given char offset', () => {
    const { runs } = buildOcrRuns([word([{ text: 'a', x: 0.1, width: 0.02 }], true)], 100, 100, 7);

    expect(runs[0]?.charStart).toBe(7);
  });
});

describe('buildOcrPageGeometry', () => {
  it('describes the displayed, unrotated page', () => {
    const geometry = buildOcrPageGeometry([word([{ text: 'a', x: 0.1, width: 0.02 }], true)], 300, 400);

    expect(geometry).toMatchObject({ pageText: 'a', pageWidth: 300, pageHeight: 400, pageRotation: 0 });
  });

  it('reads lines in the direction the OCR text is turned', () => {
    const sideways: OcrWord = { ...word([{ text: 'a', x: 0.1, width: 0.02 }], true), rotation: 3 };

    expect(buildOcrPageGeometry([sideways], 300, 400).pageRotation).toBe(3);
  });

  it('selects one line of sideways stamp text beside upright text', () => {
    const stampLine = (text: string, lineY: number): OcrWord => ({
      ...word([{ text, x: 0.6, width: 0.1 }], true, lineY),
      rotation: 1,
    });
    const body = word([{ text: 'Body', x: 0.1, width: 0.1 }], true);
    const geometry = buildOcrPageGeometry([body, stampLine('ONE', 0.5), stampLine('TWO', 0.55)], 1000, 1000);
    const one = 'Body\n'.length;
    const two = 'Body\nONE\n'.length;

    expect(geometry.pageText).toBe('Body\nONE\nTWO');
    expect(expandToLineBoundary(geometry, one)).toEqual({ from: one, to: one + 'ONE'.length - 1 });
    expect(expandToLineBoundary(geometry, two)).toEqual({ from: two, to: two + 'TWO'.length - 1 });
  });

  it('snaps past the end of sideways stamp text to its last character', () => {
    const stampChars = (text: string): OcrChar[] =>
      [...text].map((char, index) => ({ text: char, x: 0.6 + index * 0.03, width: 0.03 }));
    const body = word([{ text: 'Body', x: 0.1, width: 0.1 }], true);
    const stamp: OcrWord = { ...word(stampChars('ONE'), true, 0.5), rotation: 1 };
    const geometry = buildOcrPageGeometry([body, stamp], 1000, 1000);
    const one = 'Body\n'.length;
    const rect = geometry.runs.find((run) => run.charStart === one)?.rect;

    if (rect === undefined) {
      throw new Error('Missing stamp run');
    }

    expect(snapToNearest(geometry, rect.x + rect.width / 2, rect.y + rect.height + 5)).toBe(one + 'ONE'.length - 1);
    expect(snapToNearest(geometry, rect.x + rect.width / 2, rect.y - 5)).toBe(one);
  });
});
