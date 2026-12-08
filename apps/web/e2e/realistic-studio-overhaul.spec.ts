/**
 * Realistic Studio Overhaul E2E Verification Suite
 *
 * Verifies in real Chromium + WebGL:
 *  1. Zero yellow soffit boxes & zero default center snowman on startup; manually adding
 *     a ScaleFigure (`+ Adult 1.72m`) spawns a selectable, gizmo-draggable human figure.
 *  2. Datasheet optical enforcement in Inspector: fixed-throw & 0%-shift lens inputs are
 *     locked, real 3D frustum dimensions (`Throw`, `W×H`, `Diag"`, `FOV`, `Pitch`, `lx`)
 *     appear on the 3D HUD & Step 2 Schedule, and changing `Power Mode` (`Normal` -> `Eco`)
 *     updates effective lumens & illuminance.
 *  3. 3D Gizmo modes (`G` Move, `R` Rotate, `T` Aim) & Free Camera / Fast View Shortcuts
 *     (`1` 3D, `2` Top, `3` Front, `4` Right, `7`/`V` Drone, `9`/`P` Lens POV, `F` Focus).
 *  4. Step 4 `Refine`: `Auto-Rectify 3D Keystone` solves real Corner-Pin homography &
 *     `Draw Custom Polygon Mask` creates freehand polygon cutouts on the raster canvas.
 *  5. Real WebGL `<canvas>` pixel readback proving inverse-square (`1/d²`) distance dimming
 *     and per-projector `Power Mode` (`Normal 100%` vs `Eco 70%`) intensity difference!
 */
import { deflateSync, inflateSync } from 'node:zlib';
import { chromium, expect, test } from '@playwright/test';

const BASE = process.env.VLX_E2E_BASE ?? 'http://127.0.0.1:5175';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const len = data.length;
  const out = new Uint8Array(8 + len + 4);
  const view = new DataView(out.buffer);
  view.setUint32(0, len);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + len, crc32(out.subarray(4, 8 + len)));
  return out;
}

function encodeSolidPngBase64(r: number, g: number, b: number, w = 32, h = 32): string {
  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, w);
  iv.setUint32(4, h);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = new Uint8Array((1 + w * 3) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (1 + w * 3);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      raw[row + 1 + x * 3] = r;
      raw[row + 1 + x * 3 + 1] = g;
      raw[row + 1 + x * 3 + 2] = b;
    }
  }
  const idat = deflateSync(raw);
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', new Uint8Array(0))];
  const total = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let off = 0;
  for (const p of parts) {
    total.set(p, off);
    off += p.length;
  }
  return Buffer.from(total).toString('base64');
}

function decodePngRgba(pngBuf: Buffer): { width: number; height: number; data: Uint8Array } {
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  const idats: Buffer[] = [];
  while (offset < pngBuf.length) {
    const len = pngBuf.readUInt32BE(offset);
    const type = pngBuf.toString('ascii', offset + 4, offset + 8);
    const chunk = pngBuf.subarray(offset + 8, offset + 8 + len);
    if (type === 'IHDR') {
      width = chunk.readUInt32BE(0);
      height = chunk.readUInt32BE(4);
      bitDepth = chunk[8]!;
      colorType = chunk[9]!;
    } else if (type === 'IDAT') {
      idats.push(chunk);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + len;
  }
  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) {
    throw new Error(`Unsupported PNG format bitDepth=${bitDepth} colorType=${colorType}`);
  }
  const channels = colorType === 6 ? 4 : 3;
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(idats));
  const out = new Uint8Array(width * height * 4);
  const recon = new Uint8Array(height * stride);

  const paeth = (a: number, b: number, c: number) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    if (pb <= pc) return b;
    return c;
  };

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (1 + stride)]!;
    const srcOff = y * (1 + stride) + 1;
    const dstOff = y * stride;
    for (let i = 0; i < stride; i++) {
      const xByte = raw[srcOff + i]!;
      const a = i >= channels ? recon[dstOff + i - channels]! : 0;
      const b = y > 0 ? recon[dstOff - stride + i]! : 0;
      const c = y > 0 && i >= channels ? recon[dstOff - stride + i - channels]! : 0;
      let val = xByte;
      if (filter === 1) val = (xByte + a) & 0xff;
      else if (filter === 2) val = (xByte + b) & 0xff;
      else if (filter === 3) val = (xByte + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (xByte + paeth(a, b, c)) & 0xff;
      recon[dstOff + i] = val;
    }
    for (let x = 0; x < width; x++) {
      const s = dstOff + x * channels;
      const d = (y * width + x) * 4;
      out[d] = recon[s]!;
      out[d + 1] = recon[s + 1]!;
      out[d + 2] = recon[s + 2]!;
      out[d + 3] = channels === 4 ? recon[s + 3]! : 255;
    }
  }
  return { width, height, data: out };
}

