/**
 * Unified scene items E2E — Lighting, Atmosphere and LED walls added from the
 * catalog behave like projectors in the worksheet tree: select, rename,
 * duplicate, hide, lock, delete (Undo restores) and group.
 */
import { addCatalogDevice, closeAnyModal, expect, test } from './harness';

test.describe.configure({ mode: 'serial' });

test('catalog items share projector item actions in the worksheet tree', async ({ pageA }) => {
  await pageA.waitForSelector('canvas', { timeout: 20000 });
  await closeAnyModal(pageA);

  const tree = pageA.getByTestId('unified-tree-container');
  const rows = tree.locator('[role="treeitem"][data-node-type="item"]');
  const before = await rows.count();

  // Add a PAR light, a fog machine and an LED wall from "+ Perangkat"
  await addCatalogDevice(pageA, 'lighting', 'generic-led-par-rgbw');
  await addCatalogDevice(pageA, 'atmosphere', 'generic-fog');
  await addCatalogDevice(pageA, 'display', 'absen-pl25-pro-v10');
  await expect(rows).toHaveCount(before + 3);

  // Pin each row by its id (duplicates share the id prefix)
  const pin = async (prefix: string) =>
    tree.getByTestId((await tree.locator(`[data-testid^="${prefix}"]`).last().getAttribute('data-testid'))!);
  const parRow = await pin('tree-item-fx-led-par-');
  const fogRow = await pin('tree-item-fx-fog-');
  const ledRow = await pin('tree-item-led-');
  await expect(ledRow).toContainText('LED Wall');
  await expect(parRow).toHaveAttribute('data-category', 'lighting');
  await expect(fogRow).toHaveAttribute('data-category', 'atmosphere');
  await expect(ledRow).toHaveAttribute('data-category', 'display');

  // Rename the LED wall via double-click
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
  await expect(tree).toContainText('Copy');

  // Lock shows a lock badge on the row
  await parRow.locator('[data-testid^="scene-item-menu-"]').click();
  await pageA.getByTestId('scene-item-menu-lock').click();
  await expect(parRow.getByLabel('Locked')).toBeVisible();

  // Delete the PAR then Undo restores it (toolbar Undo/Redo)
  const parId = (await parRow.getAttribute('data-testid'))!.replace('tree-item-', '');
  await parRow.locator('[data-testid^="scene-item-menu-"]').click();
  await pageA.getByTestId('scene-item-menu-delete').click();
  await expect(rows).toHaveCount(before + 3);
  await pageA.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(rows).toHaveCount(before + 4);
  await pageA.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(rows).toHaveCount(before + 3);
  await pageA.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(tree.getByTestId(`tree-item-${parId}`)).toBeVisible();

  // Group the fog machine with the LED wall (mixed categories → general group)
  await fogRow.locator('[data-testid^="scene-item-select-"]').check();
  await ledRow.locator('[data-testid^="scene-item-select-"]').check();
  await pageA.getByTestId('layers-group-selected-btn').click();
  await pageA.getByTestId('layers-new-group-name').fill('Stage FX');
  await pageA.getByTestId('layers-confirm-group-btn').click();
  const groupRow = tree.locator('[role="treeitem"][data-node-type="group"]').filter({ hasText: 'Stage FX' });
  await expect(groupRow).toBeVisible();
  await expect(groupRow).toContainText('Grup · 2');
  await expect(fogRow).toHaveAttribute('aria-level', '2');
  await expect(ledRow).toHaveAttribute('aria-level', '2');
});
