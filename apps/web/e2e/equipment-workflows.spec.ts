/**
 * Workstream B (Phase 4) E2E — Interactive Stage Datum (F-09),
 * LED Wall Editor (A04), and Fixture Spec / DMX Conflict / Analytical Lighting UI.
 */
import { addCatalogDevice, closeAnyModal, expect, test } from './harness';

test.describe.configure({ mode: 'serial' });

test('edits Stage Datum (F-09), adds/updates LED Wall (A04), and detects/resolves DMX overlap on fixtures', async ({
  pageA,
}) => {
  await pageA.waitForSelector('canvas', { timeout: 20000 });
  await closeAnyModal(pageA);

  // 1. Edit Stage Datum (F-09) in Venue Overview
  await expect(pageA.getByTestId('stage-datum-editor')).toBeVisible();
  await pageA.getByTestId('datum-label-input').fill('FOH Center Datum');
  await pageA.getByTestId('datum-unit-select').selectOption('mm');
  await pageA.getByTestId('datum-origin-x').fill('2');
  await expect(pageA.getByTestId('datum-readout')).toContainText('mm');

  // Undo & Redo check on datum label
  await pageA.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(pageA.getByTestId('datum-origin-x')).toHaveValue('0');
  await pageA.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(pageA.getByTestId('datum-origin-x')).toHaveValue('2');

  // 2. Add & edit LED Wall (A04) and verify equipment inventory updates
  await pageA.getByTestId('add-led-wall-btn').click();
  await expect(pageA.getByTestId('led-wall-editor')).toContainText('12 cab');
  // Venue list is compact; selecting a wall opens the LED Wall inspector
  await pageA.locator('[data-testid^="led-wall-select-"]').first().click();
  await expect(pageA.getByTestId('led-wall-inspector')).toBeVisible();
  await expect(pageA.locator('[data-testid^="led-wall-name-"]').first()).toHaveValue('LED Wall 1');
  // Absen PL2.5 Pro V10 (500×500 mm, 200×200 px): 4×3 → 2.00 × 1.50 m, 800×600 px
  await expect(pageA.getByTestId('led-wall-summary')).toContainText('12 cab');
  await expect(pageA.getByTestId('led-wall-summary')).toContainText('800×600 px');

  const colsInput = pageA.locator('[data-testid^="led-wall-cols-"]').first();
  await colsInput.fill('6');
  await expect(pageA.getByTestId('led-wall-summary')).toContainText('18 cab');
  await expect(pageA.getByTestId('led-wall-summary')).toContainText('3.00 × 1.50 m');
  await pageA.getByTestId('inspector-deselect-btn').click();
  await expect(pageA.getByTestId('led-wall-editor')).toContainText('18 cab');

  // 3. Add two LED PAR fixtures, link specs, trigger & resolve DMX overlap
  await addCatalogDevice(pageA, 'lighting', 'generic-led-par-rgbw');
  await pageA.getByTestId('fixture-spec-select').selectOption('generic-led-par-rgbw');
  await pageA.getByTestId('fixture-dmx-universe').fill('1');
  await pageA.getByTestId('fixture-dmx-address').fill('1');
  await expect(pageA.getByTestId('fixture-dmx-status')).toContainText('DMX U1.1 OK');
  await expect(pageA.getByTestId('fixture-sim-readout')).toContainText('analytical-cone-estimate');

  // Add second PAR overlapping U1.2 (since 4ch uses 1..4)
  await addCatalogDevice(pageA, 'lighting', 'generic-led-par-rgbw');
  await pageA.getByTestId('fixture-spec-select').selectOption('generic-led-par-rgbw');
  await pageA.getByTestId('fixture-dmx-universe').fill('1');
  await pageA.getByTestId('fixture-dmx-address').fill('2');
  await expect(pageA.getByTestId('fixture-dmx-status')).toContainText(/overlap/i);

  // Resolve overlap by moving to channel 20
  await pageA.getByTestId('fixture-dmx-address').fill('20');
  await expect(pageA.getByTestId('fixture-dmx-status')).toContainText('DMX U1.20 OK');
});
