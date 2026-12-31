import { defineConfig, devices } from '@playwright/test';

// Another checkout's server on the same port would be reused, and tested in place of this one.
const port = Number(process.env.BROWSER_TEST_PORT ?? 4317);

export default defineConfig({
  testDir: './src',
  testMatch: '**/*.browser.ts',
  timeout: 60_000,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['github'], ['./src/test/retryReport.ts']] : 'list',
  use: { baseURL: `http://localhost:${port}` },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        // What the page showed when a test failed, which on CI's machines may never happen again.
        trace: process.env.CI ? { mode: 'retain-on-failure', screenshots: false } : 'off',
      },
    },
    {
      name: 'webkit',
      // Playwright's WebKit crashes on Linux now and then, whatever the page. retryReport.ts names every test this saves.
      retries: process.env.CI ? 1 : 0,
      use: {
        ...devices['Desktop Safari'],
        // A trace's screenshots slow the keystrokes the search's typing-speed test times.
        trace: process.env.CI ? { mode: 'retain-on-first-failure', screenshots: false } : 'off',
      },
    },
  ],
  webServer: {
    command: `vite build --mode harness && vite preview --mode harness --port ${port} --strictPort`,
    port,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
