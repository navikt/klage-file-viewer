import { describe, expect, it } from 'bun:test';
import type { Rotation } from '@embedpdf/models';
import { type ReflowBlock, reflowSelection } from '@/files/pdf/selection/copy/reflow';
import { toHtml, toMarkdown, toPlainText } from '@/files/pdf/selection/copy/serialize';
import type { PageSelectionRange, ScreenPageGeometry, ScreenRun, ScreenRunGlyph } from '@/files/pdf/selection/types';

const ADVANCE = 6;
const DEFAULT_FONT_SIZE = 10;
/** Rendered line height as a multiple of the font size. */
const LINE_HEIGHT_RATIO = 1.2;

interface LineSpec {
  text: string;
  /** Top Y of the line. */
  y: number;
  /** Left X of the line. */
  left: number;
  /** Font size of the line (defaults to 10). */
  fontSize?: number;
  /**
   * Rendered height of the line, when it should not follow `fontSize`.
   *
   * PDFium reports the raw `Tf` operand as the font size, so a page that
   * scales a 1pt font through the text matrix reports size 1 for every run
   * regardless of how large it draws. This models that mismatch.
   */
  renderedHeight?: number;
  /** Whether the line is bold (font weight 700). */
  bold?: boolean;
  /** Whether the line is italic. */
  italic?: boolean;
  /** PostScript font name (defaults to "Test"). */
  fontName?: string;
}

/**
 * Build a synthetic horizontal-text geometry from line specs. Glyphs are laid
 * out left-to-right with a fixed advance; lines are separated by `\r\n` in the
 * page text (the break chars are not part of any run, matching how the reflow
 * aligns text lines to runs by char-range overlap).
 */
const buildGeo = (specs: LineSpec[]): { geo: ScreenPageGeometry; range: PageSelectionRange } => {
  let pageText = '';
  const runs: ScreenRun[] = [];

  specs.forEach((spec, index) => {
    if (index > 0) {
      pageText += '\r\n';
    }

    const charStart = pageText.length;
    pageText += spec.text;

    const fontSize = spec.fontSize ?? DEFAULT_FONT_SIZE;
    // The reflow sizes lines by their rendered height, so the synthetic
    // geometry has to scale with the requested font size.
    const lineHeight = spec.renderedHeight ?? fontSize * LINE_HEIGHT_RATIO;

    const glyphs: ScreenRunGlyph[] = [...spec.text].map((char, i) => ({
      x: spec.left + i * ADVANCE,
      y: spec.y,
      width: ADVANCE,
      height: lineHeight,
      flags: char === ' ' ? 1 : 0,
      tightX: undefined,
      tightY: undefined,
      tightWidth: undefined,
      tightHeight: undefined,
    }));

    runs.push({
      rect: { x: spec.left, y: spec.y, width: spec.text.length * ADVANCE, height: lineHeight },
      charStart,
      glyphs,
      fontSize,
      fontWeight: spec.bold === true ? 700 : 400,
      italic: spec.italic === true,
      fontName: spec.fontName ?? 'Test',
      source: 'pdf',
    });
  });

  return {
    geo: { runs, pageText, pageWidth: 600, pageHeight: 800, pageRotation: 0 },
    range: { pageIndex: 0, startCharIndex: 0, endCharIndex: pageText.length - 1 },
  };
};

const reflowBlocks = (specs: LineSpec[]): ReflowBlock[] => {
  const { geo, range } = buildGeo(specs);

  return reflowSelection(geo.pageText ?? '', geo, range);
};

const reflowText = (specs: LineSpec[]): string => toPlainText(reflowBlocks(specs));

interface ColumnSpec {
  text: string;
  /** Left X of the column. */
  left: number;
}

/**
 * Build a geometry whose lines are made of several runs placed side by side
 * with no separator character between them in the page text — table columns, as
 * PDFium reports them.
 */
const columnText = (rows: ColumnSpec[][]): string => {
  let pageText = '';
  const runs: ScreenRun[] = [];
  const lineHeight = DEFAULT_FONT_SIZE * LINE_HEIGHT_RATIO;

  rows.forEach((columns, row) => {
    if (row > 0) {
      pageText += '\r\n';
    }

    const y = row * 20;

    for (const column of columns) {
      const charStart = pageText.length;
      pageText += column.text;

      const glyphs: ScreenRunGlyph[] = [...column.text].map((char, i) => ({
        x: column.left + i * ADVANCE,
        y,
        width: ADVANCE,
        height: lineHeight,
        flags: char === ' ' ? 1 : 0,
        tightX: undefined,
        tightY: undefined,
        tightWidth: undefined,
        tightHeight: undefined,
      }));

      runs.push({
        rect: { x: column.left, y, width: column.text.length * ADVANCE, height: lineHeight },
        charStart,
        glyphs,
        fontSize: DEFAULT_FONT_SIZE,
        fontWeight: 400,
        italic: false,
        fontName: 'Test',
        source: 'pdf',
      });
    }
  });

  const geo: ScreenPageGeometry = { runs, pageText, pageWidth: 600, pageHeight: 800, pageRotation: 0 };
  const range: PageSelectionRange = { pageIndex: 0, startCharIndex: 0, endCharIndex: pageText.length - 1 };

  return toPlainText(reflowSelection(pageText, geo, range));
};

