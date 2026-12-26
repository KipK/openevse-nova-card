import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: 4,
  use: { baseURL: 'http://127.0.0.1:8124' },
  webServer: { command: 'node build.mjs --serve', url: 'http://127.0.0.1:8124/', reuseExistingServer: false },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
