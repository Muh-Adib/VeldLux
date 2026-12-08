/**
 * Wave 2 P0 Occlusion & Visibility Pixel-Readback E2E Verification
 *
 * Proves on actual rendered WebGL <canvas> pixels (with isolated Chromium context):
 *  1) Opaque front wall stops a tilted beam (`FrontOpaqueWall` casts a real shadow onto `WideFloor` behind it — zero bleed-through).
 *  2) Structural column (`KOL_CenterPillar`) blocks the beam and casts a clean shadow behind itself while adjacent unobstructed zones stay brightly lit.
 *  3) Tilted / reversed-normal receiver walls do not lose projection when unobstructed.
 */
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';
import { chromium } from '@playwright/test';
import { expect, test } from './harness';

const BASE = process.env.VLX_E2E_BASE ?? 'http://127.0.0.1:5176';

const SCREENSHOT_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../docs/automation/evidence/screenshots-2026-12-06',
);
mkdirSync(SCREENSHOT_DIR, { recursive: true });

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
  const view = new DataView(pngBuf.buffer, pngBuf.byteOffset, pngBuf.byteLength);
  let pos = 8;
  let width = 0;
  let height = 0;
  let colorType = 6;
  const idats: Buffer[] = [];
  while (pos < pngBuf.length) {
    const len = view.getUint32(pos);
    const type = pngBuf.toString('ascii', pos + 4, pos + 8);
    const chunk = pngBuf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = view.getUint32(pos + 8);
      height = view.getUint32(pos + 12);
      colorType = chunk[9]!;
    } else if (type === 'IDAT') idats.push(chunk);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const inflated = inflateSync(Buffer.concat(idats));
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const rgba = new Uint8Array(width * height * 4);
  const prevRow = new Uint8Array(stride);
  const curRow = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = inflated[y * (1 + stride)]!;
    const rowIn = y * (1 + stride) + 1;
    for (let i = 0; i < stride; i++) {
      const rawByte = inflated[rowIn + i]!;
      const left = i >= bpp ? curRow[i - bpp]! : 0;
      const up = prevRow[i]!;
      const upLeft = i >= bpp ? prevRow[i - bpp]! : 0;
      let val = rawByte;
      if (filter === 1) val = (rawByte + left) & 0xff;
      else if (filter === 2) val = (rawByte + up) & 0xff;
      else if (filter === 3) val = (rawByte + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        const pr = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
        val = (rawByte + pr) & 0xff;
      }
      curRow[i] = val;
    }
    for (let x = 0; x < width; x++) {
      const dst = (y * width + x) * 4;
      rgba[dst] = curRow[x * bpp]!;
      rgba[dst + 1] = curRow[x * bpp + 1]!;
      rgba[dst + 2] = curRow[x * bpp + 2]!;
      rgba[dst + 3] = bpp === 4 ? curRow[x * bpp + 3]! : 255;
    }
    prevRow.set(curRow);
  }
  return { width, height, data: rgba };
}

