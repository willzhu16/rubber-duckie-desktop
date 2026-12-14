import { defineConfig } from '@playwright/test';

export default defineConfig({ testDir: './tests/tauri-package', workers: 1, retries: 0,
  timeout: process.env.CI ? 120000 : 60000, expect: { timeout: process.env.CI ? 15000 : 5000 },
  outputDir: 'test-results/tauri-package', reporter: 'list' });
