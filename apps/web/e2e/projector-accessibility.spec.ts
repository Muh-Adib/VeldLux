/**
 * Projector Selection Anti-Misclick, WCAG 2.2 AA Accessibility & Digital/Optical Capabilities E2E Suite
 *
 * Verifies in real Chromium + WebGL:
 *  1. 3D Building Misclick Lock (`Projectors (🔒 3D)` default `'select'` mode):
 *     Clicking 3D building walls, floors, or empty space while configuring a projector
 *     NEVER selects the 3D venue mesh (`selected-3d-object-bar` stays hidden) and
 *     NEVER closes `Projector inspector` (`Sticky Projector Inspector`).
 *  2. Optical vs Digital Shift & Datasheet Digital Adjustments (`H/V Keystone`, `Digital Zoom`,
 *     `Digital Image Shift`, `4-Corner Adjustment`, `Chassis Mount Optical Offset`):
 *     - Fixed Short-Throw (`ViewSonic LSD400HD-ST`) explains its `132%` Fixed Projection Offset
 *       (`Ceiling Inverted -> Eff -66%`) and enables live Digital Keystone `±15°`, Digital Zoom
 *       `0.8×–2.0×`, Digital H/V Shift `±20%`, and 4-Corner Adjustment.
 *     - Optical-Shift Projector (`Epson EB-L630SU`) displays live `Optical V-Shift` & `H-Shift`
 *       sliders with real `%` and meter displacement readouts.
 *  3. WCAG 2.1.1 Keyboard & 2.4.1 Bypass Blocks & 4.1.3 Status Messages:
 *     - Permanent `[role="status"][aria-live="polite"]` live region mounted before updates.
 *     - `[` and `]` cycle projectors via keyboard without touching the 3D canvas.
 *     - `I` shortcut and `Skip to Projector & Venue Settings` skip link move keyboard
 *       focus directly inside `#inspector-panel`.
 *  4. WCAG 2.5.8 Target Size Minimum (>= 24x24 CSS px) & WCAG 4.1.2 `aria-pressed` state.
 */
import { chromium, expect, test } from '@playwright/test';

const BASE = process.env.VLX_E2E_BASE ?? 'http://127.0.0.1:5175';

