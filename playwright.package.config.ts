import { defineConfig } from '@playwright/test';

export default defineConfig({ testDir: './tests/package', testMatch: '*.spec.ts', workers: 1,
  timeout: process.env.CI ? 90000 : 30000, expect: { timeout: process.env.CI ? 15000 : 5000 },
  reporter: 'list', outputDir: 'test-results/package' });
