import { defineConfig } from '@playwright/test';
import { contentApiUrl, webAppPort, webAppUrl } from './src/browser/addresses';

const webApp = `npm exec --workspace=ux/webapp-v2 -- vite`;
const webAppBuild = `${import.meta.dirname}/dist-browser/webapp`;

export default defineConfig({
  testDir: './src',
  testMatch: '**/*.browser.ts',
  // The tests' content APIs listen on one port.
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  // Both are development builds, in which the web app knows the extension's ID, at this run's own addresses.
  webServer: {
    command: [
      `VITE_CONTENT_API_URL=${contentApiUrl} npm exec --workspace=ux/extension -- vite build --mode development --outDir dist-browser/extension`,
      `${webApp} build --mode development --outDir ${webAppBuild} --emptyOutDir`,
      `${webApp} preview --outDir ${webAppBuild} --port ${webAppPort} --strictPort`,
    ].join(' && '),
    cwd: '../..',
    env: { VITE_WEB_APP_URL: webAppUrl, VITE_SERVICE_WORKER: 'off' },
    port: webAppPort,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
