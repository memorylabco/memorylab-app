import { defineConfig } from 'vitest/config';
import { build, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { pageAnswerMs } from './src/test/pageAnswer';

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

const appRoot = fileURLToPath(new URL('.', import.meta.url));
// A page's worker hears that the page is being left before a real server's answer replaces it, but not before one that comes at once.
function pagesTakeTime(): Plugin {
  return {
    name: 'pages-take-time',
    configurePreviewServer: (server) =>
      void server.middlewares.use((req, _res, next) => void (req.headers['sec-fetch-dest'] === 'document' ? setTimeout(next, pageAnswerMs) : next())),
  };
}

const apiOrigin = (mode: string) => new URL(loadEnv(mode, appRoot).VITE_CONTENT_API_URL).origin;

// staticwebapp.config.json is production's. A build for another mode ships it naming that mode's content API instead.
function staticWebAppConfig(mode: string): Plugin {
  return {
    name: 'static-web-app-config',
    apply: 'build',
    generateBundle() {
      const config = JSON.parse(readFileSync(`${appRoot}/staticwebapp.config.json`, 'utf8'));
      const [production, own] = [apiOrigin('production'), apiOrigin(mode)];
      const policy: string = config.globalHeaders['Content-Security-Policy'];
      const directives = policy.split('; ');
      const connect = directives.findIndex((directive) => directive.startsWith('connect-src '));
      const sources = directives[connect]?.split(' ') ?? [];
      if (!sources.includes(production)) this.error(`staticwebapp.config.json's connect-src doesn't name ${production}`);
      directives[connect] = sources.map((source) => (source === production ? own : source)).join(' ');
      config.globalHeaders['Content-Security-Policy'] = directives.join('; ');
      this.emitFile({ type: 'asset', fileName: 'staticwebapp.config.json', source: `${JSON.stringify(config, null, 2)}\n` });
    },
  };
}

/**
 * Writes /sw.js, always: a browser that can't fetch it keeps the service worker it has. Where VITE_SERVICE_WORKER is on
 * it keeps the release for opening offline, and where it is off it removes the one installed before.
 */
function serviceWorker(): Plugin {
  let on = false;
  return {
    name: 'service-worker',
    apply: 'build',
    configResolved({ env }) {
      const setting = env.VITE_SERVICE_WORKER;
      if (setting !== 'on' && setting !== 'off') throw new Error(`VITE_SERVICE_WORKER must be on or off, not ${setting}`);
      on = setting === 'on';
    },
    async writeBundle({ dir }, bundle) {
      const hash = (file: string) => `sha256-${createHash('sha256').update(readFileSync(`${dir}/${file}`)).digest('base64')}`;
      // Every browser with service workers reads woff2, so none asks for a font's older formats.
      const files = Object.keys(bundle).filter((file) => file === 'index.html' || /^assets\/.*\.(?!map$|woff$|ttf$)\w+$/.test(file));
      await build({
        configFile: false,
        root: appRoot,
        logLevel: 'warn',
        define: { RELEASE: JSON.stringify(Object.fromEntries(files.sort().map((file) => [`/${file}`, hash(file)]))) },
        build: {
          outDir: dir,
          emptyOutDir: false,
          rolldownOptions: {
            input: `${appRoot}/src/offline/${on ? 'serviceWorker' : 'removal'}.ts`,
            output: { format: 'iife', entryFileNames: 'sw.js' },
          },
        },
      });
    },
  };
}

// A zone ahead of UTC, with daylight saving, so a local day and a UTC day differ near midnight on every machine.
if (process.env.VITEST) process.env.TZ = 'Australia/Sydney';

export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === 'harness' ? [pagesTakeTime(), headersOutsideHarnessPages()] : [staticWebAppConfig(mode), serviceWorker()])],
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
