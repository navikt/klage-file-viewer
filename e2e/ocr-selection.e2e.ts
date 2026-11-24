import { assertPdfContainsText, dragAcrossPage, SINGLE_PDF_URL, waitForContent } from '@e2e/helpers';
import { expect, type Locator, type Page, test } from '@playwright/test';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const IMAGE_URL = '/?files=file%3AOCR-test.png';
// Light grey text on grey paper, which local (Sauvola) thresholding loses entirely.
const FADED_IMAGE_URL = '/?files=file%3Adeg-faded.png';
const MIXED_PDF_URL = `/?files=${encodeURIComponent('file:Blandet innhold.pdf')}`;
const MARKER_HIGHLIGHT_SELECTOR = '[data-klage-file-viewer-marker-highlight]';
const OCR_STATUS_SELECTOR = '[data-klage-file-viewer-ocr-status]';
const OCR_STATUS_ATTRIBUTE = 'data-klage-file-viewer-ocr-status';
const OCR_WORD_SELECTOR = '[data-klage-file-viewer-ocr-words] [data-confidence]';
const SIDEWAYS_IMAGE_URL = `/?files=${encodeURIComponent('file:OCR-test (sidelengs).png')}`;
const AUTO_ROTATE_SWITCH_NAME = 'Roter skannede sider automatisk';

/** Text recognition runs in the background, so the first drags may find nothing to select. */
const OCR_TIMEOUT = 30_000;

const IMAGE_TEXT_REGEX = /^Vedtak om klage\nKlagen gjelder .* vedtaket skal oppheves\.$/s;
const SECOND_LINE_END_REGEX = /tilbakekreving av$/;
const MIXED_PDF_TEXT_REGEX = /^Vedlegg til klage\n.*KVITTERING.*Referanse: 7781-4420.*kan markeres uten OCR\.$/s;

const WHOLE_PAGE = { startX: 0.02, startY: 0.02, endX: 0.98, endY: 0.98 };
const WHOLE_PAGE_REVERSED = { startX: 0.98, startY: 0.98, endX: 0.02, endY: 0.02 };
// Text turned a quarter turn counter-clockwise reads from the bottom-left corner to the top-right corner.
const WHOLE_SIDEWAYS_PAGE = { startX: 0.02, startY: 0.98, endX: 0.98, endY: 0.02 };

/** Copies of OCR-test.png that are turned, dragged across from where their text starts. */
const ROTATED_FILES = [
  { fileName: 'OCR-test (sidelengs).png', description: 'a sideways image', drag: WHOLE_SIDEWAYS_PAGE },
  { fileName: 'OCR-test (opp ned).png', description: 'an upside-down image', drag: WHOLE_PAGE_REVERSED },
  { fileName: 'OCR-test (skannet sidelengs).pdf', description: 'a sideways scanned PDF', drag: WHOLE_SIDEWAYS_PAGE },
  { fileName: 'OCR-test (rotert 90).pdf', description: 'a PDF page rotated 90°', drag: WHOLE_PAGE },
  { fileName: 'OCR-test (rotert 180).pdf', description: 'a PDF page rotated 180°', drag: WHOLE_PAGE },
];

// Along the last line of a stamp, "Saksnummer 2024-55120", in the direction it reads.
const STAMP_TEXT = 'Saksnummer 2024-55120';
const UPWARD_STAMP_LINE = { startX: 0.837, startY: 0.925, endX: 0.837, endY: 0.75 };
const DOWNWARD_STAMP_LINE = { startX: 0.131, startY: 0.545, endX: 0.131, endY: 0.71 };

/** Upright pages with stamps turned sideways. */
const STAMP_LINES = [
  {
    fileName: 'mixed-small-sideways-image.pdf',
    description: 'a sideways stamp',
    drag: UPWARD_STAMP_LINE,
    text: STAMP_TEXT,
  },
  {
    fileName: 'mixed-two-sideways-images.pdf',
    description: 'a stamp reading upwards next to one reading downwards',
    drag: UPWARD_STAMP_LINE,
    text: STAMP_TEXT,
  },
  {
    fileName: 'mixed-two-sideways-images.pdf',
    description: 'a stamp reading downwards next to one reading upwards',
    drag: DOWNWARD_STAMP_LINE,
    text: STAMP_TEXT,
  },
  {
    fileName: 'mixed-sideways-image-beside-text.pdf',
    description: 'a sideways stamp beside PDF text',
    drag: { ...UPWARD_STAMP_LINE, startX: 0.648, endX: 0.648 },
    text: STAMP_TEXT,
  },
  {
    fileName: 'scan-with-sideways-stamp.pdf',
    description: 'a sideways stamp on a scanned page',
    drag: { startX: 0.872, startY: 0.995, endX: 0.872, endY: 0.74 },
    // The scan cuts off the first letter.
    text: STAMP_TEXT.slice(1),
  },
];

