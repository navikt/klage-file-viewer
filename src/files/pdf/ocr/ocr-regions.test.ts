import { describe, expect, it } from 'bun:test';
import type { Rotation } from '@embedpdf/models';
import type { NormalizedRect } from '@/files/pdf/highlights/types';
import { getNoiseRegions, placeInRegion, replaceReread } from '@/files/pdf/ocr/ocr-regions';
import { toDisplayedRect } from '@/files/pdf/ocr/ocr-rotation';
import type { OcrLine, OcrRawWord } from '@/files/pdf/ocr/recognize';

const rawWord = (text: string, rect: NormalizedRect, rotation: Rotation = 0): OcrRawWord => ({
  ...rect,
  text,
  confidence: 90,
  rotation,
  symbols: [{ ...rect, text }],
});

const line = (confidence: number, ...words: OcrRawWord[]): OcrLine => ({
  y: words[0]?.y ?? 0,
  height: words[0]?.height ?? 0,
  confidence,
  words,
});

const TEXT = line(95, rawWord('Vedtak', { x: 0.1, y: 0.1, width: 0.2, height: 0.02 }));

describe('getNoiseRegions', () => {
  it('returns no regions when every line is text', () => {
    expect(getNoiseRegions([TEXT])).toEqual([]);
  });

  it('pads the area around nearby noise lines as displayed', () => {
    const regions = getNoiseRegions([
      TEXT,
      line(40, rawWord('Zz', { x: 0.6, y: 0.7, width: 0.05, height: 0.02 })),
      line(85, rawWord('Z', { x: 0.62, y: 0.73, width: 0.05, height: 0.02 })),
    ]);

    expect(regions.map(round)).toEqual([{ x: 0.56, y: 0.66, width: 0.15, height: 0.13 }]);
  });

  it('keeps noise in different places in separate regions', () => {
    const regions = getNoiseRegions([
      line(40, rawWord('Zz', { x: 0.1, y: 0.7, width: 0.05, height: 0.02 })),
      line(40, rawWord('Zz', { x: 0.8, y: 0.7, width: 0.05, height: 0.02 })),
    ]);

    expect(regions.map(round)).toEqual([
      { x: 0.06, y: 0.66, width: 0.13, height: 0.1 },
      { x: 0.76, y: 0.66, width: 0.13, height: 0.1 },
    ]);
  });

  it('joins regions that grow into each other', () => {
    const regions = getNoiseRegions([
      line(40, rawWord('Zz', { x: 0.1, y: 0.1, width: 0.05, height: 0.3 })),
      line(40, rawWord('Zz', { x: 0.3, y: 0.1, width: 0.05, height: 0.02 })),
      line(40, rawWord('Zz', { x: 0.1, y: 0.42, width: 0.25, height: 0.02 })),
    ]);

    expect(regions.map(round)).toEqual([{ x: 0.06, y: 0.06, width: 0.33, height: 0.42 }]);
  });

  it('measures noise read from a turned page where it is displayed', () => {
    const regions = getNoiseRegions([line(40, rawWord('Zz', { x: 0.1, y: 0.2, width: 0.3, height: 0.1 }, 1))]);

    expect(regions.map(round)).toEqual([round(pad(toDisplayedRect({ x: 0.1, y: 0.2, width: 0.3, height: 0.1 }, 1)))]);
  });

  it('stays on the page', () => {
    const regions = getNoiseRegions([line(40, rawWord('Zz', { x: 0, y: 0.99, width: 0.1, height: 0.01 }))]);

    expect(regions.map(round)).toEqual([{ x: 0, y: 0.95, width: 0.14, height: 0.05 }]);
  });
});

describe('replaceReread', () => {
  // Reads upwards, so it is displayed at { x: 0.38, y: 0.6, width: 0.02, height: 0.2 }.
  const stamp = line(96, rawWord('MOTTATT', { x: 0.6, y: 0.6, width: 0.2, height: 0.02 }, 1));

  it('replaces the words covered by the text read again', () => {
    const garbage = line(76, rawWord('20', { x: 0.38, y: 0.62, width: 0.02, height: 0.05 }));

    expect(replaceReread([TEXT, garbage], [stamp])).toEqual([TEXT, stamp]);
  });

  it('keeps the words of a line that the text read again does not cover', () => {
    const beside = rawWord('3', { x: 0.1, y: 0.6, width: 0.05, height: 0.02 });
    const across = line(73, beside, rawWord('»', { x: 0.38, y: 0.65, width: 0.02, height: 0.03 }));

    expect(replaceReread([across], [stamp])).toEqual([{ ...across, words: [beside] }, stamp]);
  });

  it('keeps text next to the text read again', () => {
    const beside = line(95, rawWord('Klagen', { x: 0.41, y: 0.65, width: 0.1, height: 0.02 }));

    expect(replaceReread([beside], [stamp])).toEqual([beside, stamp]);
  });

  it('leaves out noise read again', () => {
    const noise = line(40, rawWord('å', { x: 0.7, y: 0.8, width: 0.02, height: 0.02 }, 1));

    expect(replaceReread([TEXT], [stamp, noise])).toEqual([TEXT, stamp]);
  });

  it('keeps what was read when nothing was read again', () => {
    const garbage = line(76, rawWord('20', { x: 0.38, y: 0.62, width: 0.02, height: 0.05 }));

    expect(replaceReread([garbage], [])).toEqual([garbage]);
  });

  it('measures words where they are displayed', () => {
    const upright = line(95, rawWord('NAV', { x: 0.6, y: 0.6, width: 0.05, height: 0.02 }));

    expect(replaceReread([upright], [stamp])).toEqual([upright, stamp]);
  });
});

describe('placeInRegion', () => {
  const region = { x: 0.6, y: 0.5, width: 0.2, height: 0.4 };
  const whole = { x: 0, y: 0, width: 1, height: 1 };

  for (const rotation of [0, 1, 2, 3] satisfies Rotation[]) {
    it(`places words read from a region turned ${rotation} quarter turns on the region as displayed`, () => {
      const [placed] = placeInRegion([line(95, rawWord('MOTTATT', whole, rotation))], region, rotation);
      const word = placed?.words[0];

      expect(word === undefined ? null : round(toDisplayedRect(word, rotation))).toEqual(region);
      expect(word?.symbols[0] === undefined ? null : round(toDisplayedRect(word.symbols[0], rotation))).toEqual(region);
    });
  }

  it('places lines and partial words in the region', () => {
    const word = rawWord('Dato', { x: 0.5, y: 0.25, width: 0.5, height: 0.5 });
    const [placed] = placeInRegion([line(95, word)], region, 0);

    expect(placed === undefined ? null : round({ x: 0, y: placed.y, width: 0, height: placed.height })).toEqual({
      x: 0,
      y: 0.6,
      width: 0,
      height: 0.2,
    });
    expect(placed?.words[0] === undefined ? null : round(placed.words[0])).toEqual({
      x: 0.7,
      y: 0.6,
      width: 0.1,
      height: 0.2,
    });
  });
});

const pad = ({ x, y, width, height }: NormalizedRect): NormalizedRect => ({
  x: x - 0.04,
  y: y - 0.04,
  width: width + 0.08,
  height: height + 0.08,
});

const round = (rect: NormalizedRect | null): NormalizedRect | null =>
  rect === null
    ? null
    : { x: round3(rect.x), y: round3(rect.y), width: round3(rect.width), height: round3(rect.height) };

const round3 = (value: number): number => Math.round(value * 1000) / 1000;
