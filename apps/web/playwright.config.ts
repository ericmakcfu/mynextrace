import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { defineConfig, devices } from '@playwright/test';

function resolvePort(): number {
  const configured = process.env.PLAYWRIGHT_PORT;
  if (configured !== undefined && configured !== '') {
    return Number(configured);
  }
  const workspacePath = fileURLToPath(new URL('.', import.meta.url));
  const digest = createHash('sha1').update(workspacePath).digest();
  return 4400 + (digest.readUInt16BE(0) % 1000);
}

const port = resolvePort();
const baseURL = `http://127.0.0.1:${port}`;
const isCi = Boolean(process.env.CI);

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: isCi,
  retries: isCi ? 2 : 0,
  workers: isCi ? 1 : undefined,
  reporter: 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: `pnpm exec astro preview --host 127.0.0.1 --port ${port} --ignore-lock`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
