import { defineConfig } from '@playwright/test';

const port = Number(process.env.VLX_E2E_PORT ?? '5175');
const baseUrl = process.env.VLX_E2E_BASE ?? `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './apps/web/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: {
    baseURL: baseUrl,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `bun run --filter @veldlux/web dev -- --port ${port} --strictPort`,
    url: baseUrl,
    reuseExistingServer: port === 5175 && !process.env.VLX_E2E_PORT,
    timeout: 60_000,
  },
});
