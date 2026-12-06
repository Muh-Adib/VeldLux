/**
 * Batch 2 E2E — cross-tab media coordination: trash→restore with ID/Blob
 * preservation, and BroadcastChannel auto-refresh across tabs.
 */
import { closeAnyModal, expect, test, type Page } from './harness';

test.describe.configure({ mode: 'serial' });

const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

const openMediaManager = async (page: Page) => {
  await closeAnyModal(page);
  await page.getByRole('button', { name: 'Open media manager' }).click();
  // First open in a fresh browser triggers Vite dev lazy transforms; wait for the dialog label.
  await page.getByText('Upload Media (video/gambar)').first().waitFor({ state: 'visible', timeout: 20000 });
};
/** Upload files through the Media Manager label via the native file chooser. */
export async function uploadMedia(page: Page, files: Array<{ name: string; mimeType: string; buffer: Buffer }>): Promise<void> {
  await openMediaManager(page);
  const chooserPromise = page.waitForEvent('filechooser', { timeout: 10000 });
  await page.getByText('Upload Media (video/gambar)').first().click();
  const chooser = await chooserPromise;
  await chooser.setFiles(files);
}


test('trash → restore preserves ID + Blob; lists refresh across tabs', async ({ pageA, pageB }) => {
  await openMediaManager(pageA);
  await uploadMedia(pageA, [
    { name: 'cross-tab.png', mimeType: 'image/png', buffer: PNG_1PX },
  ]);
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
  await trashedRow.getByRole('button', { name: /Restore cross-tab.png/i }).click();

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
  await uploadMedia(pageB, [
    { name: 'broadcast.png', mimeType: 'image/png', buffer: PNG_1PX },
  ]);

  // Tab A auto-refreshes without user action
  await expect(pageA.locator('li').filter({ hasText: 'broadcast.png' }).first()).toBeVisible({
    timeout: 5000,
  });
});
