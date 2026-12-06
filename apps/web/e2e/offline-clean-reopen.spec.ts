/**
 * Workstream E (F-10) & Workstream F (F-11) E2E — Multi-Cue Capture/Trigger,
 * Real Vector A4/A3 PDF Export Verification, and Brand-New Clean-Profile
 * Offline ZIP Reopen Round-Trip.
 */
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { closeAnyModal, expect, test } from './harness';

const BASE = process.env.VLX_E2E_BASE ?? 'http://127.0.0.1:5175';

test.describe.configure({ mode: 'serial' });

test('captures show cue, exports A4/A3 vector PDFs + ZIP, and reopens full project in a brand-new offline browser profile', async ({
  pageA,
}) => {
  const errorsA: string[] = [];
  pageA.on('pageerror', (e) => errorsA.push(e.message));

  await pageA.waitForSelector('canvas', { timeout: 20000 });
  await closeAnyModal(pageA);

  // 1. Customize Stage Datum & LED Wall
  await pageA.getByTestId('datum-label-input').fill('Stage Datum E2E');
  await pageA.getByTestId('add-led-wall-btn').click();
  await expect(pageA.getByTestId('led-wall-editor')).toContainText('12 cab');

  // 2. Step 6 Show & Walk -> Capture Multi-Cue look (F-10)
  await pageA.getByRole('button', { name: /6\s*Show & Walk/i }).click();
  await expect(pageA.getByTestId('show-cue-panel')).toBeVisible();
  const walkSliderBox = await pageA.getByRole('slider', { name: 'Walkthrough progress' }).boundingBox();
  const cuePanelBox = await pageA.getByTestId('show-cue-panel').boundingBox();
  expect(walkSliderBox).not.toBeNull();
  expect(cuePanelBox).not.toBeNull();
  expect(cuePanelBox!.y).toBeGreaterThanOrEqual(walkSliderBox!.y + walkSliderBox!.height - 2);
  await pageA.getByTestId('capture-cue-btn').click();
  await expect(pageA.locator('[data-testid^="cue-item-"]')).toHaveCount(1);

  // 3. Export real Vector A4 Rider PDF & A3 Engineering Plan PDF
  await pageA.getByTestId('topbar-export-menu-btn').click();
  const [dlA4] = await Promise.all([
    pageA.waitForEvent('download'),
    pageA.getByTestId('topbar-export-rider-pdf').click(),
  ]);
  const a4Text = readFileSync((await dlA4.path())!, 'latin1');
  expect(a4Text.startsWith('%PDF-1.4\n')).toBe(true);
  expect(a4Text).toContain('/MediaBox [0 0 595.28 841.89]');
  expect(a4Text).toContain('Stage Datum E2E');

  await pageA.getByTestId('topbar-export-menu-btn').click();
  const [dlA3] = await Promise.all([
    pageA.waitForEvent('download'),
    pageA.getByTestId('topbar-export-plan-pdf').click(),
  ]);
  const a3Text = readFileSync((await dlA3.path())!, 'latin1');
  expect(a3Text.startsWith('%PDF-1.4\n')).toBe(true);
  expect(a3Text).toContain('/MediaBox [0 0 1190.55 841.89]');
  expect(a3Text).toContain('Stage Datum E2E');

  // 4. Export deterministic Handoff ZIP (containing all 8 documents)
  await pageA.getByTestId('topbar-export-menu-btn').click();
  const [dlZip] = await Promise.all([
    pageA.waitForEvent('download'),
    pageA.getByTestId('topbar-export-handoff-zip').click(),
  ]);
  const zipPath = (await dlZip.path())!;
  const zipRaw = readFileSync(zipPath, 'latin1');
  expect(zipRaw).toContain('RIDER-A4.pdf');
  expect(zipRaw).toContain('PLAN-A3.pdf');
  expect(errorsA).toEqual([]);

  // 5. Open a BRAND-NEW clean browser profile (zero IndexedDB / localStorage), go offline, and reopen ZIP
  const cleanBrowser = await chromium.launch();
  const cleanCtx = await cleanBrowser.newContext({ acceptDownloads: true });
  const cleanPage = await cleanCtx.newPage();
  const cleanErrors: string[] = [];
  cleanPage.on('pageerror', (e) => cleanErrors.push(e.message));

  try {
    await cleanPage.goto(BASE);
    await cleanPage.waitForLoadState('networkidle');
    await cleanPage.waitForSelector('canvas', { timeout: 20000 });
    await closeAnyModal(cleanPage);

    // Ensure clean profile does NOT yet have Stage Datum E2E
    await expect(cleanPage.getByTestId('datum-label-input')).not.toHaveValue('Stage Datum E2E');

    // Switch clean profile completely offline!
    await cleanCtx.setOffline(true);

    // Import exported ZIP offline via TopBar file input
    await cleanPage.locator('input[accept=".json,.flx.json,.zip"]').setInputFiles({
      name: dlZip.suggestedFilename(),
      mimeType: 'application/zip',
      buffer: readFileSync(zipPath),
    });

    // Verify Stage Datum, LED Wall, and captured Show Cue restored 100% offline
    await expect(cleanPage.getByTestId('datum-label-input')).toHaveValue('Stage Datum E2E', {
      timeout: 10000,
    });
    await expect(cleanPage.getByTestId('led-wall-editor')).toContainText('12 cab');

    await cleanPage.getByRole('button', { name: /6\s*Show & Walk/i }).click();
    await expect(cleanPage.getByTestId('show-cue-panel')).toContainText('Cue 1');
    expect(cleanErrors).toEqual([]);
  } finally {
    await cleanCtx.close();
    await cleanBrowser.close();
  }
});
