import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: {
    // npm hoists Base UI to the repository root, where `react` is v1's React 18.
    dedupe: ['react', 'react-dom'],
  },
  test: {
    environment: 'jsdom',
    css: true,
    setupFiles: ['./src/test/oneReact.ts', './src/test/setup.ts'],
  },
});
