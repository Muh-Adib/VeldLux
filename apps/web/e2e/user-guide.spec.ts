/**
 * In-app user guide: first-run tour (forced with ?tour=1 because Playwright sets navigator.webdriver,
 * which keeps the tour out of every other spec), skip persists, F1 opens Help, search, Esc closes.
 */
import { chromium, expect, test } from '@playwright/test';

const BASE = process.env.VLX_E2E_BASE ?? 'http://127.0.0.1:5175';

test('onboarding tour, F1 help search and keyboard close', async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  try {
    // Without ?tour=1 the automated browser never sees the tour.
    await page.goto(BASE);
    await page.waitForSelector('canvas', { timeout: 20_000 });
    await expect(page.getByTestId('onboarding-tour-modal')).toHaveCount(0);

    // Forced first run: tour appears, can step forward, then be skipped.
    await page.goto(`${BASE}/?tour=1`);
    await page.waitForSelector('canvas', { timeout: 20_000 });
    const tour = page.getByTestId('onboarding-tour-modal');
    await expect(tour).toBeVisible();
    await expect(tour).toContainText('Langkah 1 dari 6');
    await page.getByTestId('tour-next-btn').click();
    await expect(tour).toContainText('Rail alat');
    await expect(page.getByTestId('tour-highlight')).toBeVisible();
    await page.getByTestId('tour-skip-btn').click();
    await expect(tour).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('veldlux_onboarding_tour_completed'))).toBe('true');

    // F1 opens Help; search narrows topics; content renders without raw markdown markers.
    await page.keyboard.press('F1');
    const help = page.getByTestId('help-panel-modal');
    await expect(help).toBeVisible();
    await page.getByTestId('help-search-input').fill('terminator');
    await expect(page.getByTestId('help-topic-item-rules-dmx')).toBeVisible();
    await expect(page.getByTestId('help-topic-item-shortcuts')).toHaveCount(0);
    await page.getByTestId('help-topic-item-rules-dmx').click();
    const detail = page.getByTestId('help-topic-detail');
    await expect(detail).toContainText('120 Ω');
    expect(await detail.innerText()).not.toContain('**');

    // Esc closes Help; the TopBar button reopens it and the tour can be restarted.
    await page.keyboard.press('Escape');
    await expect(help).toHaveCount(0);
    await page.getByTestId('topbar-help-btn').click();
    await expect(help).toBeVisible();
    await page.getByTestId('help-restart-tour-btn').click();
    await expect(tour).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tour).toHaveCount(0);

    expect(pageErrors).toEqual([]);
  } finally {
    await browser.close();
  }
});
