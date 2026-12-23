/**
 * E2E — Draw Floor (user-drawn floor polygon in meters) and Calibrate (imported 3D model
 * scale / source unit / up-axis), incl. keyboard operation, undo/redo and plausibility warnings.
 */
import { closeAnyModal, expect, test, type Page } from './harness';

test.describe.configure({ mode: 'serial' });

/** 12 × 8 × 4.5 m room authored in centimeters (floor + two walls). */
const ROOM_CM_OBJ = [
  'o Room',
  'v 0 0 0', 'v 1200 0 0', 'v 1200 0 -800', 'v 0 0 -800',
  'v 0 450 0', 'v 1200 450 0', 'v 0 450 -800',
  'f 1 2 3', 'f 1 3 4',
  'f 1 2 6', 'f 1 6 5',
  'f 1 4 7', 'f 1 7 5',
].join('\n');

const blurToBody = async (page: Page) => {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
};

/** Finds an on-screen point whose top-most element is the viewport <canvas>. */
const findCanvasPoint = async (page: Page) => {
  await page.locator('canvas').first().scrollIntoViewIfNeeded();
  const pt = await page.evaluate(() => {
    const c = document.querySelector('canvas');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    for (const fy of [0.55, 0.65, 0.45, 0.75, 0.35]) {
      for (const fx of [0.6, 0.7, 0.5, 0.8, 0.4]) {
        const x = r.left + r.width * fx;
        const y = r.top + r.height * fy;
        if (document.elementFromPoint(x, y) === c) return { x, y };
      }
    }
    return null;
  });
  expect(pt).not.toBeNull();
  return pt!;
};

const addPoint = async (page: Page, x: number, z: number) => {
  await page.getByTestId('draw-floor-x').fill(String(x));
  await page.getByTestId('draw-floor-z').fill(String(z));
  await page.getByTestId('draw-floor-add-point').click();
};

