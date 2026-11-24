import { dragAcrossPage, getCopyTarget, SINGLE_PDF_URL, waitForPdfRendered } from '@e2e/helpers';
import { expect, test } from '@playwright/test';

const FIRST_PAGE_SELECTION = { startX: 0.1, startY: 0.1, endX: 0.9, endY: 0.3 };

test.describe('text selection', () => {
  test('extends the selection onto another page with Shift-click', async ({ page }) => {
    await page.goto(SINGLE_PDF_URL);
    await waitForPdfRendered(page);

    await expect.poll(async () => dragAcrossPage(page, FIRST_PAGE_SELECTION), { timeout: 10_000 }).not.toBe('');
    const firstPageText = await getCopyTarget(page).evaluate((element) => element.textContent ?? '');

    const secondPage = page.locator('[data-klage-file-viewer-page-content]').nth(1);
    await secondPage.scrollIntoViewIfNeeded();
    const box = await secondPage.boundingBox();

    if (box === null) {
      throw new Error('Second page content bounding box not available');
    }

    await secondPage.click({ modifiers: ['Shift'], position: { x: box.width / 2, y: box.height / 2 } });

    const copiedText = (): Promise<string> => getCopyTarget(page).evaluate((element) => element.textContent ?? '');

    await expect.poll(async () => (await copiedText()).length).toBeGreaterThan(firstPageText.length);
    expect(await copiedText()).toContain(firstPageText.slice(0, 20));
  });
});
