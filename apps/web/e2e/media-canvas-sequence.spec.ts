/**
 * E2E Verification — Per-Projector & Per-Group Media Playback,
 * Interactive Canvas Pan/Resize (Fit/Fill/Stretch), Media Sequences & Show Cue Sequences.
 */
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { chromium } from '@playwright/test';
import { expect, test } from './harness';

const BASE = process.env.VLX_E2E_BASE ?? 'http://127.0.0.1:5176';
const WEBM_FIXTURE = new URL('./fixtures/test-video.webm', import.meta.url).pathname;

function makePngBuffer(r: number, g: number, b: number, width = 32, height = 16): Buffer {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Uint8Array): number => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Uint8Array) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 4, 'ascii');
    Buffer.from(data).copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rowStride = 1 + width * 3;
  const raw = Buffer.alloc(rowStride * height);
  for (let y = 0; y < height; y++) {
    raw[y * rowStride] = 0;
    for (let x = 0; x < width; x++) {
      const off = y * rowStride + 1 + x * 3;
      raw[off] = r;
      raw[off + 1] = g;
      raw[off + 2] = b;
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

test('individual & group image/video playback, interactive canvas pan/resize, media playlists, and show cue sequences work with 0 errors', async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  try {
    await page.goto(BASE);
    await page.waitForSelector('canvas', { timeout: 20000 });

    // 1. Add 2 independent projectors cleanly
    await page.getByTestId('topbar-add-projector-btn').click();
    await page.getByTestId('confirm-add-projector-btn').click();
    await page.getByTestId('topbar-add-projector-btn').click();
    await page.getByTestId('confirm-add-projector-btn').click();
    await expect(page.getByTestId('layers-independent-section')).toContainText('2');

    // Expand PlayDock so Mapping + Canvas Stage + Sequences have spacious layout
    const expandBtn = page.getByLabel('Expand Play Dock');
    if (await expandBtn.isVisible()) await expandBtn.click();

    // 2. Switch to Step 3: Mapping
    await page.getByTestId('playdock-step-mapping').click();

    // Upload real PNG to PJ-01 and real WebM video to PJ-02
    const pngBuffer = makePngBuffer(0, 210, 255, 64, 32);
    const webmBuffer = readFileSync(WEBM_FIXTURE);
    const dock = page.getByLabel('Play Dock mapping pipeline');
    const pj1Input = dock.locator('input[type="file"][accept="video/*,image/*"]').nth(0);
    const pj2Input = dock.locator('input[type="file"][accept="video/*,image/*"]').nth(1);

    await pj1Input.setInputFiles({ name: 'banner-2x1.png', mimeType: 'image/png', buffer: pngBuffer });
    await expect(dock.getByText('Active: banner-2x1.png')).toBeVisible({ timeout: 8000 });

    await pj2Input.setInputFiles({ name: 'clip-solo.webm', mimeType: 'video/webm', buffer: webmBuffer });
    await expect(dock.getByText('Active: clip-solo.webm')).toBeVisible({ timeout: 8000 });

    // Select PJ-01 canvas editor & test Fit / Fill / Stretch + Pointer drag pan + Scale + Reset
    await page.getByTestId('canvas-media-editor').waitFor({ state: 'visible' });
    await page.getByTestId('canvas-fit-fit').click();
    await page.getByTestId('canvas-fit-fill').click();
    await page.getByTestId('canvas-fit-stretch').click();

    const stage = page.getByTestId('canvas-media-stage');
    await stage.scrollIntoViewIfNeeded();
    const stageBox = await stage.boundingBox();
    expect(stageBox).not.toBeNull();
    await page.mouse.move(stageBox!.x + stageBox!.width * 0.5, stageBox!.y + stageBox!.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(stageBox!.x + stageBox!.width * 0.72, stageBox!.y + stageBox!.height * 0.35, { steps: 5 });
    await page.mouse.up();

    const offsetXVal = Number(await page.getByTestId('canvas-offset-x').inputValue());
    expect(offsetXVal).toBeGreaterThan(0.05);

    const resizeHandle = page.getByTestId('canvas-media-resize-handle');
    await resizeHandle.scrollIntoViewIfNeeded();
    const rhBox = await resizeHandle.boundingBox();
    expect(rhBox).not.toBeNull();
    await page.mouse.move(rhBox!.x + rhBox!.width * 0.5, rhBox!.y + rhBox!.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(rhBox!.x + 35, rhBox!.y + 10, { steps: 4 });
    await page.mouse.up();
    expect(Number(await page.getByTestId('canvas-scale-x').inputValue())).toBeGreaterThan(1.05);

    await page.getByTestId('canvas-media-reset-btn').click();
    expect(Number(await page.getByTestId('canvas-offset-x').inputValue())).toBeCloseTo(0, 2);
    expect(Number(await page.getByTestId('canvas-scale-x').inputValue())).toBeCloseTo(1, 2);

    // 3. Configure per-projector Media Sequence on PJ-01 (banner PNG + Pattern) & Play Seq
    const addSeqBtn = page.locator('[data-testid^="seq-add-"]').first();
    await addSeqBtn.click(); // Item 1: banner-2x1.png
    const pj1Select = page.locator('select[aria-label$="content source"]').first();
    await pj1Select.selectOption('tech-pattern');
    await addSeqBtn.click(); // Item 2: Technical Pattern

    const firstSeqPanel = page.locator('[data-testid^="seq-panel-projector-"]').first();
    await expect(firstSeqPanel).toContainText('Sequence (2)');
    const durInput = firstSeqPanel.locator('input[type="number"]').first();
    await durInput.fill('0.6');
    const firstNextBtn = firstSeqPanel.locator('[data-testid^="seq-next-"]');
    await firstNextBtn.click();
    await expect(pj1Select).toHaveValue('tech-pattern');

    const firstPlaySeqBtn = firstSeqPanel.locator('[data-testid^="seq-play-"]');
    await firstPlaySeqBtn.click();
    await page.waitForTimeout(850);
    await firstPlaySeqBtn.click(); // Pause after auto-advance tick

    // 4. Optional Group in Step 5 -> verify group playback + group canvas pan + group sequence in Step 3
    await page.getByTestId('playdock-step-groups').click();
    const createGrpBox = page.getByTestId('dock-create-group-card');
    await createGrpBox.locator('input[type="checkbox"]').nth(0).check();
    await createGrpBox.locator('input[type="checkbox"]').nth(1).check();
    await createGrpBox.locator('input[type="text"]').fill('Panorama Dinding');
    await createGrpBox.getByRole('button', { name: 'Group', exact: true }).click();

    await page.getByTestId('playdock-step-mapping').click();
    const grpSeqPanel = page.locator('[data-testid^="seq-panel-group-"]').first();
    await expect(grpSeqPanel).toBeVisible();
    await page.getByLabel('Upload media for Panorama Dinding').setInputFiles({
      name: 'group-show.webm',
      mimeType: 'video/webm',
      buffer: webmBuffer,
    });
    await expect(dock.getByText(/Active: group-show\.webm/)).toBeVisible({ timeout: 8000 });
    await grpSeqPanel.locator('[data-testid^="seq-add-"]').click();
    await page.locator('select[aria-label="Panorama Dinding content source"]').selectOption('cal-1to1');
    await grpSeqPanel.locator('[data-testid^="seq-add-"]').click();
    await expect(grpSeqPanel).toContainText('Sequence (2)');

    // Group Canvas Stage button & pointer pan
    await page.getByRole('button', { name: 'Grp: Panorama Dinding' }).click();
    const grpStage = page.getByTestId('canvas-media-stage');
    await grpStage.scrollIntoViewIfNeeded();
    const grpStageBox = await grpStage.boundingBox();
    expect(grpStageBox).not.toBeNull();
    await page.mouse.move(grpStageBox!.x + grpStageBox!.width * 0.5, grpStageBox!.y + grpStageBox!.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(grpStageBox!.x + grpStageBox!.width * 0.7, grpStageBox!.y + grpStageBox!.height * 0.5, { steps: 4 });
    await page.mouse.up();
    expect(Number(await page.getByTestId('canvas-offset-x').inputValue())).toBeGreaterThan(0.05);

    // 5. Step 6: Show Cue Sequence capture + Play Sequence auto-advance
    await page.getByTestId('playdock-step-show').click();
    await page.getByTestId('cue-hold-input').fill('0.6');
    await page.getByTestId('capture-cue-btn').click();
    await page.getByTestId('capture-cue-btn').click();
    await page.getByTestId('play-cue-sequence-btn').click();
    await expect(page.getByTestId('play-cue-sequence-btn')).toContainText('Stop Sequence');
    await page.waitForTimeout(850);
    await page.getByTestId('play-cue-sequence-btn').click();

    expect(pageErrors).toEqual([]);
    expect(
      consoleErrors.filter((m) => !/favicon|127\.0\.0\.1:4310|ERR_CONNECTION_REFUSED/i.test(m)),
    ).toEqual([]);
  } finally {
    await context.close();
    await browser.close();
  }
});