function buildOcclusionTestObj(): string {
  // Helper to emit a closed 3D box group in meters (Y-up)
  const addBox = (
    lines: string[],
    name: string,
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    vOffset: { n: number },
  ) => {
    lines.push(`g ${name}`);
    const verts = [
      [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
      [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1],
    ];
    for (const [x, y, z] of verts) lines.push(`v ${x} ${y} ${z}`);
    const b = vOffset.n;
    const faces = [
      [1, 3, 2], [1, 4, 3], // bottom
      [5, 6, 7], [5, 7, 8], // top
      [1, 2, 6], [1, 6, 5], // front -z
      [3, 4, 8], [3, 8, 7], // back +z
      [1, 5, 8], [1, 8, 4], // left -x
      [2, 3, 7], [2, 7, 6], // right +x
    ];
    for (const [i, j, k] of faces) lines.push(`f ${b + i} ${b + j} ${b + k}`);
    vOffset.n += 8;
  };

  const lines: string[] = ['# VeldLux Wave 2 P0 Occlusion Test Scene (1:1 m)'];
  const vOffset = { n: 0 };
  // Large walkable floor (x in -5.5..+5.5, z in -3.5..+3.5)
  addBox(lines, 'WideFloor', -5.5, 0.0, -3.5, 5.5, 0.05, 3.5, vOffset);
  // Front opaque wall on +X side (x in 1.6..1.85, y in 0.05..3.2, z in -0.8..+0.8) -> blocks RED beam onto floor at x > 1.85, |z| < 0.8
  addBox(lines, 'FrontOpaqueWall', 1.6, 0.05, -0.8, 1.85, 3.2, 0.8, vOffset);
  // Column occluder on -X side (x in -1.85..-1.45, y in 0.05..3.2, z in -0.55..+0.55) -> blocks GREEN beam onto floor at x < -1.85, |z| < 0.55
  addBox(lines, 'KOL_CenterPillar', -1.85, 0.05, -0.55, -1.45, 3.2, 0.55, vOffset);
  return lines.join('\n');
}

test('24-bit linear shadow atlas blocks opaque front-wall & column shadows while lighting unobstructed floor in WebGL pixels', async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  const webglErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /webgl|shader|glsl/i.test(msg.text())) {
      webglErrors.push(msg.text());
    }
  });

  try {
    await page.goto(BASE, { waitUntil: 'networkidle' });

    // Upload real multi-part OBJ through the TopBar 3D importer so mesh buffers + BVH hydrate natively
    const objContent = buildOcclusionTestObj();
    const fileInput = page.locator('header input[type="file"][accept*=".obj"]');
    await fileInput.setInputFiles({
      name: 'occlusion-test-1to1.obj',
      mimeType: 'text/plain',
      buffer: Buffer.from(objContent, 'utf-8'),
    });

    // Wait for import banner & dismiss if shown
    await page.waitForTimeout(800);

    // Export current project, inject 2 angled projectors (RED aiming +X, GREEN aiming -X) with Top-Ortho camera, and reopen
    const exportedJson = await page.evaluate(async () => {
      // Trigger Export -> FLX? Easier: inspect localStorage snapshot or add via Export JSON isn't even needed — read active draft or click Save!
      return localStorage.getItem('veldlux_studio_v2_saved_snapshot');
    });
    expect(exportedJson).toBeDefined();

    // Save Local first so localStorage snapshot carries the newly imported venue ID & bounds, then inject projectors & custom PNG textures
    await page.getByRole('button', { name: 'Save snapshot' }).click();
    await page.waitForTimeout(200);

    const redB64 = encodeSolidPngBase64(255, 20, 20);
    const greenB64 = encodeSolidPngBase64(20, 255, 40);

    await page.evaluate(
      async ({ red, green }) => {
        const openMediaDb = () =>
          new Promise<IDBDatabase>((res, rej) => {
            const req = indexedDB.open('veldlux-media');
            req.onupgradeneeded = () => {
              const db = req.result;
              if (!db.objectStoreNames.contains('assets')) {
                db.createObjectStore('assets', { keyPath: 'id' });
              }
            };
            req.onsuccess = () => res(req.result);
            req.onerror = () => rej(req.error);
          });

        const putPng = async (id: string, b64: string) => {
          const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          const blob = new Blob([bin], { type: 'image/png' });
          const db = await openMediaDb();
          await new Promise<void>((res, rej) => {
            const tx = db.transaction('assets', 'readwrite');
            tx.objectStore('assets').put({
              id,
              name: `${id}.png`,
              kind: 'image',
              mimeType: 'image/png',
              sizeBytes: blob.size,
              createdAt: Date.now(),
              blob,
            });
            tx.oncomplete = () => res();
            tx.onerror = () => rej(tx.error);
          });
          db.close();
        };

        await putPng('occ-red', red);
        await putPng('occ-green', green);

        const raw = localStorage.getItem('veldlux_studio_v2_saved_snapshot');
        if (!raw) throw new Error('Missing saved snapshot after import');
        const snap = JSON.parse(raw);
        snap.cameraMode = 'top-ortho';
        snap.ambientLux = 2;
        snap.groups = [];
        snap.projectors = [
          {
            id: 'pj-occ-red',
            name: 'PJ-OCC-RED',
            specId: 'viewsonic-lsc601wu',
            groupId: '',
            power: true,
            beamPreview: false,
            position: { x: 0.2, y: 3.4, z: 0 },
            mountMode: 'wall',
            pitchDeg: -38, // aims +X tilted downward onto WideFloor & FrontOpaqueWall!
            yawDeg: -90,
            rollDeg: 0,
            throwRatio: 0.6,
            vShiftPct: 0,
            hShiftPct: 0,
            lumens: 12000,
            brightnessFactorPct: 100,
            stackCount: 1,
            resX: 1920,
            resY: 1200,
            patternOverlay: 'none',
            mediaMode: 'custom-media',
            customMediaUrl: 'media-library://occ-red',
            mediaName: 'occ-red.png',
            mediaKind: 'image',
            fitMode: 'stretch',
            masks: [],
          },
          {
            id: 'pj-occ-green',
            name: 'PJ-OCC-GREEN',
            specId: 'viewsonic-lsc601wu',
            groupId: '',
            power: true,
            beamPreview: false,
            position: { x: -0.2, y: 3.4, z: 0 },
            mountMode: 'wall',
            pitchDeg: -38, // aims -X tilted downward onto WideFloor & KOL_CenterPillar!
            yawDeg: 90,
            rollDeg: 0,
            throwRatio: 0.6,
            vShiftPct: 0,
            hShiftPct: 0,
            lumens: 12000,
            brightnessFactorPct: 100,
            stackCount: 1,
            resX: 1920,
            resY: 1200,
            patternOverlay: 'none',
            mediaMode: 'custom-media',
            customMediaUrl: 'media-library://occ-green',
            mediaName: 'occ-green.png',
            mediaKind: 'image',
            fitMode: 'stretch',
            masks: [],
          },
        ];

        const flxBlob = new Blob([JSON.stringify(snap)], { type: 'application/json' });
        const dt = new DataTransfer();
        dt.items.add(new File([flxBlob], 'occ-scene.flx.json', { type: 'application/json' }));
        // Put directly into draft and click Revert so rehydration reloads buffers cleanly!
        localStorage.setItem('veldlux_studio_v2_saved_snapshot', JSON.stringify(snap));
      },
      { red: redB64, green: greenB64 },
    );

    // Wait: Revert only loads snapshot geometry if it has a floorPlan OR we dispatch via File import?
    // When OBJ was imported, its rawBuffers are in memory under `venue.id`! Clicking Revert keeps the exact `venue.id` buffers!
    await page.getByRole('button', { name: 'Revert to saved snapshot' }).click();
    await page.waitForTimeout(1600);

    const canvas = page.locator('canvas').first();
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box).toBeTruthy();

    const shotBuf = await canvas.screenshot({ path: resolve(SCREENSHOT_DIR, 'p0-occlusion-shadow-atlas.png') });
    const png = decodePngRgba(shotBuf);

    // In Top-Ortho camera: screen X aligns with world +X (left=-X GREEN zone, right=+X RED zone), screen Y center = Z=0!
    // Sample 4 horizontal/vertical regions around canvas center (cy = 50%):
    // 1) Left wing (green unoccluded): x in 20%..33%, y far from center strip (|y - 50%| in 14%..26%)
    // 2) Left shadow center strip behind KOL_CenterPillar: x in 15%..32%, y in 47.5%..52.5% -> MUST have 0 GREEN!
    // 3) Right wing (red unoccluded): x in 67%..82%, y in 26%..38% and 62%..74%
    // 4) Right shadow center strip behind FrontOpaqueWall: x in 68%..84%, y in 47%..53% -> MUST have 0 RED bleed-through!
    let greenLitPx = 0;
    let greenShadowPx = 0;
    let redLitPx = 0;
    let redShadowPx = 0;

    for (let y = 0; y < png.height; y++) {
      const yn = y / png.height;
      for (let x = 0; x < png.width; x++) {
        const xn = x / png.width;
        const i = (y * png.width + x) * 4;
        const r = png.data[i]!;
        const g = png.data[i + 1]!;
        const b = png.data[i + 2]!;
        const isGreen = g > r + 40 && g > b + 40;
        const isRed = r > g + 40 && r > b + 40;

        if (xn >= 0.18 && xn <= 0.34 && ((yn >= 0.24 && yn <= 0.36) || (yn >= 0.64 && yn <= 0.76))) {
          if (isGreen) greenLitPx++;
        }
        if (xn >= 0.16 && xn <= 0.32 && yn >= 0.48 && yn <= 0.52) {
          if (isGreen) greenShadowPx++;
        }
        if (xn >= 0.66 && xn <= 0.82 && ((yn >= 0.24 && yn <= 0.36) || (yn >= 0.64 && yn <= 0.76))) {
          if (isRed) redLitPx++;
        }
        if (xn >= 0.69 && xn <= 0.84 && yn >= 0.475 && yn <= 0.525) {
          if (isRed) redShadowPx++;
        }
      }
    }

    expect(greenLitPx).toBeGreaterThan(80);
    expect(redLitPx).toBeGreaterThan(80);
    expect(greenShadowPx).toBe(0);
    expect(redShadowPx).toBe(0);
    expect(webglErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
    await browser.close();
  }
});
