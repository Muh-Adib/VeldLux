/**
 * Workstream C (Phase 6) E2E — Desktop Viewport Responsiveness (1280x800 & 1440x900),
 * Modal Viewport Bounds + Escape Dismiss, Keyboard Focus Traversal, and Performance Baseline.
 */
import { chromium } from '@playwright/test';
import { closeAnyModal, expect, test } from './harness';

const BASE = process.env.VLX_E2E_BASE ?? 'http://127.0.0.1:5175';

for (const vp of [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
]) {
  test(`desktop responsiveness, modals, keyboard nav & perf baseline at ${vp.width}x${vp.height}`, async () => {
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));

    try {
      const t0 = Date.now();
      await page.goto(BASE);
      await page.waitForSelector('canvas', { timeout: 20000 });
      await closeAnyModal(page);
      const loadMs = Date.now() - t0;

      // 1. Primary layout geometry & non-overlapping check
      const headerBox = await page.locator('header').boundingBox();
      const canvasBox = await page.locator('canvas').boundingBox();
      const inspectorBox = await page
        .locator('aside[aria-label="Venue and Environment Inspector"]')
        .boundingBox();
      const dockBox = await page
        .locator('section[aria-label="Play Dock mapping pipeline"]')
        .boundingBox();

      expect(headerBox).not.toBeNull();
      expect(canvasBox).not.toBeNull();
      expect(inspectorBox).not.toBeNull();
      expect(dockBox).not.toBeNull();

      expect(headerBox!.height).toBeGreaterThan(30);
      expect(canvasBox!.width).toBeGreaterThan(300);
      expect(canvasBox!.height).toBeGreaterThan(200);
      expect(inspectorBox!.width).toBeGreaterThan(200);
      expect(dockBox!.height).toBeGreaterThan(100);

      // Zero vertical overlap between TopBar, Canvas, and PlayDock
      expect(headerBox!.y + headerBox!.height).toBeLessThanOrEqual(canvasBox!.y + 2);
      expect(canvasBox!.y + canvasBox!.height).toBeLessThanOrEqual(dockBox!.y + 2);
      expect(dockBox!.y + dockBox!.height).toBeLessThanOrEqual(vp.height + 2);

      // 2. Account Settings modal fits cleanly inside viewport & closes on Escape
      await page.getByTestId('open-settings-btn').click();
      const settingsDialog = page.getByTestId('settings-modal');
      await expect(settingsDialog).toBeVisible();
      const settingsBox = await settingsDialog.locator('> div').first().boundingBox();
      expect(settingsBox).not.toBeNull();
      expect(settingsBox!.x).toBeGreaterThanOrEqual(0);
      expect(settingsBox!.y).toBeGreaterThanOrEqual(0);
      expect(settingsBox!.x + settingsBox!.width).toBeLessThanOrEqual(vp.width);
      expect(settingsBox!.y + settingsBox!.height).toBeLessThanOrEqual(vp.height);
      await page.keyboard.press('Escape');
      await expect(settingsDialog).toHaveCount(0);

      // 3. Projects modal fits cleanly inside viewport, closes on Escape, & sample switch timing
      await page.getByRole('button', { name: 'Open projects library' }).click();
      const projectsDialog = page.getByRole('dialog', { name: 'Projects' });
      await expect(projectsDialog).toBeVisible();
      const projBox = await projectsDialog.locator('> div').first().boundingBox();
      expect(projBox).not.toBeNull();
      expect(projBox!.x).toBeGreaterThanOrEqual(0);
      expect(projBox!.y).toBeGreaterThanOrEqual(0);
      expect(projBox!.x + projBox!.width).toBeLessThanOrEqual(vp.width);
      expect(projBox!.y + projBox!.height).toBeLessThanOrEqual(vp.height);
      await page.keyboard.press('Escape');
      await expect(projectsDialog).toHaveCount(0);

      // 4. Keyboard Tab traversal reaches interactive controls
      await page.locator('header button').first().focus();
      await page.keyboard.press('Tab');
      const activeTag = await page.evaluate(() => document.activeElement?.tagName ?? '');
      expect(['BUTTON', 'INPUT', 'SELECT']).toContain(activeTag);

      // 5. Measure preset / camera switch timing for baseline
      const tSwitch0 = Date.now();
      await page.getByRole('button', { name: /^(Top|Top 1:1)$/i }).click();
      await page.getByRole('button', { name: '3D', exact: true }).first().click();
      const switchMs = Date.now() - tSwitch0;

      console.log(`[PERF ${vp.width}x${vp.height}] loadMs=${loadMs} switchMs=${switchMs}`);
      expect(loadMs).toBeLessThan(20000);
      expect(pageErrors).toEqual([]);
    } finally {
      await ctx.close();
      await browser.close();
    }
  });
}
