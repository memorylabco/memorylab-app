import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// v2 isn't cross-origin isolated: its database doesn't need it, and a popup keeps its opener.
const headers = { 'Cross-Origin-Opener-Policy': 'same-origin-allow-popups' };

// A zone ahead of UTC, with daylight saving, so a local day and a UTC day differ near midnight on every machine.
if (process.env.VITEST) process.env.TZ = 'Australia/Sydney';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  resolve: {
    // npm hoists Base UI to the repository root, where `react` is v1's React 18. ux/storage installs its own
    // drizzle-orm, and the worker's driver and the schema must share one copy.
    dedupe: ['react', 'react-dom', 'drizzle-orm'],
    // LangGraph's interrupt() finds its run through AsyncLocalStorage, which a browser lacks.
    alias: { 'node:async_hooks': fileURLToPath(new URL('./src/agent/asyncLocalStorageShim.ts', import.meta.url)) },
  },
  server: { headers },
  preview: { headers },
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
    // So the agent's tests run LangChain on the browser's stand-in for AsyncLocalStorage too.
    server: { deps: { inline: [/@langchain\//] } },
  },
}));
