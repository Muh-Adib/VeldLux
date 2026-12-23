/**
 * Unified scene items E2E — Lighting & FX fixtures, atmosphere (fog) and LED
 * walls behave like projectors in Scene Layers: select, rename, duplicate,
 * hide, lock, delete (Undo restores) and group.
 */
import { closeAnyModal, expect, test } from './harness';

test.describe.configure({ mode: 'serial' });

test('Lighting & FX items share projector item actions in Scene Layers', async ({ pageA }) => {
  await pageA.waitForSelector('canvas', { timeout: 20000 });
  await closeAnyModal(pageA);

  const fx = pageA.getByTestId('layers-fx-section');
  const rows = fx.locator('[data-testid^="scene-item-row-"]');
  const before = await rows.count();

  // Add a PAR light, a fog machine and an LED wall from the same section
  await pageA.getByRole('button', { name: 'Add LED PAR Fixture' }).click();
  await pageA.getByRole('button', { name: 'Add Fog Machine' }).click();
  await pageA.getByTestId('layers-add-led-wall-btn').click();
  await expect(rows).toHaveCount(before + 3);

  const parRow = fx.locator('[data-testid^="scene-item-row-fx-led-par-"]').last();
  const fogRow = fx.locator('[data-testid^="scene-item-row-fx-fog-machine-"]').last();
  const ledRow = fx.locator('[data-testid^="scene-item-row-led-"]').last();
  await expect(ledRow).toContainText('LED Wall');

  // Rename the LED wall via double-click (same as projectors)
  await ledRow.locator('[data-testid^="scene-item-name-"]').dblclick();
  const renameInput = ledRow.locator('[data-testid^="scene-item-rename-"]');
  await renameInput.fill('Stage LED Main');
  await renameInput.press('Enter');
  await expect(ledRow).toContainText('Stage LED Main');

  // Hide / show via the 24px eye toggle (aria-pressed reflects hidden)
  const eye = ledRow.locator('[data-testid^="scene-item-visibility-"]');
  await eye.click();
  await expect(eye).toHaveAttribute('aria-pressed', 'true');
  await eye.click();
  await expect(eye).toHaveAttribute('aria-pressed', 'false');

  // Duplicate the fog machine through the keyboard-reachable actions menu
  await fogRow.locator('[data-testid^="scene-item-menu-"]').click();
  const menu = pageA.getByRole('menu');
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect(rows).toHaveCount(before + 4);
  await expect(fx).toContainText('Copy');

  // Lock shows a lock badge on the row
  await parRow.locator('[data-testid^="scene-item-menu-"]').click();
  await pageA.getByTestId('scene-item-menu-lock').click();
  await expect(parRow.getByLabel('Locked')).toBeVisible();

  // Delete the PAR (existing undoable store path) then Undo restores it
  await parRow.locator('[data-testid^="scene-item-menu-"]').click();
  await pageA.getByTestId('scene-item-menu-delete').click();
  await expect(rows).toHaveCount(before + 3);
  await pageA.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(rows).toHaveCount(before + 4);
  await pageA.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(rows).toHaveCount(before + 3);

  // Group the fog machine with the LED wall (same Group Selected flow as projectors)
  const groupsBefore = await pageA
    .getByTestId('layers-groups-section')
    .locator('[data-testid^="group-item-member-"]')
    .count();
  await fogRow.locator('[data-testid^="scene-item-select-"]').check();
  await ledRow.locator('[data-testid^="scene-item-select-"]').check();
  await pageA.getByTestId('layers-group-selected-btn').click();
  await pageA.getByTestId('layers-new-group-name').fill('Stage FX');
  await pageA.getByTestId('layers-confirm-group-btn').click();
  const groups = pageA.getByTestId('layers-groups-section');
  await expect(groups).toContainText('Stage FX');
  await expect(groups.locator('[data-testid^="group-item-member-"]')).toHaveCount(groupsBefore + 2);
  await expect(rows).toHaveCount(before + 1);
});
