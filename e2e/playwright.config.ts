import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testIgnore: 'smoke.spec.ts', // needs a packaged app: see playwright.packaged.config.ts
  outputDir: '../test-results',
  workers: 2,
  timeout: 30_000,
  use: { trace: 'off' },
});