test('Draw Floor: draw, snap/keyboard edit, close, save, undo/redo, edit vertices, delete', async ({ pageA }) => {
  const pageErrors: string[] = [];
  pageA.on('pageerror', (e) => pageErrors.push(e.message));
  await pageA.waitForSelector('canvas', { timeout: 20000 });
  await closeAnyModal(pageA);

  // Deterministic camera (earlier serial specs may leave walk/lens/elevation views active)
  if ((await pageA.getByTestId('workspace-mode-design').getAttribute('aria-pressed')) !== 'true') {
    await pageA.getByTestId('workspace-mode-design').click();
  }
  if ((await pageA.getByTestId('rail-heatmap').getAttribute('aria-pressed')) === 'true') {
    await pageA.getByTestId('rail-heatmap').click();
  }
  await pageA.getByRole('button', { name: 'Top', exact: true }).click();
  await expect(pageA.getByRole('button', { name: 'Top', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await pageA.waitForTimeout(400);

  await pageA.getByTestId('rail-draw-floor').click();
  await expect(pageA.getByTestId('rail-draw-floor')).toHaveAttribute('aria-pressed', 'true');
  const panel = pageA.getByTestId('draw-floor-panel');
  await expect(panel).toBeVisible();
  const status = pageA.getByTestId('draw-floor-status');

  // Pointer path: a click on the datum plane adds a snapped point; Esc cancels the polygon.
  const pt = await findCanvasPoint(pageA);
  await pageA.mouse.move(pt.x, pt.y);
  await pageA.mouse.click(pt.x, pt.y);
  await expect(status).toHaveAttribute('data-points', '1');
  await blurToBody(pageA);
  await pageA.keyboard.press('Escape');
  await expect(status).toHaveAttribute('data-points', '0');
  await expect(panel).toBeVisible();

  // Keyboard path: coordinates + numeric side length + Backspace
  await addPoint(pageA, 20, 0);
  await addPoint(pageA, 26, 0);
  await pageA.getByTestId('draw-floor-direction').selectOption('+z');
  await pageA.getByTestId('draw-floor-length').fill('5');
  await pageA.getByTestId('draw-floor-length').press('Enter');
  await expect(status).toHaveAttribute('data-points', '3');
  await addPoint(pageA, 20, 5);
  await addPoint(pageA, 99, 99);
  await expect(status).toHaveAttribute('data-points', '5');
  await blurToBody(pageA);
  await pageA.keyboard.press('Backspace');
  await expect(status).toHaveAttribute('data-points', '4');

  // Close (Enter) → name → save
  await pageA.keyboard.press('Enter');
  await expect(status).toHaveAttribute('data-status', 'closed');
  await pageA.getByTestId('draw-floor-name').fill('E2E Stage Floor');
  await pageA.getByTestId('draw-floor-save').click();
  const items = pageA.getByTestId('drawn-floor-item');
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText('E2E Stage Floor');
  await expect(items.first().getByTestId('drawn-floor-area')).toHaveText('30.00 m²');

  // Undo / redo
  await blurToBody(pageA);
  await pageA.keyboard.press('Control+z');
  await expect(items).toHaveCount(0);
  await pageA.keyboard.press('Control+Shift+z');
  await expect(items).toHaveCount(1);

  // Edit a vertex (keyboard-operable table) → trapezoid 27.5 m²
  await items.first().getByRole('button', { name: /Edit points of/ }).click();
  const x0 = pageA.getByTestId('drawn-floor-vertex-0-x');
  const v = Number(await x0.inputValue());
  await x0.fill(String(v === 20 ? 21 : 25));
  await pageA.getByTestId('drawn-floor-save-edit').click();
  await expect(items.first().getByTestId('drawn-floor-area')).toHaveText('27.50 m²');

  // Self-intersecting edit is rejected
  await items.first().getByRole('button', { name: /Edit points of/ }).click();
  const xs = await Promise.all([0, 1, 2, 3].map((i) => pageA.getByTestId(`drawn-floor-vertex-${i}-x`).inputValue()));
  const zs = await Promise.all([0, 1, 2, 3].map((i) => pageA.getByTestId(`drawn-floor-vertex-${i}-z`).inputValue()));
  // swap vertices 1 and 2 → bow-tie
  await pageA.getByTestId('drawn-floor-vertex-1-x').fill(xs[2]!);
  await pageA.getByTestId('drawn-floor-vertex-1-z').fill(zs[2]!);
  await pageA.getByTestId('drawn-floor-vertex-2-x').fill(xs[1]!);
  await pageA.getByTestId('drawn-floor-vertex-2-z').fill(zs[1]!);
  await pageA.getByTestId('drawn-floor-save-edit').click();
  await expect(pageA.getByTestId('drawn-floor-editor').getByRole('alert')).toContainText('self-intersection');
  await pageA.getByTestId('drawn-floor-editor').getByRole('button', { name: 'Cancel' }).click();

  // Delete
  await items.first().getByTestId('drawn-floor-delete').click();
  await expect(items).toHaveCount(0);

  // Esc with no points exits the tool
  await blurToBody(pageA);
  await pageA.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('Calibrate: bbox readout, axis scale, unit + up-axis, warning, undo and reset', async ({ pageA }) => {
  const pageErrors: string[] = [];
  pageA.on('pageerror', (e) => pageErrors.push(e.message));
  await closeAnyModal(pageA);

  const chooserP = pageA.waitForEvent('filechooser');
  await pageA.getByTestId('topbar-import-3d-btn').click();
  const chooser = await chooserP;
  await chooser.setFiles({ name: 'room-cm.obj', mimeType: 'text/plain', buffer: Buffer.from(ROOM_CM_OBJ) });
  await expect(pageA.getByTestId('import-3d-banner')).toContainText('room-cm.obj', { timeout: 15000 });

  await pageA.getByTestId('rail-calibrate-model').click();
  const panel = pageA.getByTestId('calibrate-model-panel');
  await expect(panel).toBeVisible();
  const bbox = pageA.getByTestId('calibrate-bbox');
  await expect(bbox).toHaveText('12.00 × 8.00 × 4.50 m');

  // (b) width 12 m → real 24 m
  await pageA.getByTestId('calibrate-axis').selectOption('width');
  await pageA.getByTestId('calibrate-real-axis').fill('24');
  await pageA.getByTestId('calibrate-apply-axis').click();
  await expect(bbox).toHaveText('24.00 × 16.00 × 9.00 m');
  await expect(pageA.getByTestId('calibrate-current')).toContainText('axis');

  // Undo restores import scale
  await blurToBody(pageA);
  await pageA.keyboard.press('Control+z');
  await expect(bbox).toHaveText('12.00 × 8.00 × 4.50 m');

  // (c) wrong unit (mm) → implausibly small building warning
  await pageA.getByTestId('calibrate-unit').selectOption('mm');
  await pageA.getByTestId('calibrate-apply-unit').click();
  await expect(bbox).toHaveText('1.20 × 0.80 × 0.45 m');
  await expect(pageA.getByTestId('calibrate-warning-too-small')).toBeVisible();

  // Reset to imported calibration
  await pageA.getByTestId('calibrate-reset').click();
  await expect(bbox).toHaveText('12.00 × 8.00 × 4.50 m');
  await expect(pageA.getByTestId('calibrate-warning-too-small')).toHaveCount(0);

  // Up-axis Z (unit cm kept) swaps height and depth
  await pageA.getByTestId('calibrate-unit').selectOption('cm');
  await pageA.getByTestId('calibrate-up-Z').click();
  await expect(pageA.getByTestId('calibrate-up-Z')).toHaveAttribute('aria-checked', 'true');
  await pageA.getByTestId('calibrate-apply-unit').click();
  await expect(bbox).toHaveText('12.00 × 4.50 × 8.00 m');

  // Draw Floor is unavailable on an imported mesh venue
  await pageA.getByTestId('calibrate-close').click();
  await pageA.getByTestId('rail-draw-floor').click();
  await expect(pageA.getByTestId('draw-floor-unavailable')).toBeVisible();
  await pageA.getByTestId('draw-floor-exit').click();
  expect(pageErrors).toEqual([]);
});
