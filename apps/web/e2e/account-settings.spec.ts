/**
 * Workstream D (A05) E2E — Offline-first Local Account Profiles, Theme/Unit/
 * Print-Scale Settings, DOM application, and Reload Persistence.
 */
import { readFileSync } from 'node:fs';
import { closeAnyModal, expect, test } from './harness';

test.describe.configure({ mode: 'serial' });

test('opens offline Account & Settings modal, switches profile/theme/scale, persists across reload', async ({ pageA }) => {
  await pageA.waitForSelector('canvas', { timeout: 20000 });
  await closeAnyModal(pageA);

  await pageA.getByTestId('open-settings-btn').click();
  await expect(pageA.getByTestId('settings-modal')).toBeVisible();

  // Switch local profile (Technical Director)
  await pageA.getByRole('button', { name: /Switch|Gunakan/i }).first().click();
  await expect(pageA.getByTestId('open-settings-btn')).toContainText('Technical');

  // Switch theme to high-contrast and language to English
  await pageA.getByTestId('settings-tab-workspace').click();
  await pageA.getByTestId('settings-theme-select').selectOption('high-contrast');
  await pageA.getByTestId('settings-language-select').selectOption('en');

  // Set default A3 plan print scale to 1:50 & inspect storage summary
  await pageA.getByTestId('settings-tab-storage').click();
  await pageA.getByTestId('settings-printscale-select').selectOption('50');
  await expect(pageA.getByTestId('settings-modal')).toContainText('Quota usage:');

  await pageA.keyboard.press('Escape');
  await expect(pageA.getByTestId('settings-modal')).toHaveCount(0);

  // Reload and assert settings & active local profile persisted offline in localStorage
  await pageA.reload();
  await pageA.waitForSelector('canvas', { timeout: 20000 });
  const domAttrs = await pageA.evaluate(() => ({
    theme: document.documentElement.getAttribute('data-theme'),
    lang: document.documentElement.getAttribute('lang'),
  }));
  expect(domAttrs.theme).toBe('high-contrast');
  expect(domAttrs.lang).toBe('en');
  await expect(pageA.getByTestId('open-settings-btn')).toContainText('Technical');

  // Exported A3 SVG reflects 1:50 setting (target 1:50)
  await pageA.getByTestId('topbar-export-menu-btn').click();
  const [dl] = await Promise.all([
    pageA.waitForEvent('download'),
    pageA.getByTestId('topbar-export-plan-svg').click(),
  ]);
  const svg = readFileSync((await dl.path())!, 'utf8');
  expect(svg).toContain('target 1:50');
});
