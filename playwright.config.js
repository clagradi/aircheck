import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
const staticMode = process.env.AIRCHECK_STATIC === '1';
export default defineConfig({
  testDir: './test/browser',
  timeout: 45_000,
  workers: 1,
  use: {
    baseURL: staticMode ? 'http://127.0.0.1:4457/aircheck/' : 'http://127.0.0.1:4327',
    viewport: { width: 1200, height: 800 },
    headless: true,
    launchOptions: { executablePath: process.env.AIRCHECK_TEST_BROWSER || (existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome') ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined) },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: staticMode
    ? { command: 'node scripts/serve-static.js', url: 'http://127.0.0.1:4457/aircheck/', reuseExistingServer: false }
    : { command: 'PORT=4327 HOST=127.0.0.1 npm start', url: 'http://127.0.0.1:4327/api/status', reuseExistingServer: false },
});
