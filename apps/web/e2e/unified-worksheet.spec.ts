/**
 * Unified worksheet E2E — one tree for all five categories, real catalog
 * models, auto-patch, auto-chain, cabling via the Inspector, nested groups,
 * Projection Group rules, filter chips, delete + undo, drag & drop, venue layers.
 */
import type { Locator, Page } from '@playwright/test';
import { addCatalogDevice, closeAnyModal, expect, test } from './harness';

test.describe.configure({ mode: 'serial' });

const SHOTS = 'docs/screenshots/worksheet';

async function lastRowId(tree: Locator, prefix: string): Promise<string> {
  const tid = await tree.locator(`[data-testid^="tree-item-${prefix}"]`).last().getAttribute('data-testid');
  return tid!.replace('tree-item-', '');
}

async function selectOptionContaining(page: Page, testId: string, needle: string): Promise<void> {
  const value = await page
    .getByTestId(testId)
    .locator('option')
    .evaluateAll((opts, n) => (opts as HTMLOptionElement[]).find((o) => o.value.includes(n))?.value ?? '', needle);
  expect(value, `option containing ${needle}`).not.toBe('');
  await page.getByTestId(testId).selectOption(value);
}

test('worksheet tree: catalog models, rig cabling, groups, filters, undo, venue', async ({ pageA }) => {
  // Long end-to-end workflow (~35 s locally, slower on CI runners); the default 60 s budget is too tight.
  test.setTimeout(180_000);
  await pageA.setViewportSize({ width: 1440, height: 900 });
  await pageA.waitForSelector('canvas', { timeout: 20000 });
  await closeAnyModal(pageA);

  const panel = pageA.getByTestId('unified-worksheet-panel');
  const tree = pageA.getByTestId('unified-tree-container');
  const inspector = pageA.locator('#inspector-panel');
  await expect(panel).toBeVisible();
  await expect(pageA.getByTestId('layers-panel-title')).toContainText('Lembar Kerja Perangkat');
  await expect(pageA.locator('[aria-label="Scene layers"]')).toBeVisible();
  for (const c of ['all', 'display', 'lighting', 'atmosphere', 'audio', 'control-power']) {
    await expect(pageA.getByTestId(`filter-chip-${c}`)).toBeVisible();
  }

  // 1. Real catalog models: Chauvet DJ SlimPAR Q12 BT (default mode 12ch) + grandMA3 compact
  await addCatalogDevice(pageA, 'lighting', 'chauvet-slimpar-q12-bt');
  const par1 = await lastRowId(tree, 'fx-led-par-');
  await expect(inspector.getByTestId('fixture-spec-select')).toHaveValue('chauvet-slimpar-q12-bt');
  await expect(inspector.getByTestId('fixture-dmx-mode')).toHaveValue('12ch');
  // Auto-patch on add: a real address, and no overlap
  await expect(inspector.getByTestId('fixture-rig-patch')).toHaveText(/^U\d+\.\d+–\d+$/);
  await expect(inspector.getByTestId('fixture-dmx-status')).toContainText('OK');

  await addCatalogDevice(pageA, 'lighting', 'chauvet-slimpar-q12-bt');
  const par2 = await lastRowId(tree, 'fx-led-par-');
  expect(par2).not.toBe(par1);
  await expect(inspector.getByTestId('fixture-dmx-status')).toContainText('OK');

  await addCatalogDevice(pageA, 'control-power', 'ma-grandma3-compact');
  const desk = await lastRowId(tree, 'cp-lighting-console-');
  await expect(tree.getByTestId(`tree-item-${desk}`)).toHaveAttribute('data-category', 'control-power');
  await expect(pageA.getByTestId('control-device-inspector')).toBeVisible();
  await expect(pageA.getByTestId('port-universe-dmx-out-1')).toHaveValue('1');

  // 2. Filter chips
  await pageA.getByTestId('filter-chip-lighting').click();
  await expect(tree.getByTestId(`tree-item-${par1}`)).toBeVisible();
  await expect(tree.getByTestId(`tree-item-${desk}`)).toHaveCount(0);
  await pageA.getByTestId('filter-chip-control-power').click();
  await expect(tree.getByTestId(`tree-item-${desk}`)).toBeVisible();
  await expect(tree.getByTestId(`tree-item-${par1}`)).toHaveCount(0);
  await pageA.getByTestId('filter-chip-all').click();
  await expect(tree.getByTestId(`tree-item-${par1}`)).toBeVisible();

  // 3. Auto-chain DMX from the console (Inspector)
  await tree.getByTestId(`tree-item-${desk}`).click();
  await pageA.getByTestId('auto-chain-dmx-btn').click();
  await expect(pageA.getByTestId('auto-chain-msg')).toContainText('dirantai');
  await expect(inspector.locator('[data-testid^="cable-row-"]').first()).toContainText('DMX');
  // The chain end now carries a terminator; the selected PAR shows its incoming DMX cable
  await tree.getByTestId(`tree-item-${par1}`).click();
  await expect(inspector).toContainText('Koneksi & Kabel');
  await expect(inspector.getByTestId('inspector-connections')).toContainText('DMX IN');
  await expect(inspector.getByTestId('auto-patch-dmx-btn')).toBeVisible();
  await inspector.getByTestId('auto-patch-dmx-btn').click();
  await expect(inspector.getByTestId('fixture-dmx-status')).toContainText('OK');

  // 4. Connect a power cable via "Hubungkan ke…" (only valid ports offered)
  await addCatalogDevice(pageA, 'control-power', 'generic-distro-1p-16a');
  const distro = await lastRowId(tree, 'cp-power-distro-');
  await tree.getByTestId(`tree-item-${par1}`).click();
  await inspector.getByTestId('connect-my-port').selectOption('power-in');
  const targets = await inspector.getByTestId('connect-target').locator('option').allTextContents();
  expect(targets.some((t) => t.includes('DMX'))).toBe(false); // power port → power targets only
  await selectOptionContaining(pageA, 'connect-target', `${distro}::circuit-1`);
  await inspector.getByTestId('connect-cable-spec').selectOption('conn-neutrik-nac3fxxa-w-s');
  await inspector.getByTestId('connect-length').fill('12');
  await inspector.getByTestId('connect-cable-btn').click();
  const pwrRow = inspector.locator('[data-testid^="cable-row-"]').filter({ hasText: 'PWR' });
  await expect(pwrRow).toContainText('12.0 m');
  await expect(inspector.getByTestId('rig-finding-power-unfed')).toHaveCount(0);
  await panel.screenshot({ path: `${SHOTS}/worksheet-tree.png` });
  await inspector.screenshot({ path: `${SHOTS}/inspector-koneksi.png` });

  // Disconnect then Undo brings the cable back
  await pwrRow.locator('[data-testid^="disconnect-"]').click();
  await expect(pwrRow).toHaveCount(0);
  await expect(inspector.getByTestId('rig-finding-power-unfed')).toBeVisible();
  await expect(inspector.getByTestId('rig-finding-power-unfed')).toContainText('Perbaiki:');
  await pageA.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(pwrRow).toHaveCount(1);

  // 5. Projection Group rejects non-projectors
  await tree.getByTestId(`scene-item-select-${par1}`).check();
  await pageA.getByTestId('layers-projection-from-selection-btn').click();
  await expect(pageA.getByTestId('projection-group-reject')).toContainText('hanya untuk proyektor');
  await expect(pageA.getByTestId('layers-confirm-group-btn')).toBeDisabled();
  await pageA.getByRole('button', { name: 'Batal' }).click();
  // Wait for a settled state before reopening (CI runners are slower than local).
  await expect(pageA.getByTestId('layers-confirm-group-btn')).toHaveCount(0);
  const par1Select = tree.getByTestId(`scene-item-select-${par1}`);
  await par1Select.uncheck();
  await expect(par1Select).not.toBeChecked();

  await pageA.getByTestId('create-projection-group-btn').click();
  await expect(pageA.getByTestId('projection-group-reject')).toHaveCount(0);
  await pageA.getByTestId('layers-new-group-name').fill('Layar Panggung');
  await expect(pageA.getByTestId('layers-confirm-group-btn')).toBeEnabled();
  await pageA.getByTestId('layers-confirm-group-btn').click();
  const screenRow = tree.locator('[data-node-type="group"]').filter({ hasText: 'Layar Panggung' });
  await expect(screenRow).toContainText('Projection');

  // Keyboard move (M) of a PAR into the Projection Group is refused with a reason
  await tree.getByTestId(`tree-item-${par1}`).click();
  await tree.press('m');
  const screenId = (await screenRow.getAttribute('data-testid'))!.replace('tree-item-', '');
  await pageA.getByTestId('move-target-select').selectOption(screenId);
  await pageA.getByTestId('confirm-move-btn').click();
  await expect(pageA.getByRole('alert').filter({ hasText: 'hanya dapat berisi proyektor' })).toBeVisible();
  await pageA.getByRole('button', { name: 'Batal' }).click();

  // Drag & drop a PAR onto the Projection Group is refused too
  await tree.getByTestId(`tree-item-${par2}`).dragTo(screenRow);
  await expect(pageA.getByTestId('layers-toast')).toContainText('hanya dapat berisi proyektor');
  await expect(tree.getByTestId(`tree-item-${par2}`)).toHaveAttribute('aria-level', '1');
  await pageA.getByRole('button', { name: 'Tutup pesan' }).click();

  // 6. Nested general groups: Rig Utama › Truss Depan
  await pageA.getByTestId('create-folder-btn').click();
  await pageA.getByPlaceholder(/Nama Folder/i).fill('Rig Utama');
  await pageA.getByTestId('confirm-create-folder-btn').click();
  const rigRow = tree.locator('[data-node-type="group"]').filter({ hasText: 'Rig Utama' });
  await expect(rigRow).toHaveAttribute('aria-level', '1');
  const rigId = (await rigRow.getAttribute('data-testid'))!.replace('tree-item-', '');

  await pageA.getByTestId('create-folder-btn').click();
  await pageA.getByPlaceholder(/Nama Folder/i).fill('Truss Depan');
  await pageA.getByTestId('new-folder-parent').selectOption(rigId);
  await pageA.getByTestId('confirm-create-folder-btn').click();
  const trussRow = tree.locator('[data-node-type="group"]').filter({ hasText: 'Truss Depan' });
  await expect(trussRow).toHaveAttribute('aria-level', '2');

  // Keyboard move PAR 1 into Truss Depan (level 3), drag the console into Rig Utama (level 2)
  const trussId = (await trussRow.getAttribute('data-testid'))!.replace('tree-item-', '');
  await tree.getByTestId(`tree-item-${par1}`).click();
  await tree.press('m');
  await pageA.getByTestId('move-target-select').selectOption(trussId);
  await pageA.getByTestId('confirm-move-btn').click();
  await expect(tree.getByTestId(`tree-item-${par1}`)).toHaveAttribute('aria-level', '3');
  await tree.getByTestId(`tree-item-${desk}`).dragTo(rigRow);
  await expect(tree.getByTestId(`tree-item-${desk}`)).toHaveAttribute('aria-level', '2');
  await expect(rigRow).toContainText('Grup · 2');

  // 7. Delete a group: confirmation first, members move up (nothing is lost)
  await rigRow.locator('[data-testid^="scene-item-menu-"]').click();
  await pageA.getByTestId('scene-item-menu-delete').click();
  await expect(pageA.getByRole('alertdialog')).toContainText('tidak dihapus');
  await pageA.getByRole('button', { name: 'Batal' }).click();
  await expect(rigRow).toBeVisible();
  await rigRow.locator('[data-testid^="scene-item-menu-"]').click();
  await pageA.getByTestId('scene-item-menu-delete').click();
  await pageA.getByTestId('confirm-delete-group-btn').click();
  await expect(rigRow).toHaveCount(0);
  await expect(trussRow).toHaveAttribute('aria-level', '1');
  await expect(tree.getByTestId(`tree-item-${par1}`)).toHaveAttribute('aria-level', '2');
  await expect(tree.getByTestId(`tree-item-${desk}`)).toHaveAttribute('aria-level', '1');

  // 8. Delete an item, then undo from the worksheet toast
  await tree.getByTestId(`tree-item-${par2}`).locator('[data-testid^="scene-item-menu-"]').click();
  await pageA.getByTestId('scene-item-menu-delete').click();
  await expect(tree.getByTestId(`tree-item-${par2}`)).toHaveCount(0);
  await pageA.getByTestId('layers-undo-btn').click();
  await expect(tree.getByTestId(`tree-item-${par2}`)).toBeVisible();

  // 9. Venue layers: visibility toggle + isolate on the extruded meshes
  const venue = pageA.getByTestId('layers-venue-section');
  const eye = venue.locator('[data-testid^="layer-visibility-"]').first();
  await expect(eye).toHaveAttribute('aria-pressed', 'false');
  await eye.click();
  await expect(eye).toHaveAttribute('aria-pressed', 'true');
  await eye.click();
  await expect(eye).toHaveAttribute('aria-pressed', 'false');
  const iso = venue.locator('[data-testid^="layer-isolate-"]').first();
  await iso.click();
  await expect(iso).toHaveAttribute('aria-pressed', 'true');
  await iso.click();
  await expect(iso).toHaveAttribute('aria-pressed', 'false');
});