test('3D building misclick lock, sticky projector inspector, optical/digital shift controls & WCAG 2.2 AA compliance', async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  try {
    await page.goto(BASE);
    await page.waitForSelector('canvas', { timeout: 20_000 });

    // WCAG 4.1.3: Polite status live region is permanently mounted in DOM before any toast
    const liveRegion = page.getByTestId('studio-status-live-region');
    await expect(liveRegion).toHaveCount(1);
    await expect(liveRegion).toHaveAttribute('role', 'status');
    await expect(liveRegion).toHaveAttribute('aria-live', 'polite');

    // Default tool is Projectors (🔒 3D) with aria-pressed="true"
    const selectToolBtn = page.getByTestId('tool-select-btn');
    const edit3dToolBtn = page.getByTestId('tool-edit-3d-btn');
    await expect(selectToolBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(edit3dToolBtn).toHaveAttribute('aria-pressed', 'false');

    // Add Projector #1: Fixed Short-Throw ViewSonic LSD400HD-ST (132% Fixed Offset, Digital Keystone ±15°, 4-Corner, Digital Zoom 0.8x-2.0x)
    await page.getByTestId('topbar-add-projector-btn').click();
    await page.getByTestId('add-projector-model-select').selectOption('viewsonic-lsd400hd-st');
    await page.getByTestId('confirm-add-projector-btn').click();

    const pjInspector = page.getByLabel('Projector inspector');
    await expect(pjInspector).toBeVisible();

    // Verify Fixed Optical Offset explainer + Chassis Mount Ceiling Inverted (-66% from 132% datasheet offset)
    await expect(page.getByTestId('inspector-fixed-offset-explainer')).toContainText('132%');
    await page.getByTestId('inspector-chassis-mount-select').selectOption('ceiling-inverted');
    await expect(page.getByTestId('inspector-fixed-offset-explainer')).toContainText('-66%');

    // Verify Digital Adjustments (H/V Keystone ±15°, 4-Corner Adjustment, Digital Zoom 0.8x-2x, Digital Shift ±20%)
    const digitalPanel = page.getByTestId('inspector-digital-adjustments');
    await expect(digitalPanel).toBeVisible();
    await expect(page.getByTestId('inspector-digital-spec-badges')).toContainText('±15° / ±15°');
    await expect(page.getByTestId('inspector-digital-spec-badges')).toContainText('4-Corner Adjustment ✓');
    await expect(page.getByTestId('inspector-digital-spec-badges')).toContainText('0.8×–2×');

    // Apply manual Digital V-Shift (+12%) & Digital Zoom (0.85x) and verify visible values + 3D HUD DIGITAL WARP badge
    await page.getByTestId('inspector-digital-zoom-slider').fill('0.85');
    await page.getByTestId('inspector-digital-vshift-slider').fill('12');
    await page.getByTestId('inspector-keystone-v-slider').fill('8');
    await expect(page.getByTestId('inspector-digital-zoom-readout')).toContainText('0.85×');
    await expect(page.getByTestId('inspector-digital-vshift-readout')).toContainText('+12%');
    await expect(page.getByTestId('selected-projector-hud')).toContainText('DIGITAL WARP');

    // Toggle 4-Corner Adjustment directly in Inspector, verify zero HUD/Toolbar overlap & capture visual proof
    await page.getByTestId('inspector-4corner-toggle').check();
    await expect(page.getByTestId('inspector-4corner-nw-u')).toBeVisible();
    const hudBox = await page.getByTestId('selected-projector-hud').boundingBox();
    const toolBarBox = await page.getByTestId('viewport-tool-bar').boundingBox();
    expect(hudBox).not.toBeNull();
    expect(toolBarBox).not.toBeNull();
    const overlapsVertically =
      hudBox!.y < toolBarBox!.y + toolBarBox!.height - 1 &&
      toolBarBox!.y < hudBox!.y + hudBox!.height - 1;
    const overlapsHorizontally =
      hudBox!.x < toolBarBox!.x + toolBarBox!.width - 1 &&
      toolBarBox!.x < hudBox!.x + hudBox!.width - 1;
    expect(overlapsVertically && overlapsHorizontally).toBe(false);
    await page.screenshot({
      path: '/Users/macprom12020/.gemini/antigravity/brain/f6b082da-0aef-4dc2-ae53-bba5ba6ec9ab/verified_accessibility_and_digital_optics.png',
    });

    // Add Projector #2: Optical-Shift Epson EB-L630SU (V ±50%, H ±20%, Keystone ±30°)
    await page.getByTestId('topbar-add-projector-btn').click();
    await page.getByTestId('add-projector-model-select').selectOption('epson-eb-l630su');
    await page.getByTestId('confirm-add-projector-btn').click();

    await expect(page.getByTestId('inspector-vshift-slider')).toBeVisible();
    await expect(page.getByTestId('inspector-hshift-slider')).toBeVisible();
    await expect(page.getByTestId('inspector-vshift-readout')).toContainText('%');
    await expect(page.getByTestId('inspector-digital-spec-badges')).toContainText('±30° / ±30°');

    const hud = page.getByTestId('selected-projector-hud');
    const secondPjText = await hud.innerText();

    // 1. Click across 3D building walls, floor & empty canvas in default Projectors (🔒 3D) mode:
    //    MUST NOT select 3D building mesh and MUST NOT close Projector inspector!
    const canvas = page.locator('canvas').first();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    for (const [rx, ry] of [
      [0.5, 0.5],
      [0.35, 0.45],
      [0.65, 0.55],
      [0.12, 0.18],
    ] as const) {
      await page.mouse.click(box!.x + box!.width * rx, box!.y + box!.height * ry);
      await page.waitForTimeout(80);
      await expect(page.getByTestId('selected-3d-object-bar')).toHaveCount(0);
      await expect(pjInspector).toBeVisible();
    }

    // 2. WCAG 2.1.1 Keyboard cycling '[' and ']' switches projectors & announces in live region
    await page.keyboard.press('[');
    await expect(hud).not.toHaveText(secondPjText);
    await expect(liveRegion).toContainText('Projector 1/2');

    await page.keyboard.press(']');
    await expect(liveRegion).toContainText('Projector 2/2');

    // 3. Pressing 'I' moves keyboard focus directly inside #inspector-panel
    await page.keyboard.press('i');
    const focusedInsideInspector = await page.evaluate(() => {
      const panel = document.getElementById('inspector-panel');
      return Boolean(panel && panel.contains(document.activeElement));
    });
    expect(focusedInsideInspector).toBe(true);

    await page.evaluate(() => document.getElementById('main-viewport')?.focus());

    // 4. WCAG 2.4.1 Skip Link: focusing first skip-link reveals it and activating focuses #inspector-panel
    const firstSkipLink = page.locator('a.skip-link').first();
    await firstSkipLink.focus();
    const skipBox = await firstSkipLink.boundingBox();
    expect(skipBox).not.toBeNull();
    expect(skipBox!.height).toBeGreaterThanOrEqual(24);
    await page.keyboard.press('Enter');
    const skipFocusedInspector = await page.evaluate(() => {
      const panel = document.getElementById('inspector-panel');
      return Boolean(panel && panel.contains(document.activeElement));
    });
    expect(skipFocusedInspector).toBe(true);

    // 5. WCAG 2.5.8 Target Size Minimum (>= 24x24 CSS px)
    const targetViolations = await page.evaluate(() => {
      const selectors = [
        '[data-testid="viewport-tool-bar"] button',
        '[data-testid="viewport-camera-presets"] button',
        '[data-testid="viewport-visual-controls"] button',
        '[data-testid="selected-projector-hud"] button',
        '#inspector-panel button[aria-label]',
      ];
      const bad: string[] = [];
      for (const sel of selectors) {
        for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          if (r.width < 23.5 || r.height < 23.5) {
            bad.push(
              `${el.dataset.testid || el.getAttribute('aria-label') || el.innerText.trim()}: ${r.width.toFixed(1)}x${r.height.toFixed(1)}`,
            );
          }
        }
      }
      return bad;
    });
    expect(targetViolations).toEqual([]);

    // 6. Opt-in 'Edit 3D Mesh' unlocks 3D mesh editing, Esc re-locks 3D first, '← Venue' returns to Venue Studio
    await edit3dToolBtn.click();
    await expect(edit3dToolBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('viewport-tool-hint')).toContainText('3D Mesh Edit unlocked');

    await page.evaluate(() => document.getElementById('main-viewport')?.focus());
    await page.keyboard.press('Escape');
    await expect(selectToolBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(pjInspector).toBeVisible();

    await page.getByTestId('inspector-deselect-btn').click();
    await expect(page.getByLabel('Venue and Environment Inspector')).toBeVisible();

    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
    await browser.close();
  }
});