// The second line of OCR-test.png, "Klagen gjelder tilbakekreving av", in fractions of the image.
const SECOND_LINE_Y = 0.31;
const INSIDE_SECOND_LINE_X = 0.25;

type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

/** The corner of the shown page nearest the first word OCR found. */
const getFirstWordCorner = async (page: Page): Promise<Corner> => {
  const tag = page.locator(OCR_STATUS_SELECTOR);
  await expect(tag).toHaveAttribute(OCR_STATUS_ATTRIBUTE, 'found', { timeout: OCR_TIMEOUT });
  await tag.hover();

  const pageBox = await getBox(page.locator('[data-klage-file-viewer-page-content]').first());
  const wordBox = await getBox(page.locator(OCR_WORD_SELECTOR).first());
  await page.mouse.move(0, 0);

  const vertical = wordBox.y + wordBox.height / 2 < pageBox.y + pageBox.height / 2 ? 'top' : 'bottom';
  const horizontal = wordBox.x + wordBox.width / 2 < pageBox.x + pageBox.width / 2 ? 'left' : 'right';

  return `${vertical}-${horizontal}`;
};

const getBox = async (locator: Locator): Promise<Box> => {
  const box = await locator.boundingBox();

  if (box === null) {
    throw new Error('Element has no bounding box');
  }

  return box;
};

const rotatePage = (page: Page) =>
  page.getByRole('button', { name: 'Roter side 1 mot klokken' }).click({ force: true });

const waitForOcrSelection = async (page: Page): Promise<string> => {
  await expect.poll(async () => dragAcrossPage(page, WHOLE_PAGE), { timeout: OCR_TIMEOUT }).not.toBe('');

  return dragAcrossPage(page, WHOLE_PAGE);
};

const getStoredHighlightSources = (page: Page, url: string): Promise<string[]> =>
  page.evaluate(
    (key) =>
      JSON.parse(localStorage.getItem(key) ?? '{"highlights":[]}').highlights.map(
        (highlight: { source: string }) => highlight.source,
      ),
    `klage-file-viewer/${Buffer.from(url).toString('base64url')}/highlights`,
  );

