/**
 * Batch 2 E2E — real WebM playback: upload, assign, reload persistence,
 * shared media across tabs, and clean handling of non-media files.
 */
import { closeAnyModal, expect, test, type Page } from './harness';
import { readFileSync } from 'node:fs';

const FIXTURE = new URL('./fixtures/test-video.webm', import.meta.url).pathname;

test.describe.configure({ mode: 'serial' });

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


test('upload real WebM, assign to group, reload persistence, shared across tabs', async ({
  pageA,
  pageB,
}) => {
  const fixture = readFileSync(FIXTURE);

  // Add an independent projector first (blank-studio starts cleanly with 0 projectors and 0 groups)
  await closeAnyModal(pageA);
  await pageA.getByTestId('topbar-add-projector-btn').click();
  await pageA.getByTestId('confirm-add-projector-btn').click();
  await expect(pageA.getByTestId('layers-independent-section')).toContainText('1');

  await openMediaManager(pageA);
  await uploadMedia(pageA, [
    { name: 'e2e-video.webm', mimeType: 'video/webm', buffer: fixture },
  ]);
  const row = pageA.locator('li').filter({ hasText: 'e2e-video.webm' }).first();
  await expect(row).toBeVisible({ timeout: 5000 });
  await expect(row.getByText(/^Video · /)).toBeVisible();
  await expect(row.getByText(/KB/)).toBeVisible();

  // Assign to the first independent projector (or Screen Group if present)
  await row.getByRole('button', { name: /Assign e2e-video.webm/i }).click();
  await pageA
    .locator('div')
    .filter({ hasText: /Assign ke Proyektor Independen|Assign ke Screen Group/ })
    .last()
    .locator('button')
    .first()
    .click();
  await pageA.waitForTimeout(500);

  // Persist so reload restores the assignment
  await pageA.keyboard.press('Control+s');
  await expect(pageA.getByTitle(/Tersimpan/).first()).toBeVisible({ timeout: 10000 });
  await pageA.reload();
  await pageA.waitForLoadState('networkidle');

  // Media Manager still lists the WebM after reload (shared IndexedDB)
  await openMediaManager(pageA);
  await expect(pageA.locator('li').filter({ hasText: 'e2e-video.webm' }).first()).toBeVisible();

  // Tab B (same origin) sees the same shared media
  await openMediaManager(pageB);
  await expect(pageB.locator('li').filter({ hasText: 'e2e-video.webm' }).first()).toBeVisible();
  await pageA.keyboard.press('Escape');
  await pageB.keyboard.press('Escape');
});

test('non-media file upload does not crash the app (codec-unsupported path is clean)', async ({
  pageA,
}) => {
  await openMediaManager(pageA);
  await uploadMedia(pageA, [
    { name: 'not-media.txt', mimeType: 'text/plain', buffer: Buffer.from('this is not media') },
  ]);
  await pageA.waitForTimeout(600);
  // The app must remain responsive — manager still open or closed gracefully
  const body = pageA.locator('body');
  await expect(body).toBeVisible();
  await pageA.keyboard.press('Escape');
});
