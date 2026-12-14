import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/desktop', testMatch: '*.spec.ts', workers: 1,
  timeout: process.env.CI ? 120000 : 60000, expect: { timeout: process.env.CI ? 15000 : 5000 },
  reporter: 'list', outputDir: 'test-results/desktop',
});
