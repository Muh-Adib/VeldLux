import { chromium } from '@playwright/test';
import { expect, test } from './harness';

const BASE = process.env.VLX_E2E_BASE ?? 'http://127.0.0.1:5176';

const TEST_CAD_DXF = [
  '0', 'SECTION', '2', 'HEADER',
  '9', '$INSUNITS', '70', '6',
  '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LWPOLYLINE', '8', 'A-WALL', '70', '1',
  '10', '-8', '20', '-6',
  '10', '8', '20', '-6',
  '10', '8', '20', '6',
  '10', '-8', '20', '6',
  '0', 'CIRCLE', '8', 'A-COL',
  '10', '0', '20', '0', '40', '0.45',
  '0', 'ENDSEC', '0', 'EOF',
].join('\n');

test('MCP status modal, 3D Object Delete/Restore, Visual Mode Bar click-to-place & DWG/DXF CAD extrusion work end-to-end', async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  try {
    await page.goto(BASE);
    await page.waitForSelector('canvas', { timeout: 20000 });

    // 1. Click TopBar MCP button -> opens McpStatusModal showing Streamable HTTP URL & 28 Tools
    await page.getByTestId('topbar-mcp-btn').click();
    const mcpModal = page.getByTestId('mcp-status-modal');
    await expect(mcpModal).toBeVisible();
    await expect(mcpModal).toContainText('/mcp');
    await expect(mcpModal).toContainText('28 Tools');
    await page.getByLabel('Close MCP Status Modal').click();
    await expect(mcpModal).toBeHidden();

    // 2. Upload multi-layer DXF inside 2D Floor Plan Studio -> inspect CAD layers & extrude to 3D Venue
    await page.getByTitle('2D Floor Plan Calibration & 3D Wall Extrusion Studio').click();
    const cadInput = page.getByTestId('floorplan-upload-input');
    await cadInput.setInputFiles({
      name: 'hall-test.dxf',
      mimeType: 'text/plain',
      buffer: Buffer.from(TEST_CAD_DXF, 'utf8'),
    });
    await expect(page.getByTestId('floorplan-cad-status')).toContainText('CAD parsed');
    await expect(page.locator('text=A-WALL')).toBeVisible();
    await expect(page.locator('text=A-COL')).toBeVisible();
    await page.getByTestId('floorplan-extrude-btn').click();

    // 3. Soft-delete an extruded 3D object from LayersPanel -> verify Deleted drawer + Restore
    const deleteButtons = page.locator('[data-testid^="delete-layer-"]');
    const beforeCount = await deleteButtons.count();
    expect(beforeCount).toBeGreaterThan(0);

    const firstDeleteBtn = deleteButtons.first();
    const firstDeleteTid = await firstDeleteBtn.getAttribute('data-testid');
    const targetLayerId = firstDeleteTid!.replace('delete-layer-', '');
    await firstDeleteBtn.click();

    await expect(page.getByTestId('layers-deleted-section')).toBeVisible();
    await page.getByTestId(`restore-layer-${targetLayerId}`).click();
    await expect(page.getByTestId(`delete-layer-${targetLayerId}`)).toBeVisible();

    // 4. Viewport Interactive Mode Bar: switch Pick Wall/Floor -> Place PJ (1-Click) -> click 3D canvas
    await page.getByTestId('tool-pick-target-btn').click();
    await expect(page.getByTestId('viewport-tool-hint')).toContainText('toggle it as a projection target');

    await page.getByTestId('tool-place-1click-btn').click();
    await expect(page.getByTestId('viewport-place-spec-select')).toBeVisible();
    await page.getByTestId('viewport-place-spec-select').selectOption('viewsonic-lsd400hd-st');

    const canvas = page.locator('canvas').first();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.click(box!.x + box!.width * 0.5, box!.y + box!.height * 0.55);

    // At least one projector placed (on blank canvas miss or mesh hit); check zero pageerrors
    await page.getByTestId('tool-place-2click-btn').click();
    await expect(page.getByTestId('viewport-tool-hint')).toContainText('Step 1/2');
    await page.getByTestId('tool-select-btn').click();

    // 5. Select an extruded layer -> Simulasikan Proyektor opens non-blocking side drawer scoped to selected object
    const firstLayerBtn = page.locator('[data-testid^="layer-row-"] button').first();
    await firstLayerBtn.click();
    await expect(page.getByTestId('selected-3d-object-bar')).toBeVisible();
    await page.getByTestId('simulate-selected-3d-btn').click();

    const drawer = page.getByTestId('feasibility-planner-modal');
    await expect(drawer).toBeVisible();
    await expect(page.getByTestId('planner-scope-selected')).toBeVisible();

    // Canvas left side remains unobstructed: switch visual mode while drawer is open
    await page.getByTestId('visual-mode-original').click();
    await page.getByTestId('visual-mode-studio').click();

    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
    await browser.close();
  }
});
