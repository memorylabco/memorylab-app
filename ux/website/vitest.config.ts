import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: { '@v1': new URL('./src/v1', import.meta.url).pathname },
  },
  test: {
    include: ['src/**/*.test.ts'],
    // Inlined, so that MUI gets this folder's React and not the root's.
    server: { deps: { inline: [/@mui/, /@emotion/] } },
  },
});
