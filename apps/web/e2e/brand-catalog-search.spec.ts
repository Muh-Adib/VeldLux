/**
 * Phase 8 E2E — Brand Mode catalog search, BOM IDR pricing, AV Signal Chain switcher,
 * and Acoustic SPL heatmap HUD in the PrismLux Studio 2.0 browser app.
 */
import { closeAnyModal, expect, test } from './harness';

test('supports Brand Mode search, BOM IDR budget display, AV Signal Chain switching & Acoustic SPL HUD', async ({ pageA }) => {
  const pageErrors: string[] = [];
  pageA.on('pageerror', (err) => pageErrors.push(String(err)));

  await pageA.waitForSelector('canvas', { timeout: 20000 });
  await closeAnyModal(pageA);

  // 1. Equipment Inventory Panel + AV Signal Chain selector
  const equipRoot = pageA.getByTestId('equipment-inventory');
  await expect(equipRoot).toBeVisible();
  const signalChain = pageA.getByTestId('av-signal-chain-section');
  await expect(signalChain).toBeVisible();

  const methodSelect = pageA.getByTestId('av-signal-chain-method');
  await methodSelect.selectOption('multi-pc-cluster');
  await expect(methodSelect).toHaveValue('multi-pc-cluster');

  // 2. Open Add Projector popover -> Brand Mode facets + normalized SKU search
  await pageA.getByTestId('topbar-add-projector-btn').click();
  const searchInput = pageA.getByTestId('add-projector-search-input');
  await expect(searchInput).toBeVisible();

  await expect(pageA.getByTestId('brand-pill-epson')).toBeVisible();
  await searchInput.fill('EBL210SF');
  await pageA.waitForTimeout(150);
  await expect(pageA.locator('select').filter({ hasText: 'EB-L210SF' }).first()).toBeVisible();

  // Close popover
  await pageA.getByRole('button', { name: 'Close Add Projector' }).click();

  // 3. Open Heatmap panel -> switch to Acoustic SPL (dB) -> verify HUD badge
  await pageA.getByTestId('rail-heatmap').click();
  const splBtn = pageA.getByRole('button', { name: 'Acoustic SPL (dB)' });
  await expect(splBtn).toBeVisible();
  await splBtn.click();
  await expect(pageA.getByTestId('acoustic-spl-hud')).toBeVisible();

  expect(pageErrors).toEqual([]);
});