describe('reflowSelection', () => {
  it('joins a soft-wrapped line with a space when the next word would not fit', () => {
    const text = reflowText([
      { text: 'This is a long line that fills', y: 0, left: 50 },
      { text: 'the rest here.', y: 20, left: 50 },
    ]);

    expect(text).toBe('This is a long line that fills the rest here.');
  });

  it('keeps an intentional short line break', () => {
    const text = reflowText([
      { text: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', y: 0, left: 50 },
      { text: 'Short', y: 20, left: 50 },
      { text: 'Next', y: 40, left: 50 },
    ]);

    expect(text).toContain('Short\nNext');
  });

  it('inserts a blank line on a large vertical gap', () => {
    const text = reflowText([
      { text: 'Line one here', y: 0, left: 50 },
      { text: 'Line two here', y: 20, left: 50 },
      { text: 'Line three here', y: 40, left: 50 },
      { text: 'Distant paragraph', y: 100, left: 50 },
    ]);

    expect(text).toContain('\n\nDistant paragraph');
  });

  it('indents nested levels by left edge and never joins across levels', () => {
    const text = reflowText([
      { text: 'Intro', y: 0, left: 50 },
      { text: 'Item one', y: 20, left: 80 },
      { text: 'Item two', y: 40, left: 80 },
      { text: 'Sub point', y: 60, left: 110 },
      { text: 'Back to main', y: 80, left: 50 },
    ]);

    expect(text).toBe('Intro\n  Item one\n  Item two\n    Sub point\nBack to main');
  });

  it('detects indentation from the whole page when only the list is selected', () => {
    const { geo } = buildGeo([
      { text: 'Heading that is quite a bit wider here', y: 0, left: 50 },
      { text: 'Item one', y: 20, left: 80 },
      { text: 'Item two', y: 40, left: 80 },
    ]);

    const pageText = geo.pageText ?? '';
    const start = pageText.indexOf('Item one');
    const range: PageSelectionRange = { pageIndex: 0, startCharIndex: start, endCharIndex: pageText.length - 1 };

    expect(toPlainText(reflowSelection(pageText.slice(start), geo, range))).toBe('  Item one\n  Item two');
  });

  it('does not treat a far-right line as a list item', () => {
    // A right-positioned date sits far right but is not an indented list item.
    const blocks = reflowBlocks([
      { text: 'Date on the right', y: 0, left: 500 },
      { text: 'Body paragraph at the left margin here', y: 20, left: 50 },
      { text: 'More body text at the margin here', y: 40, left: 50 },
    ]);

    expect(blocks.every((block) => block.kind !== 'listItem')).toBe(true);
  });

  it('joins soft wraps in a narrow column against the margin of that column', () => {
    // The left column never reaches the page's right margin.
    const text = reflowText([
      { text: 'Left column line one word', y: 0, left: 50 },
      { text: 'wraps softly to the secon', y: 20, left: 50 },
      { text: 'line and then a third one', y: 40, left: 50 },
      { text: 'here.', y: 60, left: 50 },
      { text: 'Right column text that runs much wider acros', y: 0, left: 300 },
      { text: 'than the left column does here', y: 20, left: 300 },
      { text: 'and ends.', y: 40, left: 300 },
    ]);

    expect(text).toContain('Left column line one word wraps softly to the secon line and then a third one here.');
    expect(text).toContain('Right column text that runs much wider acros than the left column does here');
  });

  it('does not take a page number in the corner for a column of its own', () => {
    // Only one line sits right of the page number's left edge, so it is not a
    // gutter.
    const text = reflowText([
      { text: 'Body line one.', y: 0, left: 50 },
      { text: 'A longer body line here.', y: 20, left: 50 },
      { text: 'Short tail.', y: 40, left: 50 },
      { text: 'Side 2 av 2', y: 200, left: 500 },
    ]);

    expect(text).toContain('A longer body line here.\nShort tail.');
  });

  it('never joins a soft wrap into the head of the next column', () => {
    // The left column's last line fills its margin, but what follows it in
    // reading order starts at the top of the next column.
    const text = reflowText([
      { text: 'Left column first line ok', y: 0, left: 50 },
      { text: 'and a second line here to', y: 20, left: 50 },
      { text: 'fill out the whole column.', y: 40, left: 50 },
      { text: 'Right column heading', y: 0, left: 300 },
      { text: 'with body text under it here', y: 20, left: 300 },
      { text: 'that carries on a while.', y: 40, left: 300 },
    ]);

    expect(text).toContain('fill out the whole column.\nRight column heading');
  });

  it('detects a larger line as a heading and serializes it', () => {
    // Body text dominates the page so the baseline is the small size; the large
    // first line is a heading.
    const blocks = reflowBlocks([
      { text: 'Stor tittel', y: 0, left: 50, fontSize: 20 },
      { text: 'Forste linje', y: 20, left: 50, fontSize: 10 },
      { text: 'Andre linje', y: 40, left: 50, fontSize: 10 },
      { text: 'Tredje linje', y: 60, left: 50, fontSize: 10 },
    ]);

    expect(blocks[0]).toMatchObject({ kind: 'heading', headingLevel: 1 });
    expect(blocks[1]?.kind).toBe('paragraph');
    expect(toMarkdown(blocks).startsWith('# Stor tittel\n\n')).toBe(true);
    expect(toHtml(blocks).startsWith('<h1>Stor tittel</h1>')).toBe(true);
  });

  it('does not treat flattened form values as headings', () => {
    // Reproduces `pdf-skjema.pdf`: the page content sets a 1pt font and scales
    // it through the text matrix, so PDFium reports `fontSize: 1` for every
    // label while they render 11 units tall. Field values flattened out of
    // widget appearance streams report their true `fontSize: 10` and render 12
    // units tall. Sizing by the reported font size makes the values look 10x
    // larger than the page baseline; sizing by rendered height puts them
    // within 9% of it, which is what the eye sees.
    const label = { fontSize: 1, renderedHeight: 11 };
    const value = { fontSize: 10, renderedHeight: 12 };

    const blocks = reflowBlocks([
      { text: 'Virksomhetens navn', y: 0, left: 50, ...label },
      { text: 'Test AS', y: 20, left: 50, ...value },
      { text: 'Virksomhetens organisasjonsnummer', y: 40, left: 50, ...label },
      { text: '1234567890', y: 60, left: 50, ...value },
    ]);

    expect(blocks.every((block) => block.kind === 'paragraph')).toBe(true);
    expect(toMarkdown(blocks)).not.toContain('#');
    expect(toHtml(blocks)).not.toContain('<h');
  });

  it('inserts a space between two columns on the same line', () => {
    expect(
      columnText([
        [
          { text: 'Ola Nordmann', left: 50 },
          { text: '01.01.1970', left: 300 },
        ],
      ]),
    ).toBe('Ola Nordmann 01.01.1970');
  });

  it('does not split a word whose runs abut on the same line', () => {
    expect(
      columnText([
        [
          { text: 'Saks', left: 50 },
          { text: 'nummer', left: 50 + 4 * ADVANCE },
        ],
      ]),
    ).toBe('Saksnummer');
  });

  it('does not double a separator the page text already has', () => {
    expect(
      columnText([
        [
          { text: 'Navn ', left: 50 },
          { text: 'Fodselsdato', left: 300 },
        ],
      ]),
    ).toBe('Navn Fodselsdato');
  });

  it('marks a bold run as bold in the emphasis spans', () => {
    // All three short lines share the right margin, so they wrap-join into one
    // paragraph; the middle run is bold (weight 700 vs the 400 baseline).
    const markdown = toMarkdown(
      reflowBlocks([
        { text: 'aaaa', y: 0, left: 50 },
        { text: 'bbbb', y: 20, left: 50, bold: true },
        { text: 'cccc', y: 40, left: 50 },
      ]),
    );

    expect(markdown).toBe('aaaa **bbbb** cccc');
  });

  it('detects bold from the font name even when the weight is not set', () => {
    // Many PDFs embed a bold font (name contains "Bold") but report weight 400.
    const markdown = toMarkdown(
      reflowBlocks([
        { text: 'aaaa', y: 0, left: 50 },
        { text: 'bbbb', y: 20, left: 50, fontName: 'HOEPNL+Arial-BoldMT' },
        { text: 'cccc', y: 40, left: 50 },
      ]),
    );

    expect(markdown).toBe('aaaa **bbbb** cccc');
  });

  it('detects italic from the font name even when the italic flag is not set', () => {
    const markdown = toMarkdown(
      reflowBlocks([
        { text: 'aaaa', y: 0, left: 50 },
        { text: 'bbbb', y: 20, left: 50, fontName: 'Times-Oblique' },
        { text: 'cccc', y: 40, left: 50 },
      ]),
    );

    expect(markdown).toBe('aaaa *bbbb* cccc');
  });

  it('produces a nested Markdown list end-to-end from geometry', () => {
    const markdown = toMarkdown(
      reflowBlocks([
        { text: 'Vedtak i saken med en relativt lang overskrift her', y: 0, left: 50 },
        { text: 'Punkt en', y: 20, left: 80 },
        { text: 'Punkt to', y: 40, left: 80 },
        { text: 'Underpunkt a', y: 60, left: 110 },
        { text: 'Underpunkt b', y: 80, left: 110 },
      ]),
    );

    expect(markdown).toBe(
      [
        'Vedtak i saken med en relativt lang overskrift her',
        '',
        '- Punkt en',
        '- Punkt to',
        '  - Underpunkt a',
        '  - Underpunkt b',
      ].join('\n'),
    );
  });
});

const ROTATIONS: Rotation[] = [1, 2, 3];

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

// buildGeo lays glyphs out in upright reading space with these page extents.
const READING_W = 600;
const READING_H = 800;

/**
 * Map an upright reading-space rectangle into the device space of a page with
 * the given `/Rotate`. This is the mathematical inverse of reflow's internal
 * `toReadingSpace`, derived independently here so the round-trip actually
 * exercises the source transform rather than restating it.
 */
const readingToDevice = (r: Rect, rotation: Rotation, deviceWidth: number, deviceHeight: number): Rect => {
  if (rotation === 1) {
    return { x: deviceWidth - r.y - r.height, y: r.x, width: r.height, height: r.width };
  }

  if (rotation === 2) {
    return { x: deviceWidth - r.x - r.width, y: deviceHeight - r.y - r.height, width: r.width, height: r.height };
  }

  if (rotation === 3) {
    return { x: r.y, y: deviceHeight - r.x - r.width, width: r.height, height: r.width };
  }

  return r;
};

/** Rotate a whole upright geometry into a rotated page's device space. */
const rotateGeoToDevice = (geo: ScreenPageGeometry, rotation: Rotation): ScreenPageGeometry => {
  const swapped = rotation === 1 || rotation === 3;
  const deviceWidth = swapped ? READING_H : READING_W;
  const deviceHeight = swapped ? READING_W : READING_H;

  const runs: ScreenRun[] = geo.runs.map((run) => ({
    ...run,
    rect: readingToDevice(run.rect, rotation, deviceWidth, deviceHeight),
    glyphs: run.glyphs.map((glyph) => {
      const box = readingToDevice(
        { x: glyph.x, y: glyph.y, width: glyph.width, height: glyph.height },
        rotation,
        deviceWidth,
        deviceHeight,
      );

      return { ...glyph, x: box.x, y: box.y, width: box.width, height: box.height };
    }),
  }));

  return { ...geo, runs, pageWidth: deviceWidth, pageHeight: deviceHeight, pageRotation: rotation };
};

describe('reflowSelection on rotated pages', () => {
  // A heading, a body paragraph, and a bold indented list item — enough to
  // exercise structure (heading/list) and formatting (bold) together.
  const specs: LineSpec[] = [
    { text: 'Stor tittel', y: 0, left: 50, fontSize: 20 },
    { text: 'Vanlig innledning her', y: 30, left: 50, fontSize: 10 },
    { text: 'Uthevet punkt', y: 50, left: 90, fontSize: 10, bold: true },
  ];

  it('recovers the same structure and formatting as the upright page', () => {
    const { geo, range } = buildGeo(specs);
    const upright = reflowSelection(geo.pageText ?? '', geo, range);

    // Guard: the upright result is a meaningful mix, so the equality below is
    // not vacuously matching two degenerate outputs.
    expect(upright.some((block) => block.kind === 'heading')).toBe(true);
    expect(upright.some((block) => block.kind === 'listItem')).toBe(true);
    expect(upright.some((block) => block.spans.some((span) => span.bold))).toBe(true);

    for (const rotation of ROTATIONS) {
      const rotated = rotateGeoToDevice(geo, rotation);
      const blocks = reflowSelection(rotated.pageText ?? '', rotated, range);

      expect(blocks).toEqual(upright);
    }
  });
});