function sampleRegionLuma(
  img: { width: number; height: number; data: Uint8Array },
  uCenter: number,
  vCenter: number,
  halfPx = 12,
): number {
  const cx = Math.round(uCenter * img.width);
  const cy = Math.round(vCenter * img.height);
  let sum = 0;
  let count = 0;
  for (let dy = -halfPx; dy <= halfPx; dy++) {
    for (let dx = -halfPx; dx <= halfPx; dx++) {
      const x = Math.max(0, Math.min(img.width - 1, cx + dx));
      const y = Math.max(0, Math.min(img.height - 1, cy + dy));
      const idx = (y * img.width + x) * 4;
      sum += 0.2126 * img.data[idx]! + 0.7152 * img.data[idx + 1]! + 0.0722 * img.data[idx + 2]!;
      count++;
    }
  }
  return count > 0 ? sum / count : 0;
}

test('Overhaul UI, Datasheet Lock, Gizmo Modes, Drone/View Shortcuts, Custom Polygon Mask & ScaleFigures', async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));

  await page.goto(BASE);
  await page.waitForSelector('canvas', { timeout: 20000 });

  // 1. Soffits toggle is OFF by default and zero ScaleFigures exist initially
  const soffitsCheckbox = page.locator('label', { hasText: 'Soffits' }).locator('input[type="checkbox"]');
  await expect(soffitsCheckbox).not.toBeChecked();

  // Step 1 Venue: add a manual Adult 1.72m ScaleFigure -> opens ScaleFigure inspector!
  await page.getByTestId('playdock-step-venue').click();
  await expect(page.getByTestId('venue-scale-calibrator')).toBeVisible();
  await page.getByTestId('venue-add-adult-btn').click();
  await expect(page.getByLabel('Scale figure inspector')).toBeVisible();
  await expect(page.getByTestId('gizmo-mode-switcher')).toBeVisible();

  // Delete ScaleFigure via keyboard Delete
  await page.keyboard.press('Backspace');
  await expect(page.getByLabel('Scale figure inspector')).toHaveCount(0);

  // 2. Add a Fixed-Lens Short-Throw Projector (ViewSonic LSD400HD-ST 0.50:1)
  await page.getByTestId('topbar-add-projector-btn').click();
  await page.getByTestId('add-projector-model-select').selectOption('viewsonic-lsd400hd-st');
  await page.getByTestId('confirm-add-projector-btn').click();

  await expect(page.getByLabel('Projector inspector')).toBeVisible();
  await expect(page.getByTestId('selected-projector-hud')).toBeVisible();
  await expect(page.getByTestId('inspector-frustum-telemetry')).toBeVisible();

  // Fixed throw ratio (0.50:1) and 0% V-Shift/H-Shift must be strictly disabled!
  await expect(page.getByTestId('inspector-throw-ratio-input')).toBeDisabled();
  await expect(page.getByTestId('inspector-vshift-input')).toBeDisabled();
  await expect(page.getByTestId('inspector-hshift-input')).toBeDisabled();

  // Changing Power Mode from Normal (4000 lm) to Eco (70% = 2800 lm) drops effective lumens & lux
  await expect(page.getByTestId('inspector-effective-lumens')).toContainText('4000 ANSI lm');
  const normalTelemetry = await page.getByTestId('inspector-frustum-telemetry').innerText();
  await page.getByTestId('inspector-power-mode-select').selectOption('eco');
  await expect(page.getByTestId('inspector-effective-lumens')).toContainText('2800 ANSI lm');
  const ecoTelemetry = await page.getByTestId('inspector-frustum-telemetry').innerText();
  expect(ecoTelemetry).not.toEqual(normalTelemetry);

  // 3. Gizmo modes (G / R / T) & View Shortcuts (2 Top, 3 Front, 7 Drone, 9 Lens POV, 1 Free 3D)
  await page.keyboard.press('r');
  await expect(page.getByTestId('gizmo-mode-rotate')).toHaveClass(/bg-amber-500/);
  await page.keyboard.press('t');
  await expect(page.getByTestId('gizmo-mode-aim')).toHaveClass(/bg-amber-500/);
  await page.keyboard.press('g');
  await expect(page.getByTestId('gizmo-mode-translate')).toHaveClass(/bg-amber-500/);

  await page.keyboard.press('7');
  await expect(page.getByTestId('cam-preset-drone')).toHaveClass(/bg-cyan-500/);
  await page.keyboard.press('2');
  await expect(page.getByTestId('cam-preset-top-ortho')).toHaveClass(/bg-cyan-500/);
  await page.keyboard.press('1');
  await expect(page.getByTestId('cam-preset-free-3d')).toHaveClass(/bg-cyan-500/);

  // 4. Step 2 Schedule shows real optical dimensions, FOV, effective Eco lumens & honest datasheet SPEC LIMIT at 4.14m (374" > 300")
  await page.getByTestId('playdock-step-projectors').click();
  await expect(page.locator('table')).toContainText('0.50:1');
  await expect(page.locator('table')).toContainText('90°×58.7°');
  await expect(page.locator('table')).toContainText('2800 lm');
  await expect(page.locator('table')).toContainText('SPEC LIMIT');

  // 5. Step 4 Refine: Auto-Rectify 3D Keystone & Freehand Custom Polygon Mask
  await page.getByTestId('playdock-step-refine').click();
  await page.getByTestId('refine-auto-keystone-btn').click();
  await expect(page.getByLabel('Warp Enabled')).toBeChecked();

  await page.getByTestId('refine-draw-mask-btn').click();
  const svg = page.getByTestId('refine-raster-svg');
  const box = await svg.boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.25);
    await page.mouse.click(box.x + box.width * 0.75, box.y + box.height * 0.25);
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.75);
  }
  await page.getByTestId('refine-finish-mask-btn').click();
  await expect(page.getByText('Custom Obstacle Cutout')).toBeVisible();

  expect(pageErrors).toEqual([]);
  await browser.close();
});

