import { defineConfig, devices } from '@playwright/test';
import { TEST_ORIGIN } from './tests/fixtures/sites.ts';

const ci = Boolean(process.env['CI']);

export default defineConfig({
  testDir: 'tests/browser',
  outputDir: 'test-results/playwright',
  fullyParallel: true,
  // Several tests start development servers and builds. With the default number
  // of workers on a 12-thread machine, Firefox tabs occasionally crashed.
  workers: ci ? 2 : 4,
  forbidOnly: ci,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: TEST_ORIGIN,
    // Second line of defence behind the request stubs: anything leaving this
    // machine goes to a proxy that does not exist, so PayPal is unreachable.
    proxy: { server: 'http://127.0.0.1:9', bypass: 'localhost,127.0.0.1' },
  },
  webServer: [
    {
      command: 'node scripts/serve-test-sites.ts',
      url: `${TEST_ORIGIN}/full/`,
      reuseExistingServer: false,
    },
    {
      command: 'node scripts/serve-setup-tests.ts 4401',
      // The second loopback address opens last, so this answers when both do.
      url: 'http://127.0.0.1:4401/setup',
      // Never the real site folder, whatever a test does.
      env: { ASTRO_TELEMETRY_DISABLED: '1', SITE_DIR: '.test-sites/setup/shared' },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // Firefox tabs have crashed during accessibility scans of the setup page in
    // full runs, never when run alone, so fewer of its tests run side by side.
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, workers: 2 },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
