import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser', outputDir: 'test-results/browser', testMatch: '*.spec.ts', fullyParallel: false, workers: 1,
  forbidOnly: Boolean(process.env.CI), retries: 0, timeout: process.env.CI ? 60000 : 30000,
  expect: { timeout: process.env.CI ? 15000 : 5000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://127.0.0.1:5191', trace: { mode: 'retain-on-failure', screenshots: false },
    screenshot: 'only-on-failure', serviceWorkers: 'block',
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 850 } } },
    { name: 'mobile', grep: /layout/, use: { viewport: { width: 390, height: 844 } } },
  ],
  webServer: { command: 'node tests/browser/server.ts', url: 'http://127.0.0.1:5191',
    reuseExistingServer: false, timeout: 30000 },
});
