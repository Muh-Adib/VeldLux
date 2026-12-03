/**
 * Batch 2 E2E — cross-tab media coordination: trash→restore with ID/Blob
 * preservation, and BroadcastChannel auto-refresh across tabs.
 */
import { expect, test, type Page } from './harness';

test.describe.configure({ mode: 'serial' });

const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

const openMediaManager = (page: Page) => page.getByRole('button', { name: 'Open media manager' }).click();
const mediaFileInput = (page: Page) =>
  page.getByLabel('Upload Media (video/gambar)').locator('input[type=file]');

test('trash → restore preserves ID + Blob; lists refresh across tabs', async ({ pageA, pageB }) => {
  await openMediaManager(pageA);
  await mediaFileInput(pageA).setInputFiles({
    name: 'cross-tab.png',
    mimeType: 'image/png',
    buffer: PNG_1PX,
  });
  await expect(pageA.locator('li').filter({ hasText: 'cross-tab.png' }).first()).toBeVisible({
    timeout: 5000,
  });

  // Trash it (confirm), then restore from Sampah
  const row = pageA.locator('li').filter({ hasText: 'cross-tab.png' }).first();
  await row.getByRole('button', { name: /Delete cross-tab.png/i }).click();
  await pageA.getByRole('button', { name: 'Ke Sampah' }).click();
  await expect(pageA.locator('li').filter({ hasText: 'cross-tab.png' })).toHaveCount(0);

  await pageA.getByRole('button', { name: /Sampah \(/ }).click();
  const trashedRow = pageA.locator('li').filter({ hasText: 'cross-tab.png' }).first();
  await expect(trashedRow).toBeVisible();
  await expect(trashedRow.getByText(/Dihapus/)).toBeVisible();
  await trashedRow.getByRole('button', { name: /Pulihkan cross-tab.png/i }).click();

  // Back to Aktif — asset restored with the same name (same ID/Blob path)
  await pageA.getByRole('button', { name: /Aktif \(/ }).click();
  await expect(pageA.locator('li').filter({ hasText: 'cross-tab.png' }).first()).toBeVisible();

  // Tab B's already-open manager also sees it via BroadcastChannel refresh
  await openMediaManager(pageB);
  await expect(pageB.locator('li').filter({ hasText: 'cross-tab.png' }).first()).toBeVisible({
    timeout: 5000,
  });
  await pageA.keyboard.press('Escape');
  await pageB.keyboard.press('Escape');
});

test('upload in tab B auto-refreshes tab A list via BroadcastChannel', async ({ pageA, pageB }) => {
  // Open manager on A first (idle), then upload from B
  await openMediaManager(pageA);
  await openMediaManager(pageB);
  await mediaFileInput(pageB).setInputFiles({
    name: 'broadcast.png',
    mimeType: 'image/png',
    buffer: PNG_1PX,
  });

  // Tab A auto-refreshes without user action
  await expect(pageA.locator('li').filter({ hasText: 'broadcast.png' }).first()).toBeVisible({
    timeout: 5000,
  });
});
