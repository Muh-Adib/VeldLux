/**
 * Playwright E2E — Batch 2 browser QA for F-04 persistence, cross-tab media
 * safety, and quota/trash/restore flows.
 *
 * Worker-scoped: ONE BrowserContext with TWO pages (A & B) shared across all
 * serial tests — matching real multi-tab studio usage (shared IndexedDB,
 * localStorage, Web Locks, BroadcastChannel).
 */
import {
  chromium,
  expect as baseExpect,
  test as base,
  type BrowserContext,
  type Page,
} from '@playwright/test';

const BASE = process.env.VLX_E2E_BASE ?? 'http://127.0.0.1:5175';

export const expect = baseExpect;

/** Ensure no modal dialog is left open from a previous serial test. */
export async function closeAnyModal(page: Page): Promise<void> {
  const closeBtn = page.getByRole('button', { name: /Close (projects dialog|media manager)/ });
  while ((await closeBtn.count()) > 0 && (await closeBtn.first().isVisible())) {
    await closeBtn.first().click();
    await page.waitForTimeout(150);
  }
}

export const test = base.extend<{
  sharedContext: BrowserContext;
  pageA: Page;
  pageB: Page;
}>({
  sharedContext: [
    async ({ browser: _b }, use) => {
      const browser = await chromium.launch();
      const context = await browser.newContext();
      await use(context);
      await browser.close();
    },
    { scope: 'worker' },
  ],
  pageA: [
    async ({ sharedContext }, use) => {
      const page = await sharedContext.newPage();
      await page.goto(BASE);
      await page.waitForLoadState('networkidle');
      await use(page);
    },
    { scope: 'worker' },
  ],
  pageB: [
    async ({ sharedContext }, use) => {
      const page = await sharedContext.newPage();
      await page.goto(BASE);
      await page.waitForLoadState('networkidle');
      await use(page);
    },
    { scope: 'worker' },
  ],
});

/** "+ Perangkat" → category tab → catalog model (by specId; `generic-fog` for the generic fog). */
export async function addCatalogDevice(
  page: Page,
  tab: 'display' | 'lighting' | 'atmosphere' | 'audio' | 'control-power',
  optionKey: string,
): Promise<void> {
  await page.getByTestId('add-equipment-btn').click();
  await page.getByTestId(`add-equipment-tab-${tab}`).click();
  await page.getByTestId(`add-equipment-option-${optionKey}`).click();
  await baseExpect(page.getByRole('dialog', { name: 'Tambah Perangkat Produksi' })).toBeHidden();
}
