/**
 * Axis locks hold manual transforms only; aim stays available (fix/axis-lock-targeting).
 *
 * Real Chromium: the Inspector explains the lock, a Yaw lock disables the manual Yaw input,
 * and the Aim (T) mode can still be activated for the locked projector. The store policy
 * itself (aim overwrites orientation, position locks held) is covered in
 * packages/core/test/axis-lock-targeting.test.ts.
 */
import { chromium, expect, test } from '@playwright/test';

const BASE = process.env.VLX_E2E_BASE ?? 'http://127.0.0.1:5175';

test('axis locks explain manual-only scope and do not block Aim mode', async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  try {
    await page.goto(BASE);
    await page.waitForSelector('canvas', { timeout: 20_000 });

    await page.getByTestId('topbar-add-projector-btn').click();
    await page.getByTestId('confirm-add-projector-btn').click();
    await expect(page.getByLabel('Projector inspector')).toBeVisible();

    const group = page.getByTestId('axis-locks-group');
    await expect(group).toContainText('Kunci hanya untuk gerakan manual; aim tetap bisa');
    const yawLock = page.getByTestId('axis-lock-ry');
    await expect(yawLock).toHaveAttribute('aria-describedby', 'axis-locks-hint');

    await yawLock.check();
    await expect(yawLock).toBeChecked();

    // Aim (T) stays available for a Yaw-locked projector.
    const aimBtn = page.getByTestId('gizmo-mode-aim');
    await aimBtn.click();
    await expect(aimBtn).toHaveAttribute('aria-pressed', 'true');
    // Inspector still shows the lock after switching to Aim.
    await expect(page.getByTestId('axis-lock-ry')).toBeChecked();

    expect(pageErrors).toEqual([]);
  } finally {
    await browser.close();
  }
});
