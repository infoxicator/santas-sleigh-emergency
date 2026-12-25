import { defineConfig, devices } from '@playwright/test';

const PORT = 5288;
export default defineConfig({
  testDir: 'test/e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    ...devices['Desktop Chrome'],
    viewport: { width: 1600, height: 900 },
    permissions: ['camera', 'microphone'],
    launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] }
  },
  webServer: {
    // E2E_CF=1 runs the same suite against the Cloudflare Worker (wrangler dev) instead of Node.
    command: process.env.E2E_CF
      ? `npx wrangler dev --port ${PORT} --ip localhost --show-interactive-dev-session=false`
      : `${process.env.SANTA_TEST_NODE || 'node'} server/index.js`,
    env: { PORT: String(PORT), TAVUS_API_KEY: '', GEMINI_API_KEY: '' },
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000
  }
});
