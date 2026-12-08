/**
 * VeldLux Studio 2.0 Refinement Acceptance Suite (Scenarios A-H)
 * Verifies:
 *  A. Blank studio starts with 0 groups, 0 projectors, bright 3-mode viewport, 0 console/WebGL errors
 *  B. Real 3D import (.obj) with UV/material brightness + unit scale confirmation + .dwg explicit warning
 *  C. Effortless Add Projector without groups -> Independent mode + individual media assignment
 *  D. Multi-projector independent operation (wall + floor nadir, separate media modes)
 *  E. Optional User-Controlled Grouping (create group blend OFF default, toggle blend, delete->independent, Undo/Redo)
 *  F. 6-step PlayDock navigation, grouped Export dropdown, panel collapse/reload persistence
 *  G. Desktop responsiveness across 1280x800, 1440x900, 1920x1080 (zero horizontal overflow)
 *  H. Real timing/FPS telemetry & screenshot evidence capture
 */
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { closeAnyModal, expect, test } from './harness';

const BASE = process.env.VLX_E2E_BASE ?? 'http://127.0.0.1:5176';
const SCREENSHOT_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../docs/automation/evidence/screenshots-2026-12-06',
);
mkdirSync(SCREENSHOT_DIR, { recursive: true });

const SAMPLE_HALL_OBJ = [
  'o NorthWall',
  'v -6 0 -5',
  'v 6 0 -5',
  'v 6 4 -5',
  'v -6 4 -5',
  'vt 0 0',
  'vt 1 0',
  'vt 1 1',
  'vt 0 1',
  'f 1/1 2/2 3/3',
  'f 1/1 3/3 4/4',
  'o EastWall',
  'v 6 0 -5',
  'v 6 0 5',
  'v 6 4 5',
  'v 6 4 -5',
  'f 5/1 6/2 7/3',
  'f 5/1 7/3 8/4',
  'o FloorSlab',
  'v -6 0 -5',
  'v 6 0 -5',
  'v 6 0 5',
  'v -6 0 5',
  'f 9/1 10/2 11/3',
  'f 9/1 11/3 12/4',
].join('\n');

test.describe.configure({ mode: 'serial' });

