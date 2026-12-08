import { chromium } from '@playwright/test';
import { expect, test } from './harness';

const BASE = process.env.VLX_E2E_BASE ?? 'http://127.0.0.1:5176';

test('Partisi Target 3D, Atmosfer & Hitung Proyektor applies projectors and updates simulation cleanly', async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  try {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByTestId('topbar-feasibility-btn').click();
    const modal = page.getByTestId('feasibility-planner-modal');
    await expect(modal).toBeVisible();

    await page.getByTestId('redetect-partitions-btn').click();
    const totalEl = page.getByTestId('planner-total-projectors');
    await expect(totalEl).toContainText('unit');

    // Switch lighting scenario to Bright Daylight -> must drop contrast grade to Tidak Terbaca
    await page.getByTestId('lighting-scenario-select').selectOption('bright-daylight');
    await page.getByTestId('atmosphere-preset-select').selectOption('humid-waterpark');
    await expect(page.getByTestId('planner-overall-verdict')).toContainText('Tidak Terbaca');

    // Switch to Dry Indoor + Dark Room + standard long-throw zoom, apply simulation environment
    await page.getByTestId('atmosphere-preset-select').selectOption('dry-indoor');
    await page.getByTestId('lighting-scenario-select').selectOption('dark-room');
    await page.getByTestId('planner-model-select').selectOption('epson-eb-l630u');
    await page.getByTestId('apply-sim-env-btn').click();
    await expect(page.getByTestId('planner-overall-verdict')).toContainText('Layak');

    const totalText = await totalEl.innerText();
    const expectedCount = Number.parseInt(totalText, 10);
    expect(expectedCount).toBeGreaterThan(0);

    await page.getByTestId('planner-apply-independent-btn').click();
    await expect(modal).toBeHidden();

    // Verify projectors were added cleanly in PlayDock / top summary
    await page.getByTestId('playdock-step-projectors').click();
    await expect(page.locator('text=Active Projectors:').locator('..')).toContainText(
      String(expectedCount),
    );
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
    await browser.close();
  }
});
