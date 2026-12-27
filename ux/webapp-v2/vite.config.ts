import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// v2 isn't cross-origin isolated: its database doesn't need it, and a popup keeps its opener.
const headers = { 'Cross-Origin-Opener-Policy': 'same-origin-allow-popups' };

const harnessPages = new Set(['/src/storage/harness/harness.html', '/src/storage/harness/app.html']);

// Playwright's WebKit sometimes never loads a new tab whose page sends this header, so the harness's test-only pages go without it.
function headersOutsideHarnessPages(): Plugin {
  return {
    name: 'headers-outside-harness-pages',
    configurePreviewServer: (server) =>
      void server.middlewares.use((req, res, next) => {
        if (!harnessPages.has(req.url?.split('?')[0] ?? '')) for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
        next();
      }),
  };
}

// A zone ahead of UTC, with daylight saving, so a local day and a UTC day differ near midnight on every machine.
if (process.env.VITEST) process.env.TZ = 'Australia/Sydney';

export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === 'harness' ? [headersOutsideHarnessPages()] : [])],
  resolve: {
    // npm hoists Base UI to the repository root, where `react` is React 18. ux/storage installs its own
    // drizzle-orm, and the worker's driver and the schema must share one copy.
    dedupe: ['react', 'react-dom', 'drizzle-orm'],
    // LangGraph's interrupt() finds its run through AsyncLocalStorage, which a browser lacks.
    alias: { 'node:async_hooks': fileURLToPath(import.meta.resolve('@memorylab/agent/asyncLocalStorage')) },
  },
  server: { headers },
  preview: { headers: mode === 'harness' ? {} : headers },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  // The browser tests build the storage harness beside the app, and only they do.
  build:
    mode === 'harness'
      ? { outDir: 'dist-harness', rollupOptions: { input: ['index.html', 'src/storage/harness/harness.html', 'src/storage/harness/app.html'] } }
      : {},
  test: {
    environment: 'jsdom',
    css: true,
    setupFiles: ['./src/test/oneReact.ts', './src/test/setup.ts', './src/test/layout.ts'],
    // So Study AI's tests run LangChain on the browser's stand-in for AsyncLocalStorage too, and a test can make
    // v1's database afresh: RxDB keeps every Dexie database it opened for the life of its module.
    server: { deps: { inline: [/@langchain\//, /\/rxdb\//] } },
  },
}));