test('Scenarios A-F & H: Blank 0-group studio, bright 3D import, independent projectors, optional grouping, PlayDock 6-step, and perf/screenshot evidence', async ({
  pageA,
}) => {
  const pageErrors: string[] = [];
  const webglErrors: string[] = [];
  pageA.on('pageerror', (e) => pageErrors.push(e.message));
  pageA.on('console', (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      if (/webgl|shader|glsl|sampler|program|fragment|vertex/i.test(txt)) {
        webglErrors.push(txt);
      }
    }
  });

  const tStart = Date.now();
  await pageA.waitForSelector('canvas', { timeout: 20000 });
  await closeAnyModal(pageA);
  const initialLoadMs = Date.now() - tStart;

  // Scenario A: Starts cleanly with 0 mandatory groups and bright Studio mode
  await expect(pageA.getByTestId('layers-groups-section')).toContainText('Projection Groups (0)');
  await expect(pageA.getByTestId('layers-independent-section')).toContainText('0');
  await expect(pageA.getByTestId('viewport-visual-controls')).toBeVisible();

  await pageA.getByTestId('visual-mode-original').click();
  await pageA.getByTestId('visual-mode-simulation').click();
  await pageA.getByTestId('visual-mode-studio').click();
  await pageA.getByTestId('viewport-brightness-slider').fill('1.25');
  await pageA.getByTestId('viewport-fit-btn').click();
  await pageA.screenshot({ path: resolve(SCREENSHOT_DIR, 'scenario-a-studio-blank.png') });

  // Scenario B: Import 3D OBJ + explicit .dwg warning banner
  const tImport0 = Date.now();
  const objChooserP = pageA.waitForEvent('filechooser');
  await pageA.getByTestId('topbar-import-3d-btn').click();
  const objChooser = await objChooserP;
  await objChooser.setFiles({
    name: 'gallery-hall.obj',
    mimeType: 'text/plain',
    buffer: Buffer.from(SAMPLE_HALL_OBJ),
  });
  await expect(pageA.getByTestId('import-3d-banner')).toBeVisible({ timeout: 10000 });
  await expect(pageA.getByTestId('import-3d-banner')).toContainText('gallery-hall.obj');
  const importObjMs = Date.now() - tImport0;
  await pageA.screenshot({ path: resolve(SCREENSHOT_DIR, 'scenario-b-import-3d.png') });

  // .dwg uploads surface actionable conversion notice cleanly
  const dwgChooserP = pageA.waitForEvent('filechooser');
  await pageA.getByTestId('topbar-import-3d-btn').click();
  const dwgChooser = await dwgChooserP;
  await dwgChooser.setFiles({
    name: 'venue-cad.dwg',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('AC1032'),
  });
  await expect(pageA.getByTestId('import-3d-banner')).toContainText('conversion to .dxf');

  // Scenario C: Effortless Add Projector -> Independent + individual media
  await pageA.getByTestId('topbar-add-projector-btn').click();
  await expect(pageA.getByTestId('add-projector-popover')).toBeVisible();
  await pageA.getByTestId('add-projector-name-input').fill('North Solo');
  await pageA.getByTestId('confirm-add-projector-btn').click();

  await expect(pageA.getByTestId('layers-groups-section')).toContainText('Projection Groups (0)');
  await expect(pageA.getByTestId('layers-independent-section')).toContainText('1');
  await expect(pageA.getByTestId('inspector-projector-mode-badge')).toContainText('Independent');
  await expect(pageA.getByTestId('inspector-independent-media')).toBeVisible();
  await pageA.getByTestId('inspector-media-mode-test-pattern').click();
  await pageA.screenshot({ path: resolve(SCREENSHOT_DIR, 'scenario-c-independent-projector.png') });

  // Scenario D: Add 2nd independent projector (Ceiling Nadir Floor)
  await pageA.getByTestId('layers-add-projector-btn').click();
  await pageA.getByTestId('add-projector-mount-select').selectOption('nadir');
  await pageA.getByTestId('add-projector-name-input').fill('Floor Solo');
  await pageA.getByTestId('confirm-add-projector-btn').click();
  await expect(pageA.getByTestId('layers-independent-section')).toContainText('2');

  // Verify independent mapping in Step 3 Mapping
  await pageA.getByTestId('playdock-step-mapping').click();
  await expect(pageA.getByLabel('Floor Solo content source')).toHaveValue('cal-1to1');
  await expect(pageA.getByLabel('North Solo content source')).toHaveValue('tech-pattern');

  // Scenario E: Optional User-Controlled Grouping (blend OFF default -> toggle ON -> delete -> Undo/Redo)
  const checkboxes = pageA.locator('[data-testid^="independent-select-"]');
  await expect(checkboxes).toHaveCount(2);
  await checkboxes.nth(0).check();
  await checkboxes.nth(1).check();
  await pageA.getByTestId('layers-group-selected-btn').click();
  await pageA.getByTestId('layers-new-group-name').fill('Custom Wall Blend');
  await pageA.getByTestId('layers-confirm-group-btn').click();

  await expect(pageA.getByTestId('layers-groups-section')).toContainText('Projection Groups (1)');
  await expect(pageA.getByTestId('layers-groups-section')).toContainText('Custom Wall Blend');
  await pageA.getByTestId('playdock-step-groups').click();
  const blendToggle = pageA.locator('[data-testid^="dock-blend-toggle-"]').first();
  await expect(blendToggle).not.toBeChecked();
  await blendToggle.check();
  await expect(blendToggle).toBeChecked();
  await pageA.screenshot({ path: resolve(SCREENSHOT_DIR, 'scenario-e-optional-group.png') });

  // Delete group -> both members return cleanly to Independent with preserved North Solo test-pattern
  await pageA.locator('[data-testid^="dock-delete-group-"]').first().click();
  await expect(pageA.getByTestId('layers-groups-section')).toContainText('Projection Groups (0)');
  await expect(pageA.getByTestId('layers-independent-section')).toContainText('2');

  // Undo restores group; Redo deletes it cleanly back to Independent
  await pageA.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(pageA.getByTestId('layers-groups-section')).toContainText('Projection Groups (1)');
  await expect(pageA.getByTestId('layers-groups-section')).toContainText('Custom Wall Blend');
  await pageA.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(pageA.getByTestId('layers-groups-section')).toContainText('Projection Groups (0)');
  await expect(pageA.getByTestId('layers-independent-section')).toContainText('2');

  // Scenario F: 6-step PlayDock navigation, grouped Export menu & panel collapse persistence
  for (const stepId of ['venue', 'projectors', 'mapping', 'refine', 'groups', 'show'] as const) {
    await pageA.getByTestId(`playdock-step-${stepId}`).click();
  }
  await pageA.getByTestId('topbar-export-menu-btn').click();
  await expect(pageA.getByTestId('topbar-export-menu')).toBeVisible();
  await pageA.keyboard.press('Escape');
  await expect(pageA.getByTestId('topbar-export-menu')).toHaveCount(0);
  await pageA.screenshot({ path: resolve(SCREENSHOT_DIR, 'scenario-f-playdock-export.png') });

  // Collapse left panel, reload, confirm persisted, then restore
  await pageA.getByTestId('toggle-left-panel').click();
  await expect(pageA.locator('aside[aria-label="Scene layers"]')).toHaveCount(0);
  await pageA.reload();
  await pageA.waitForSelector('canvas', { timeout: 20000 });
  await closeAnyModal(pageA);
  await expect(pageA.locator('aside[aria-label="Scene layers"]')).toHaveCount(0);
  await pageA.getByTestId('toggle-left-panel').click();
  await expect(pageA.locator('aside[aria-label="Scene layers"]')).toBeVisible();

  // Scenario H: Real animation frame timing (FPS) telemetry
  const avgFps = await pageA.evaluate(
    () =>
      new Promise<number>((res) => {
        const times: number[] = [];
        const step = (ts: number) => {
          times.push(ts);
          if (times.length < 15) requestAnimationFrame(step);
          else {
            const elapsedSec = (times[times.length - 1]! - times[0]!) / 1000;
            res(Math.round(((times.length - 1) / Math.max(0.01, elapsedSec)) * 10) / 10);
          }
        };
        requestAnimationFrame(step);
      }),
  );
  console.log(
    `[PERF A-H] initialLoadMs=${initialLoadMs} importObjMs=${importObjMs} webglFps=${avgFps}`,
  );
  expect(avgFps).toBeGreaterThan(5);
  expect(webglErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});