test.describe('OCR text selection', () => {
  // Whole-page drags start and end near the page corners, which must be inside the viewport.
  test.use({ viewport: { width: 1280, height: 2000 } });
  test.beforeEach(() => test.setTimeout(60_000));

  test('selects the same image text in both drag directions', async ({ page }) => {
    await page.goto(IMAGE_URL);
    await waitForContent(page);

    const forward = await waitForOcrSelection(page);

    expect(forward).toMatch(IMAGE_TEXT_REGEX);
    expect(await dragAcrossPage(page, WHOLE_PAGE_REVERSED)).toBe(forward);
  });

  test('reads the text of a faded image', async ({ page }) => {
    await page.goto(FADED_IMAGE_URL);
    await waitForContent(page);

    expect(await waitForOcrSelection(page)).toMatch(IMAGE_TEXT_REGEX);
  });

  test.describe('without automatic rotation', () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem('klage-file-viewer/settings/auto-rotate', 'false'));
    });

    for (const { fileName, description, drag } of ROTATED_FILES) {
      test(`reads the text of ${description} in the right direction`, async ({ page }) => {
        await page.goto(`/?files=${encodeURIComponent(`file:${fileName}`)}`);
        await waitForContent(page);

        await expect.poll(async () => dragAcrossPage(page, drag), { timeout: OCR_TIMEOUT }).toMatch(IMAGE_TEXT_REGEX);
      });
    }
  });

  test.describe('automatic rotation', () => {
    for (const { fileName, description } of ROTATED_FILES) {
      test(`shows ${description} upright`, async ({ page }) => {
        await page.goto(`/?files=${encodeURIComponent(`file:${fileName}`)}`);
        await waitForContent(page);

        expect(await getFirstWordCorner(page)).toBe('top-left');
      });
    }

    test('turns on from the automatic rotation and remembers it', async ({ page }) => {
      await page.goto(SIDEWAYS_IMAGE_URL);
      await waitForContent(page);
      expect(await getFirstWordCorner(page)).toBe('top-left');

      // One turn back shows the image as it is, which must be remembered even though it is no rotation.
      await rotatePage(page);
      expect(await getFirstWordCorner(page)).toBe('bottom-left');

      await page.reload();
      await waitForContent(page);
      expect(await getFirstWordCorner(page)).toBe('bottom-left');
    });

    test('shows files as they are when turned off', async ({ page }) => {
      await page.goto(SIDEWAYS_IMAGE_URL);
      await waitForContent(page);
      expect(await getFirstWordCorner(page)).toBe('top-left');

      await page.getByRole('button', { name: 'Innstillinger' }).click();
      await page.getByRole('checkbox', { name: AUTO_ROTATE_SWITCH_NAME }).uncheck();
      await page.keyboard.press('Escape');

      expect(await getFirstWordCorner(page)).toBe('bottom-left');
    });
  });

  for (const { fileName, description, drag, text } of STAMP_LINES) {
    test(`reads ${description} without noise`, async ({ page }) => {
      await page.goto(`/?files=${encodeURIComponent(`file:${fileName}`)}`);
      await waitForContent(page);

      await expect.poll(async () => dragAcrossPage(page, drag), { timeout: OCR_TIMEOUT }).toBe(text);
    });
  }

  test('follows the pointer when dragging outside the text lines', async ({ page }) => {
    await page.goto(IMAGE_URL);
    await waitForContent(page);
    await waitForOcrSelection(page);

    const start = { startX: INSIDE_SECOND_LINE_X, startY: SECOND_LINE_Y };
    const beyondLineEnd = await dragAcrossPage(page, { ...start, endX: 0.98, endY: SECOND_LINE_Y });
    const belowText = await dragAcrossPage(page, { ...start, endX: INSIDE_SECOND_LINE_X, endY: 0.95 });

    expect(beyondLineEnd).toMatch(SECOND_LINE_END_REGEX);
    expect(beyondLineEnd).not.toContain('Klagen');
    // Below the text, the selection ends on the last line under the pointer — not at the end of the text.
    expect(belowText).toContain('Klageinstansen har kommet til at vedtaket');
    expect(belowText).not.toContain('oppheves');
  });

  test('marks image text as OCR highlights', async ({ page }) => {
    await page.goto(IMAGE_URL);
    await waitForContent(page);
    await waitForOcrSelection(page);

    await page.getByRole('button', { name: 'Markeringstusj' }).click();
    await dragAcrossPage(page, WHOLE_PAGE);

    await expect(page.locator(MARKER_HIGHLIGHT_SELECTOR).first()).toBeVisible();
    expect(await getStoredHighlightSources(page, '/OCR-test.png')).toEqual(['ocr']);
  });

  test('removes a clicked highlight on a rotated image', async ({ page }) => {
    await page.goto(IMAGE_URL);
    await waitForContent(page);
    await waitForOcrSelection(page);

    await rotatePage(page);
    await page.getByRole('button', { name: 'Markeringstusj' }).click();
    await dragAcrossPage(page, WHOLE_PAGE);

    const highlight = page.locator(MARKER_HIGHLIGHT_SELECTOR).first();
    await expect(highlight).toBeVisible();
    const box = await highlight.boundingBox();

    if (box === null) {
      throw new Error('Highlight has no bounding box');
    }

    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

    await expect(page.locator(MARKER_HIGHLIGHT_SELECTOR)).toHaveCount(0);
  });

  test('turns an image counter-clockwise', async ({ page }) => {
    await page.goto(IMAGE_URL);
    await waitForContent(page);
    expect(await getFirstWordCorner(page)).toBe('top-left');

    await rotatePage(page);

    expect(await getFirstWordCorner(page)).toBe('bottom-left');
  });

  test('finds image text when searching', async ({ page }) => {
    await page.goto(IMAGE_URL);
    await waitForContent(page);
    await waitForOcrSelection(page);

    await assertPdfContainsText(page, 'januar 2024');
  });

  test('selects PDF text and OCR text on the same page in reading order', async ({ page }) => {
    await page.goto(MIXED_PDF_URL);
    await waitForContent(page);

    await expect.poll(async () => dragAcrossPage(page, WHOLE_PAGE), { timeout: OCR_TIMEOUT }).toContain('KVITTERING');

    const copied = await dragAcrossPage(page, WHOLE_PAGE_REVERSED);

    expect(copied).toMatch(MIXED_PDF_TEXT_REGEX);
  });

  test('marks PDF text and OCR text on the same page as one mixed highlight', async ({ page }) => {
    await page.goto(MIXED_PDF_URL);
    await waitForContent(page);

    await expect.poll(async () => dragAcrossPage(page, WHOLE_PAGE), { timeout: OCR_TIMEOUT }).toContain('KVITTERING');

    await page.getByRole('button', { name: 'Markeringstusj' }).click();
    await dragAcrossPage(page, WHOLE_PAGE);

    await expect(page.locator(MARKER_HIGHLIGHT_SELECTOR).first()).toBeVisible();
    expect(await getStoredHighlightSources(page, '/Blandet innhold.pdf')).toEqual(['mixed']);
  });

  test('tells Tesseract the resolution of the images it reads', async ({ page }) => {
    const warnings: string[] = [];
    page.on('console', (message) => {
      warnings.push(message.text());
    });

    await page.goto(IMAGE_URL);
    await waitForContent(page);
    await expect(page.locator(OCR_STATUS_SELECTOR)).toHaveAttribute(OCR_STATUS_ATTRIBUTE, 'found', {
      timeout: OCR_TIMEOUT,
    });

    expect(warnings.filter((warning) => warning.includes('Invalid resolution'))).toEqual([]);
  });

  test.describe('OCR tag', () => {
    test('shows that recognition is in progress, then that text was found', async ({ page }) => {
      await page.goto(IMAGE_URL);
      await waitForContent(page);

      const tag = page.locator(OCR_STATUS_SELECTOR);
      await expect(tag).toHaveAttribute(OCR_STATUS_ATTRIBUTE, 'loading');
      await expect(tag).toHaveAttribute(OCR_STATUS_ATTRIBUTE, 'found', { timeout: OCR_TIMEOUT });
    });

    test('shows that no text was found in a PDF with only PDF text', async ({ page }) => {
      await page.goto(SINGLE_PDF_URL);
      await waitForContent(page);

      await expect(page.locator(OCR_STATUS_SELECTOR)).toHaveAttribute(OCR_STATUS_ATTRIBUTE, 'not-found', {
        timeout: OCR_TIMEOUT,
      });
    });

    test('shows that recognition failed', async ({ page }) => {
      await page.route('**/tesseract/**', (route) => route.abort());
      await page.goto(IMAGE_URL);
      await waitForContent(page);

      await expect(page.locator(OCR_STATUS_SELECTOR)).toHaveAttribute(OCR_STATUS_ATTRIBUTE, 'failed', {
        timeout: OCR_TIMEOUT,
      });
    });

    test('shows which words come from OCR while hovered', async ({ page }) => {
      await page.goto(MIXED_PDF_URL);
      await waitForContent(page);

      const tag = page.locator(OCR_STATUS_SELECTOR);
      const ocrWords = page.locator('[data-klage-file-viewer-ocr-words] [data-confidence]');
      await expect(tag).toHaveAttribute(OCR_STATUS_ATTRIBUTE, 'found', { timeout: OCR_TIMEOUT });
      await expect(ocrWords).toHaveCount(0);

      await tag.hover();
      await expect(ocrWords.first()).toBeVisible();

      await page.mouse.move(0, 0);
      await expect(ocrWords).toHaveCount(0);
    });

    test('shows that recognition is turned off, and recognises text when turned back on', async ({ page }) => {
      await page.goto(IMAGE_URL);
      await waitForContent(page);

      const tag = page.locator(OCR_STATUS_SELECTOR);
      const ocrSwitch = page.getByRole('checkbox', { name: 'Tekstgjenkjenning (OCR)' });

      await page.getByRole('button', { name: 'Innstillinger' }).click();
      await ocrSwitch.uncheck();
      await expect(tag).toHaveAttribute(OCR_STATUS_ATTRIBUTE, 'disabled');

      await page.reload();
      await waitForContent(page);
      await expect(tag).toHaveAttribute(OCR_STATUS_ATTRIBUTE, 'disabled');

      await page.getByRole('button', { name: 'Innstillinger' }).click();
      await ocrSwitch.check();
      await expect(tag).toHaveAttribute(OCR_STATUS_ATTRIBUTE, 'found', { timeout: OCR_TIMEOUT });
    });
  });
});
