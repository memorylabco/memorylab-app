import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

// Only the web app's sign-in page can message the extension, and the extension connects only to the content API.
function manifest(): Plugin {
  let env: Record<string, string>;
  return {
    name: 'manifest',
    apply: 'build',
    configResolved: (config) => void (env = config.env),
    generateBundle() {
      const file = `${import.meta.dirname}/manifest.json`;
      this.addWatchFile(file);
      const source = {
        ...JSON.parse(readFileSync(file, 'utf8')),
        // The Web Store gives the published extension its key.
        ...(env.VITE_EXTENSION_KEY && { key: env.VITE_EXTENSION_KEY }),
        externally_connectable: { matches: [`${env.VITE_WEB_APP_URL}/auth*`] },
        content_security_policy: {
          extension_pages: `script-src 'self'; object-src 'self'; connect-src 'self' ${new URL(env.VITE_CONTENT_API_URL!).origin}`,
        },
      };
      this.emitFile({ type: 'asset', fileName: 'manifest.json', source: `${JSON.stringify(source, null, 2)}\n` });
    },
  };
}

export default defineConfig({
  plugins: [react(), manifest()],
  // Web app v2's components would otherwise bring its own copy of React.
  resolve: { dedupe: ['react', 'react-dom'] },
  build: {
    rolldownOptions: {
      input: { index: 'index.html', welcome: 'welcome.html', worker: 'src/background.ts' },
      // The manifest names the service worker's file, which isn't 1.2.13's background.js: Chrome can keep running that after an update.
      output: { entryFileNames: ({ name }) => (name === 'worker' ? 'worker.js' : 'assets/[name]-[hash].js') },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/oneReact.ts', './src/test/setup.ts'],
  },
});