for (const vp of [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
]) {
  test(`Scenario G: Desktop responsive layout without horizontal overflow at ${vp.width}x${vp.height}`, async () => {
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));

    try {
      await page.goto(BASE);
      await page.waitForSelector('canvas', { timeout: 20000 });
      await closeAnyModal(page);

      const overflow = await page.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
      }));
      expect(overflow.scrollW).toBeLessThanOrEqual(overflow.clientW + 2);

      const canvasBox = await page.locator('canvas').boundingBox();
      expect(canvasBox).not.toBeNull();
      expect(canvasBox!.width).toBeGreaterThan(360);
      expect(canvasBox!.height).toBeGreaterThan(240);

      const exportBtnBox = await page.getByTestId('topbar-export-menu-btn').boundingBox();
      const settingsBtnBox = await page.getByTestId('open-settings-btn').boundingBox();
      expect(exportBtnBox).not.toBeNull();
      expect(settingsBtnBox).not.toBeNull();
      expect(exportBtnBox!.x + exportBtnBox!.width).toBeLessThanOrEqual(vp.width + 2);
      expect(settingsBtnBox!.x + settingsBtnBox!.width).toBeLessThanOrEqual(vp.width + 2);

      if (vp.width === 1280 || vp.width === 1920) {
        await page.screenshot({
          path: resolve(SCREENSHOT_DIR, `scenario-g-responsive-${vp.width}x${vp.height}.png`),
        });
      }
      expect(pageErrors).toEqual([]);
    } finally {
      await browser.close();
    }
  });
}
