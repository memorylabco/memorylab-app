import { defineConfig, devices } from '@playwright/test';

// Another checkout's server on the same port would be reused, and tested in place of this one.
const port = Number(process.env.BROWSER_TEST_PORT ?? 4317);

export default defineConfig({
  testDir: './src',
  testMatch: '**/*.browser.ts',
  timeout: 60_000,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: { baseURL: `http://localhost:${port}` },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    {
      name: 'webkit',
      use: {
        ...devices['Desktop Safari'],
        // A trace's screenshots slow the keystrokes the search's typing-speed test times.
        trace: process.env.CI ? { mode: 'retain-on-failure', screenshots: false } : 'off',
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
