/**
 * Procedural device models — renders every model in the `/?device-gallery` QA page without
 * console errors, and the studio viewport with real fixtures + an LED wall.
 * `VLX_DEVICE_SHOTS=1` also writes PNGs to `docs/screenshots/devices/`.
 */
import { expect, test } from '@playwright/test';
import path from 'node:path';

const SHOT_DIR = path.resolve(process.cwd(), 'docs/screenshots/devices');
const WRITE = process.env.VLX_DEVICE_SHOTS === '1';
const IDS = [
  'projector-epson-l210sf',
  'projector-epson-pu1007b',
  'projector-ceiling',
  'led-par',
  'moving-head-wash',
  'moving-head-spot',
  'flood-wash',
  'fog-hazer',
  'speaker-k12',
  'speaker-flown',
  'subwoofer',
  'wall-speaker',
  'led-wall',
  'led-wall-back',
  'led-board',
  'lighting-console',
  'dmx-node',
  'dmx-splitter',
  'dimmer-pack',
  'power-distro',
  'cables',
];

test.describe.configure({ mode: 'serial' });

test('device gallery renders every procedural model without errors', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 620 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  for (const id of IDS) {
    await page.goto(`/?device-gallery=${id}`);
    await page.waitForSelector('[data-testid="device-gallery"] canvas', { timeout: 20000 });
    await expect(page.getByTestId('device-gallery-label')).not.toContainText('(0)');
    await page.waitForTimeout(600);
    const png = await page.locator('[data-testid="device-gallery"]').screenshot(
      WRITE ? { path: path.join(SHOT_DIR, `${id}.png`) } : {},
    );
    expect(png.byteLength).toBeGreaterThan(8000);
  }
  await page.setViewportSize({ width: 1600, height: 700 });
  await page.goto('/?device-gallery');
  await page.waitForSelector('[data-testid="device-gallery"] canvas', { timeout: 20000 });
  await page.waitForTimeout(800);
  await page.locator('[data-testid="device-gallery"]').screenshot(
    WRITE ? { path: path.join(SHOT_DIR, 'all-models.png') } : {},
  );
  expect(errors).toEqual([]);
});

test('studio viewport shows real-size fixtures and LED wall', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.waitForSelector('canvas', { timeout: 20000 });
  for (const name of ['Add LED PAR Fixture', 'Add Fog Machine', 'Add Audio Speaker', 'Add DMX Dimmer Pack', 'Add LED Board']) {
    await page.getByRole('button', { name }).click();
  }
  await page.getByTestId('layers-add-led-wall-btn').click();
  await page.waitForTimeout(800);
  await page.locator('main#main-viewport').screenshot(
    WRITE ? { path: path.join(SHOT_DIR, 'studio-viewport.png') } : {},
  );
  await expect(page.locator('main#main-viewport canvas').first()).toBeVisible();
});
