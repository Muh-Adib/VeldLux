/**
 * Tahap 0 / 4 / 6 E2E — Build revision (/version.json + TopBar badge),
 * Equipment P0 summary, single-snapshot handoff exports (A4 TXT, A3 SVG, ZIP),
 * and offline .flx.json reopen round-trip in Chrome.
 */
import { readFileSync } from 'node:fs';
import { closeAnyModal, expect, test } from './harness';

test.describe.configure({ mode: 'serial' });

test('serves /version.json, renders build-revision-badge, and surfaces Equipment P0 summary', async ({ pageA }) => {
  await pageA.waitForSelector('canvas', { timeout: 20000 });
  await closeAnyModal(pageA);

  const badge = pageA.getByTestId('build-revision-badge');
  await expect(badge).toBeVisible();
  const badgeSha = (await badge.innerText()).trim();
  expect(badgeSha.length).toBeGreaterThan(0);

  const verResp = await pageA.request.get('/version.json');
  expect(verResp.status()).toBe(200);
  const verJson = (await verResp.json()) as { app: string; sha: string; builtAt: string };
  expect(verJson.app).toBe('veldlux');
  expect(verJson.sha).toBe(badgeSha);

  await expect(pageA.getByTestId('equipment-p0-summary')).toBeVisible();
  await expect(pageA.getByTestId('equipment-p0-summary')).toContainText('Installed / Operating:');
});

test('exports coherent A4 TXT, A3 SVG, Handoff ZIP, and reopens .flx.json snapshot offline without page errors', async ({ pageA }) => {
  const pageErrors: string[] = [];
  pageA.on('pageerror', (err) => pageErrors.push(String(err)));

  await pageA.waitForSelector('canvas', { timeout: 20000 });
  await closeAnyModal(pageA);

  await pageA.getByTestId('topbar-export-menu-btn').click();
  const [riderDl] = await Promise.all([
    pageA.waitForEvent('download'),
    pageA.getByTestId('topbar-export-rider-txt').click(),
  ]);
  const riderPath = await riderDl.path();
  expect(riderPath).toBeTruthy();
  const riderText = readFileSync(riderPath!, 'utf8');
  expect(riderText).toContain('## Stage Datum & Units');
  expect(riderText).toContain('## Equipment P0 Summary');

  await pageA.getByTestId('topbar-export-menu-btn').click();
  const [planDl] = await Promise.all([
    pageA.waitForEvent('download'),
    pageA.getByTestId('topbar-export-plan-svg').click(),
  ]);
  const planPath = await planDl.path();
  expect(planPath).toBeTruthy();
  const planSvg = readFileSync(planPath!, 'utf8');
  expect(planSvg).toContain('FRONT ELEVATION');
  expect(planSvg).toContain('SIDE SECTION');
  expect(planSvg).toContain('LEGEND');

  await pageA.getByTestId('topbar-export-menu-btn').click();
  const [zipDl] = await Promise.all([
    pageA.waitForEvent('download'),
    pageA.getByTestId('topbar-export-handoff-zip').click(),
  ]);
  const zipPath = await zipDl.path();
  expect(zipPath).toBeTruthy();
  const zipBytes = readFileSync(zipPath!);
  expect(zipBytes[0]).toBe(0x50); // 'P'
  expect(zipBytes[1]).toBe(0x4b); // 'K'

  // Export .FLX and re-import via Open filechooser (offline reopen round-trip)
  await pageA.getByTestId('topbar-export-menu-btn').click();
  const [flxDl] = await Promise.all([
    pageA.waitForEvent('download'),
    pageA.getByRole('menuitem', { name: /FieldLux Snapshot/i }).click(),
  ]);
  const flxPath = await flxDl.path();
  expect(flxPath).toBeTruthy();

  const chooserPromise = pageA.waitForEvent('filechooser');
  await pageA.getByRole('button', { name: 'Open', exact: true }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles(flxPath!);

  await pageA.waitForTimeout(400);

  // Also test 1-click offline ZIP reopen directly via Open filechooser
  const zipChooserPromise = pageA.waitForEvent('filechooser');
  await pageA.getByRole('button', { name: 'Open', exact: true }).click();
  const zipChooser = await zipChooserPromise;
  await zipChooser.setFiles({
    name: 'offline-handoff.zip',
    mimeType: 'application/zip',
    buffer: zipBytes,
  });

  await pageA.waitForTimeout(500);
  expect(pageErrors).toEqual([]);
});
