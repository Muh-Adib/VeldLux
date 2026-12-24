/**
 * Unified Worksheet UI & Tree Hierarchy E2E Acceptance Test
 */
import { closeAnyModal, expect, test } from './harness';

test.describe.configure({ mode: 'serial' });

test('Unified Worksheet UI: Tree hierarchy, filter chips, catalog addition, connection & constraints', async ({
  pageA,
}) => {
  await pageA.waitForSelector('canvas', { timeout: 20000 });
  await closeAnyModal(pageA);

  // 1. Verify Unified Worksheet Panel title and filter chips
  const panel = pageA.getByTestId('unified-worksheet-panel');
  await expect(panel).toBeVisible();
  await expect(pageA.getByTestId('layers-panel-title')).toContainText('Lembar Kerja Perangkat');

  const chipsBar = pageA.getByTestId('filter-chips-bar');
  await expect(chipsBar).toBeVisible();
  await expect(pageA.getByTestId('filter-chip-all')).toBeVisible();
  await expect(pageA.getByTestId('filter-chip-display')).toBeVisible();
  await expect(pageA.getByTestId('filter-chip-lighting')).toBeVisible();
  await expect(pageA.getByTestId('filter-chip-control-power')).toBeVisible();

  // 2. Open "+ Perangkat" modal and add a PAR light and a grandMA3 compact console
  await pageA.getByTestId('add-equipment-btn').click();
  await expect(pageA.getByRole('dialog', { name: 'Tambah Perangkat Produksi' })).toBeVisible();

  // Switch to Lighting tab and add PAR fixture
  await pageA.getByRole('button', { name: 'Lighting' }).click();
  await pageA.getByRole('button', { name: /Chauvet Freedom Par/i }).click();

  // Open popover again and switch to Control & Power tab to add grandMA3 compact console
  await pageA.getByTestId('add-equipment-btn').click();
  await pageA.getByRole('button', { name: 'Control & Power' }).click();
  await pageA.getByRole('button', { name: /grandMA3 compact/i }).click();

  // 3. Verify tree items added
  const tree = pageA.getByTestId('unified-tree-container');
  await expect(tree).toContainText('Chauvet Freedom Par Q4');
  await expect(tree).toContainText('grandMA3 compact');

  // 4. Test Category Filter Chips
  await pageA.getByTestId('filter-chip-lighting').click();
  await expect(tree).toContainText('Chauvet Freedom Par Q4');
  await expect(tree).not.toContainText('grandMA3 compact');

  await pageA.getByTestId('filter-chip-control-power').click();
  await expect(tree).toContainText('grandMA3 compact');
  await expect(tree).not.toContainText('Chauvet Freedom Par Q4');

  await pageA.getByTestId('filter-chip-all').click();
  await expect(tree).toContainText('Chauvet Freedom Par Q4');
  await expect(tree).toContainText('grandMA3 compact');

  // 5. Create a new nested Folder and Projection Group
  await pageA.getByTestId('create-folder-btn').click();
  await pageA.getByPlaceholder(/Nama Folder/i).fill('Lighting Rig Main');
  await pageA.getByRole('button', { name: 'Buat Folder' }).click();
  await expect(tree).toContainText('Lighting Rig Main');

  await pageA.getByTestId('create-projection-group-btn').click();
  await pageA.getByPlaceholder(/Nama Layar/i).fill('Layar Panggung');
  await pageA.getByRole('button', { name: 'Buat Layar' }).click();
  await expect(tree).toContainText('Layar Panggung');

  // 6. Test Projection Group constraint: Non-projector moving into Projection Group MUST be rejected
  const parRow = tree.locator('[data-testid^="tree-item-"]').filter({ hasText: 'Chauvet Freedom Par' });
  await parRow.getByTitle(/Pindah ke/i).click();

  // Select "Layar Panggung [Grup Proyeksi (Layar)]" as target
  await pageA.getByRole('combobox').selectOption({ label: 'Layar Panggung [Grup Proyeksi (Layar)]' });
  await pageA.getByRole('button', { name: 'Simpan Perpindahan' }).click();

  // Rejection error message must be shown
  await expect(pageA.getByText('Grup proyeksi (layar/blend) hanya dapat berisi proyektor.')).toBeVisible();
  await pageA.getByRole('button', { name: 'Batal' }).click();

  // 7. Verify Inspector for selected fixture shows Connections section and Rig validator
  await parRow.click();
  const inspector = pageA.locator('#inspector-panel');
  await expect(inspector).toBeVisible();
  await expect(inspector).toContainText('Koneksi & Kabel');
  await expect(inspector).toContainText('Auto-patch');
  await expect(inspector).toContainText('Auto-chain');

  // 8. Delete PAR fixture and verify Keyboard / Action
  await parRow.getByTitle(/Rename/i).click();
});
