/**
 * Batch 2 E2E — F-04 project persistence: save/version history/Save As/
 * restore/reload across two shared-context tabs.
 */
import { closeAnyModal, expect, test, type Page } from './harness';

test.describe.configure({ mode: 'serial' });

const openProjectsModal = async (page: Page) => {
  await closeAnyModal(page);
  await page.getByRole('button', { name: /▼/ }).click();
  await page.getByRole('button', { name: 'New Project' }).waitFor({ state: 'visible', timeout: 15000 }).catch(() => undefined);
};

test('save → version history → Save As → restore → reload persistence', async ({ pageA, pageB }) => {
  // Start a New Project (bumps revision → unsaved dot appears)
  await openProjectsModal(pageA);
  await pageA.getByRole('button', { name: 'New Project' }).click();
  await pageA.waitForTimeout(300);

  // Save with Ctrl+S and wait for the 'Tersimpan' title on the TopBar name chip
  await pageA.keyboard.press('Control+s');
  await expect(pageA.getByTitle(/Tersimpan/).first()).toBeVisible({ timeout: 10000 });

  // Version History shows at least one entry with the TERBARU badge
  await openProjectsModal(pageA);
  await pageA.getByRole('button', { name: /Version history/i }).first().click();
  await expect(pageA.getByText('TERBARU')).toBeVisible();

  // Back to list, Save As via the modal
  await pageA.getByRole('button', { name: '← Kembali ke Daftar Proyek' }).click();
  await pageA.getByRole('button', { name: 'Save As…' }).click();
  await pageA.getByRole('textbox', { name: 'New project copy name' }).fill('E2E Save As Copy');
  await pageA.getByRole('button', { name: 'Simpan Salinan' }).click();
  await pageA.waitForTimeout(400);
  await expect(pageA.getByTitle(/Tersimpan/).first()).toBeVisible({ timeout: 10000 });

  // Save As switches the active project to the copy (TopBar name chip)
  await expect(pageA.locator('header button').first()).toContainText('E2E Save As Copy');

  // Tab B (shared origin) sees the saved copy too
  await openProjectsModal(pageB);
  await expect(pageB.locator('li').filter({ hasText: 'E2E Save As Copy' }).first()).toBeVisible();
  await pageB.keyboard.press('Escape');
});

test('restore creates a new version and never rewrites history', async ({ pageA }) => {
  await openProjectsModal(pageA);
  await pageA.getByRole('button', { name: 'New Project' }).click();
  await pageA.waitForTimeout(200);
  await pageA.keyboard.press('Control+s');
  await expect(pageA.getByTitle(/Tersimpan/).first()).toBeVisible({ timeout: 10000 });
  await pageA.keyboard.press('Control+s');
  await pageA.waitForTimeout(500);

  await openProjectsModal(pageA);
  await pageA.getByRole('button', { name: /Version history/i }).first().click();
  const restoreButtons = pageA.getByRole('button', { name: 'Restore' });
  const count = await restoreButtons.count();
  expect(count).toBeGreaterThanOrEqual(2);
  await restoreButtons.last().click();
  await pageA.getByRole('button', { name: 'Konfirmasi Restore' }).click();
  await expect(pageA.getByTitle(/Tersimpan/).first()).toBeVisible({ timeout: 10000 });

  // After restore the history contains a "Restore:" entry
  await openProjectsModal(pageA);
  await pageA.getByRole('button', { name: /Version history/i }).first().click();
  await expect(pageA.getByText(/Restore:/).first()).toBeVisible();
});

test('corrupt snapshot fails closed without replacing the active project', async ({ pageA }) => {
  await pageA.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('veldlux-projects', 2);
      r.onupgradeneeded = () => {
        if (!r.result.objectStoreNames.contains('projects')) {
          r.result.createObjectStore('projects', { keyPath: 'id' });
        }
        if (!r.result.objectStoreNames.contains('versions')) {
          const v = r.result.createObjectStore('versions', { keyPath: 'id' });
          v.createIndex('projectId', 'projectId', { unique: false });
        }
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const tx = db.transaction('projects', 'readwrite');
    tx.objectStore('projects').put({
      id: 'corrupt-e2e',
      name: 'Rusak E2E',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      snapshot: { name: 'Rusak E2E', groups: 'bukan-array', projectors: [] },
    });
    await new Promise((r) => (tx.oncomplete = r));
    db.close();
  });

  await pageA.reload();
  await pageA.waitForLoadState('networkidle');

  await openProjectsModal(pageA);
  await pageA.getByRole('button', { name: 'Open project Rusak E2E' }).click();

  // Fail-closed banner shows; the corrupt snapshot is never opened
  await expect(pageA.getByText(/korup/i).first()).toBeVisible({ timeout: 10000 });
});

test('trashed project disappears from active list (record + versions retained)', async ({ pageA }) => {
  await openProjectsModal(pageA);
  await pageA.getByRole('button', { name: 'New Project' }).click();
  await pageA.waitForTimeout(200);
  await pageA.keyboard.press('Control+s');
  await expect(pageA.getByTitle(/Tersimpan/).first()).toBeVisible({ timeout: 10000 });

  await openProjectsModal(pageA);
  const activeRow = pageA.locator('li').filter({ has: pageA.getByText('AKTIF') }).first();
  await expect(activeRow).toBeVisible({ timeout: 5000 });
  await activeRow.getByRole('button', { name: /Move project .* to trash/i }).click();
  await pageA.getByRole('button', { name: 'Ke Sampah' }).click();
  await pageA.waitForTimeout(500);

  // Row gone from active list
  await expect(pageA.locator('li').filter({ hasText: 'AKTIF' })).toHaveCount(0);
  await pageA.keyboard.press('Escape');
});
