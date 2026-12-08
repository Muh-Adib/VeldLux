/**
 * GitHub Issue #4 Pixel-Readback E2E Verification
 *
 * Proves actual rendered WebGL <canvas> pixels (not DOM labels/selects):
 *  1) 3 independent projectors with distinct custom PNG textures render Red, Green, and Blue on distinct non-overlapping floor zones.
 *  2) 12 unique independent custom PNG textures + 4 empty groups fit within MAX_GPU_TEXTURE_SLOTS = 12 without false capacity warnings.
 *  3) 13th unique independent projector NEVER silently aliases to Slot 0 (pure Blue); it triggers `gpu-capacity-warning` AND renders amber/charcoal hazard stripes in WebGL pixels.
 */
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';
import { chromium, type Page } from '@playwright/test';
import { createProjectFromPreset, hydrateProjectorHead, type VeldLuxProject } from '../../../packages/core/src/index';
import { closeAnyModal, expect, test } from './harness';

const BASE = process.env.VLX_E2E_BASE ?? 'http://127.0.0.1:5176';

const SCREENSHOT_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../docs/automation/evidence/screenshots-2026-12-06',
);
mkdirSync(SCREENSHOT_DIR, { recursive: true });

/* --------------------------------------------------------------------------
 * Minimal zero-dep PNG encoder (for solid test images) & decoder (for canvas PNG)
 * -------------------------------------------------------------------------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, 'ascii');
  Buffer.from(data).copy(out, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  out.writeUInt32BE(crc, 8 + data.length);
  return out;
}

function encodeSolidPngDataUrl(r: number, g: number, b: number, width = 16, height = 16): string {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB

  const rowStride = 1 + width * 3;
  const raw = Buffer.alloc(rowStride * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * rowStride;
    raw[rowOff] = 0; // None filter
    for (let x = 0; x < width; x++) {
      const px = rowOff + 1 + x * 3;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
    }
  }

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const full = Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${full.toString('base64')}`;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

interface DecodedPng {
  width: number;
  height: number;
  rgba: Uint8Array;
}

function decodePng(buf: Buffer): DecodedPng {
  let pos = 8; // skip PNG signature
  let width = 0;
  let height = 0;
  let colorType = 6;
  const idatChunks: Buffer[] = [];

  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString('ascii');
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9]!;
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + len;
  }

  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const raw = inflateSync(Buffer.concat(idatChunks));
  const rowBytes = width * bpp;
  const unpacked = new Uint8Array(width * height * bpp);

  for (let y = 0; y < height; y++) {
    const inOff = y * (1 + rowBytes);
    const filter = raw[inOff]!;
    const outOff = y * rowBytes;
    const prevOff = (y - 1) * rowBytes;

    for (let i = 0; i < rowBytes; i++) {
      const x = raw[inOff + 1 + i]!;
      const a = i >= bpp ? unpacked[outOff + i - bpp]! : 0;
      const b = y > 0 ? unpacked[prevOff + i]! : 0;
      const c = y > 0 && i >= bpp ? unpacked[prevOff + i - bpp]! : 0;
      let val = x;
      if (filter === 1) val = (x + a) & 0xff;
      else if (filter === 2) val = (x + b) & 0xff;
      else if (filter === 3) val = (x + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (x + paethPredictor(a, b, c)) & 0xff;
      unpacked[outOff + i] = val;
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    if (bpp === 4) {
      rgba[i * 4] = unpacked[i * 4]!;
      rgba[i * 4 + 1] = unpacked[i * 4 + 1]!;
      rgba[i * 4 + 2] = unpacked[i * 4 + 2]!;
      rgba[i * 4 + 3] = unpacked[i * 4 + 3]!;
    } else if (bpp === 3) {
      rgba[i * 4] = unpacked[i * 3]!;
      rgba[i * 4 + 1] = unpacked[i * 3 + 1]!;
      rgba[i * 4 + 2] = unpacked[i * 3 + 2]!;
      rgba[i * 4 + 3] = 255;
    } else {
      const g = unpacked[i]!;
      rgba[i * 4] = g;
      rgba[i * 4 + 1] = g;
      rgba[i * 4 + 2] = g;
      rgba[i * 4 + 3] = 255;
    }
  }
  return { width, height, rgba };
}

async function loadSnapshotViaOpen(page: Page, project: VeldLuxProject, fileName: string): Promise<void> {
  const chooserP = page.waitForEvent('filechooser', { timeout: 10000 });
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  const chooser = await chooserP;
  await chooser.setFiles({
    name: fileName,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  });
  // Allow Three.js TextureLoader & R3F shader uniforms + 2 animation frames to settle
  await page.waitForTimeout(500);
  await page.evaluate(
    () => new Promise<void>((res) => requestAnimationFrame(() => requestAnimationFrame(() => res()))),
  );
}

function buildBaseStudioProject(name: string): VeldLuxProject {
  const p = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
  return {
    ...p,
    name,
    ambientLux: 0,
    layoutBrightness: 0.25,
    cameraMode: 'top-ortho',
    humanReferenceVisible: false,
    venue: {
      ...p.venue,
      ceilingLidHidden: true,
      reflectance: 0.85,
      screenGain: 1.0,
    },
  };
}

test('Issue #4 GPU Pixel Readback: 3 distinct RGB heads, 12 full capacity + empty groups, and 13th overflow amber hazard without aliasing', async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const pageA = await ctx.newPage();
  const webglErrors: string[] = [];
  const pageErrors: string[] = [];
  pageA.on('pageerror', (e) => pageErrors.push(e.message));
  pageA.on('console', (msg) => {
    if (msg.type() === 'error' && /webgl|shader|glsl|sampler|program|fragment|vertex/i.test(msg.text())) {
      webglErrors.push(msg.text());
    }
  });

  try {
    await pageA.goto(BASE);
    await pageA.waitForSelector('canvas', { timeout: 20000 });
    await closeAnyModal(pageA);
  await pageA.getByTestId('visual-mode-simulation').click();

  // --- CASE 1: 3 independent projectors with distinct Red, Green, Blue custom PNGs ---
  const redUrl = encodeSolidPngDataUrl(255, 16, 16);
  const greenUrl = encodeSolidPngDataUrl(16, 255, 16);
  const blueUrl = encodeSolidPngDataUrl(16, 48, 255);

  const proj3 = buildBaseStudioProject('Issue4 3-Head RGB');
  proj3.projectors = [
    hydrateProjectorHead({
      id: 'rgb-r',
      name: 'PJ-Red',
      groupId: '',
      mountMode: 'nadir',
      pitchDeg: -90,
      yawDeg: 0,
      rollDeg: 0,
      position: { x: -5.2, y: 3.8, z: 0 },
      throwRatio: 1.1,
      lumens: 12000,
      mediaMode: 'custom-media',
      customMediaUrl: redUrl,
      mediaKind: 'image',
      mediaName: 'red.png',
    }),
    hydrateProjectorHead({
      id: 'rgb-g',
      name: 'PJ-Green',
      groupId: '',
      mountMode: 'nadir',
      pitchDeg: -90,
      yawDeg: 0,
      rollDeg: 0,
      position: { x: 0, y: 3.8, z: 0 },
      throwRatio: 1.1,
      lumens: 12000,
      mediaMode: 'custom-media',
      customMediaUrl: greenUrl,
      mediaKind: 'image',
      mediaName: 'green.png',
    }),
    hydrateProjectorHead({
      id: 'rgb-b',
      name: 'PJ-Blue',
      groupId: '',
      mountMode: 'nadir',
      pitchDeg: -90,
      yawDeg: 0,
      rollDeg: 0,
      position: { x: 5.2, y: 3.8, z: 0 },
      throwRatio: 1.1,
      lumens: 12000,
      mediaMode: 'custom-media',
      customMediaUrl: blueUrl,
      mediaKind: 'image',
      mediaName: 'blue.png',
    }),
  ];

  await loadSnapshotViaOpen(pageA, proj3, 'issue4-3rgb.json');
  await expect(pageA.getByTestId('gpu-capacity-warning')).toHaveCount(0);

  const png3 = decodePng(await pageA.locator('canvas').screenshot());
  await pageA.locator('canvas').screenshot({ path: resolve(SCREENSHOT_DIR, 'issue4-3head-rgb.png') });

  let redPxLeft = 0;
  let greenPxCenter = 0;
  let bluePxRight = 0;
  const yStart = Math.floor(png3.height * 0.25);
  const yEnd = Math.floor(png3.height * 0.75);
  for (let y = yStart; y < yEnd; y++) {
    for (let x = 0; x < png3.width; x++) {
      const i = (y * png3.width + x) * 4;
      const r = png3.rgba[i]!;
      const g = png3.rgba[i + 1]!;
      const b = png3.rgba[i + 2]!;
      const xFrac = x / png3.width;
      if (xFrac < 0.42 && r > 120 && r > g + 55 && r > b + 55) redPxLeft++;
      if (xFrac >= 0.35 && xFrac <= 0.65 && g > 120 && g > r + 55 && g > b + 55) greenPxCenter++;
      if (xFrac > 0.58 && b > 120 && b > r + 55 && b > g + 45) bluePxRight++;
    }
  }
  expect(redPxLeft).toBeGreaterThan(200);
  expect(greenPxCenter).toBeGreaterThan(200);
  expect(bluePxRight).toBeGreaterThan(200);

  // --- CASE 2: 12 unique independent PNGs + 4 empty groups (must NOT exceed capacity!) ---
  const twelvePalette: Array<[number, number, number]> = [
    [255, 20, 20],
    [20, 255, 20],
    [20, 48, 255],
    [255, 255, 20],
    [20, 255, 255],
    [255, 20, 255],
    [255, 130, 20],
    [130, 255, 20],
    [20, 130, 255],
    [170, 30, 255],
    [30, 255, 160],
    [255, 50, 140],
  ];
  const proj12 = buildBaseStudioProject('Issue4 12-Head Full');
  proj12.groups = Array.from({ length: 4 }, (_, gIdx) => ({
    id: `empty-${gIdx + 1}`,
    name: `Empty-${gIdx + 1}`,
    orientation: 'wall-left' as const,
    color: '#94a3b8',
    blendEnabled: false,
    blendCurve: 's-curve' as const,
    mediaMode: 'test-pattern' as const,
    fitMode: 'stretch' as const,
  }));
  proj12.projectors = twelvePalette.map(([r, g, b], idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    return hydrateProjectorHead({
      id: `twelve-${idx + 1}`,
      name: `TW-${idx + 1}`,
      groupId: '',
      mountMode: 'nadir',
      pitchDeg: -90,
      yawDeg: 0,
      rollDeg: 0,
      position: { x: -6 + col * 4, y: 2.8, z: -3.6 + row * 3.6 },
      throwRatio: 1.15,
      lumens: 12000,
      mediaMode: 'custom-media',
      customMediaUrl: encodeSolidPngDataUrl(r, g, b),
      mediaKind: 'image',
      mediaName: `tw-${idx + 1}.png`,
    });
  });

  await loadSnapshotViaOpen(pageA, proj12, 'issue4-12full.json');
  await expect(pageA.getByTestId('gpu-capacity-warning')).toHaveCount(0);
  const png12 = decodePng(await pageA.locator('canvas').screenshot());
  await pageA.locator('canvas').screenshot({ path: resolve(SCREENSHOT_DIR, 'issue4-12head-full.png') });
  let domR = 0;
  let domG = 0;
  let domB = 0;
  for (let i = 0; i < png12.rgba.length; i += 4) {
    const r = png12.rgba[i]!;
    const g = png12.rgba[i + 1]!;
    const b = png12.rgba[i + 2]!;
    if (r > 120 && r > g + 50 && r > b + 50) domR++;
    if (g > 120 && g > r + 50 && g > b + 50) domG++;
    if (b > 120 && b > r + 50 && b > g + 45) domB++;
  }
  expect(domR).toBeGreaterThan(150);
  expect(domG).toBeGreaterThan(150);
  expect(domB).toBeGreaterThan(150);

  // --- CASE 2B: 30 unique independent PNGs via 11 direct slots + 6x6 Static Atlas (zero overflow!) ---
  const proj30 = buildBaseStudioProject('Issue4 30-Head Static Atlas');
  proj30.projectors = Array.from({ length: 30 }, (_, idx) => {
    const col = idx % 6;
    const row = Math.floor(idx / 6);
    // Tile 0 (left-top) = pure Red, Tile 11 (slot 12, first atlas tile!) = pure Green,
    // Tile 29 (slot 30, 30th projector!) = pure Cyan; others distinct blue/magenta/amber hues
    let rgb: [number, number, number];
    if (idx === 0) rgb = [255, 16, 16];
    else if (idx === 11) rgb = [16, 255, 24];
    else if (idx === 29) rgb = [16, 235, 255];
    else rgb = [80 + ((idx * 37) % 140), 70 + ((idx * 53) % 140), 190];

    return hydrateProjectorHead({
      id: `thirty-${idx + 1}`,
      name: `MS-${String(idx + 1).padStart(2, '0')}`,
      groupId: '',
      mountMode: 'nadir',
      pitchDeg: -90,
      yawDeg: 0,
      rollDeg: 0,
      position: { x: -7.5 + col * 3.0, y: 1.9, z: -4.4 + row * 2.2 },
      throwRatio: 1.35,
      lumens: 12000,
      mediaMode: 'custom-media',
      customMediaUrl: encodeSolidPngDataUrl(rgb[0], rgb[1], rgb[2]),
      mediaKind: 'image',
      mediaName: `ms-${idx + 1}.png`,
    });
  });

  await loadSnapshotViaOpen(pageA, proj30, 'issue4-30atlas.json');
  await expect(pageA.getByTestId('gpu-capacity-warning')).toHaveCount(0);
  await pageA.waitForTimeout(300);
  const png30 = decodePng(await pageA.locator('canvas').screenshot());
  await pageA.locator('canvas').screenshot({ path: resolve(SCREENSHOT_DIR, 'issue4-30head-static-atlas.png') });
  let greenAtlasTilePx = 0;
  let cyanLastTilePx = 0;
  let redFirstTilePx = 0;
  for (let i = 0; i < png30.rgba.length; i += 4) {
    const r = png30.rgba[i]!;
    const g = png30.rgba[i + 1]!;
    const b = png30.rgba[i + 2]!;
    if (g > 130 && g > r + 55 && g > b + 55) greenAtlasTilePx++;
    if (b > 130 && g > 110 && r < 80) cyanLastTilePx++;
    if (r > 130 && r > g + 55 && r > b + 55) redFirstTilePx++;
  }
  expect(redFirstTilePx).toBeGreaterThan(60);
  expect(greenAtlasTilePx).toBeGreaterThan(60);
  expect(cyanLastTilePx).toBeGreaterThan(60);

  // --- CASE 3: 13th unique live VIDEO source overflow ---
  // Heads 0..11 project onto outer strips while PJ-13 (13th unique video) projects exclusively onto Floor center (0,0,0)!
  // Slot 0 = pure Blue (#0030ff). If silent aliasing existed, floor center would be Blue!
  const proj13 = buildBaseStudioProject('Issue4 13-Video Overflow');
  const overflowMagentaUrl = encodeSolidPngDataUrl(255, 0, 255);
  proj13.projectors = [
    ...twelvePalette.map(([r, g, b], idx) =>
      hydrateProjectorHead({
        id: `base-${idx + 1}`,
        name: `Base-${idx + 1}`,
        groupId: '',
        mountMode: 'nadir',
        pitchDeg: -90,
        yawDeg: 0,
        rollDeg: 0,
        // Placed far near north/south edges |z| >= 4.7 so Floor Center (|z| <= 2) is strictly PJ-13 alone!
        position: { x: -7.5 + (idx % 6) * 3.0, y: 1.8, z: idx < 6 ? -5.0 : 5.0 },
        throwRatio: 1.4,
        lumens: 12000,
        mediaMode: 'custom-media',
        customMediaUrl: encodeSolidPngDataUrl(r === 255 && b === 255 ? 255 : idx === 0 ? 0 : r, idx === 0 ? 48 : g, idx === 0 ? 255 : b),
        mediaKind: 'video',
        mediaName: `base-${idx + 1}.webm`,
      }),
    ),
    hydrateProjectorHead({
      id: 'overflow-13',
      name: 'PJ-13-OVERFLOW',
      groupId: '',
      mountMode: 'nadir',
      pitchDeg: -90,
      yawDeg: 0,
      rollDeg: 0,
      position: { x: 0, y: 3.6, z: 0 },
      throwRatio: 0.9,
      lumens: 12000,
      mediaMode: 'custom-media',
      customMediaUrl: overflowMagentaUrl,
      mediaKind: 'video',
      mediaName: 'overflow-13.webm',
    }),
  ];

  await loadSnapshotViaOpen(pageA, proj13, 'issue4-13overflow.json');
  const warnBanner = pageA.getByTestId('gpu-capacity-warning');
  await expect(warnBanner).toBeVisible();
  await expect(warnBanner).toContainText('13/12');
  await expect(warnBanner).toContainText('PJ-13-OVERFLOW');

  const png13 = decodePng(await pageA.locator('canvas').screenshot());
  await pageA.locator('canvas').screenshot({ path: resolve(SCREENSHOT_DIR, 'issue4-13head-overflow-hazard.png') });

  // Sample strictly inside top-left hazard quadrant of PJ-13-OVERFLOW (avoids Stage Datum crosshair at exact center)
  const cx0 = Math.floor(png13.width * 0.43);
  const cx1 = Math.floor(png13.width * 0.485);
  const cy0 = Math.floor(png13.height * 0.42);
  const cy1 = Math.floor(png13.height * 0.485);
  let amberHazardPx = 0;
  let darkStripePx = 0;
  let aliasedBluePx = 0;
  let silentMagentaPx = 0;

  for (let y = cy0; y < cy1; y++) {
    for (let x = cx0; x < cx1; x++) {
      const i = (y * png13.width + x) * 4;
      const r = png13.rgba[i]!;
      const g = png13.rgba[i + 1]!;
      const b = png13.rgba[i + 2]!;
      if (r > 130 && g > 60 && r > b + 70) amberHazardPx++;
      if (r < 60 && g < 60 && b < 60) darkStripePx++;
      if (b > r + 40 && b > g + 40) aliasedBluePx++;
      if (r > 120 && b > 120 && g < 60) silentMagentaPx++;
    }
  }

  expect(amberHazardPx).toBeGreaterThan(80);
  expect(darkStripePx).toBeGreaterThan(80);
  expect(aliasedBluePx).toBe(0);
  expect(silentMagentaPx).toBe(0);
  expect(webglErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  } finally {
    await browser.close();
  }
});