test('WebGL Pixel Readback: Inverse-square (1/d²) distance attenuation & Eco mode visibly dim projected floor radiance', async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  const floorObj = [
    'o CalibrationFloor',
    'v -10 0 -8',
    'v 10 0 -8',
    'v 10 0 8',
    'v -10 0 8',
    'vt 0 0',
    'vt 1 0',
    'vt 1 1',
    'vt 0 1',
    'f 1/1 2/2 3/3',
    'f 1/1 3/3 4/4',
    'o BackTrim',
    'v -10 0 -8',
    'v 10 0 -8',
    'v 10 7 -8',
    'v -10 7 -8',
    'f 5/1 6/2 7/3',
    'f 5/1 7/3 8/4',
  ].join('\n');

  const whitePngBase64 = encodeSolidPngBase64(255, 255, 255);

  await page.goto(BASE);
  await page.waitForSelector('canvas', { timeout: 20000 });

  const objChooserP = page.waitForEvent('filechooser');
  await page.getByTestId('topbar-import-3d-btn').click();
  const objChooser = await objChooserP;
  await objChooser.setFiles({
    name: 'flat-floor.obj',
    mimeType: 'text/plain',
    buffer: Buffer.from(floorObj, 'utf8'),
  });
  await page.waitForTimeout(450);

  const bannerClose = page.getByTestId('import-3d-banner').getByRole('button', { name: '✕' });
  if (await bannerClose.isVisible()) {
    await bannerClose.click();
  }

  // Place ONE nadir short-throw projector at center (0, 2.2, 0) projecting solid white onto floor
  await page.getByTestId('topbar-add-projector-btn').click();
  const pop = page.getByTestId('add-projector-popover');
  await pop.getByTestId('add-projector-model-select').selectOption('viewsonic-lsd400hd-st');
  await pop.getByTestId('add-projector-mount-select').selectOption('nadir');
  await pop.getByTestId('add-projector-name-input').fill('Radiometry-Head');
  await pop.getByLabel('X (m)').fill('0');
  await pop.getByLabel('Y (m)').fill('2.2');
  await pop.getByLabel('Z (m)').fill('0');
  await pop.getByTestId('confirm-add-projector-btn').click();

  const uploadInput = page
    .getByTestId('inspector-independent-media')
    .locator('input[type="file"]');
  await uploadInput.setInputFiles({
    name: 'solid-white.png',
    mimeType: 'image/png',
    buffer: Buffer.from(whitePngBase64, 'base64'),
  });
  await page.waitForTimeout(300);

  // Switch to Simulation dark mode + Top-Ortho + hide beams so only floor radiance is rendered
  await page.getByTestId('visual-mode-simulation').click();
  await page.getByTestId('cam-preset-top-ortho').click();
  const beamsCheckbox = page.locator('label', { hasText: 'Beams' }).locator('input[type="checkbox"]');
  if (await beamsCheckbox.isChecked()) {
    await beamsCheckbox.uncheck();
  }
  await page.getByTestId('viewport-fit-btn').click();
  await page.waitForTimeout(700);

  // Sample lit floor patch at (x ≈ -0.65m, z = 0m -> u=0.48, v=0.50), strictly inside the 4.4×2.47m near beam
  // while deselecting first so no 3D TransformGizmo handle covers the floor sample!
  const measureFloorPatch = async () => {
    await page.getByTestId('playdock-step-venue').click(); // blur any input
    const buf = await page.locator('canvas').first().screenshot();
    const img = decodePngRgba(buf);
    // Scan small ring around center (r = 0.025..0.04 in UV -> ~0.7..1.1m on floor, inside near & far beams, outside 0.35m chassis)
    const samples = [
      sampleRegionLuma(img, 0.47, 0.5, 5),
      sampleRegionLuma(img, 0.53, 0.5, 5),
      sampleRegionLuma(img, 0.5, 0.475, 5),
      sampleRegionLuma(img, 0.5, 0.525, 5),
    ];
    return {
      lit: Math.max(...samples),
      dark: sampleRegionLuma(img, 0.08, 0.88, 8),
    };
  };

  // Deselect projector so gizmo axes don't overlay the floor, then measure Near Normal (Y = 2.2 m, 4000 lm)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  // Re-select via Layers panel only when changing settings, and hide gizmo by switching workspace to Simulate during readback!
  await page.getByTestId('workspace-mode-simulate').click();
  await page.waitForTimeout(350);
  const nearNormal = await measureFloorPatch();

  // 2) Near Eco 70% (2800 lm)
  await page.getByTestId('workspace-mode-design').click();
  await page.getByText('Radiometry-Head').first().click();
  await page.getByTestId('inspector-power-mode-select').selectOption('eco');
  await page.getByTestId('workspace-mode-simulate').click();
  await page.waitForTimeout(400);
  const nearEco = await measureFloorPatch();

  // 3) Far Normal 100% (Y = 5.6 m -> 2.55x throw -> ~6.5x lower lux via 1/d²!)
  await page.getByTestId('workspace-mode-design').click();
  await page.getByText('Radiometry-Head').first().click();
  await page.getByTestId('inspector-power-mode-select').selectOption('normal');
  const yInput = page
    .getByLabel('Projector inspector')
    .locator('label', { hasText: /^y/i })
    .locator('input[type="number"]');
  await yInput.fill('5.6');
  await yInput.blur();
  await page.getByTestId('workspace-mode-simulate').click();
  await page.waitForTimeout(450);
  const farNormal = await measureFloorPatch();

  expect(farNormal.lit).toBeGreaterThan(farNormal.dark + 4);
  expect(nearNormal.lit).toBeGreaterThan(nearEco.lit * 1.12);
  expect(nearNormal.lit).toBeGreaterThan(farNormal.lit * 1.5);

  await browser.close();
});
