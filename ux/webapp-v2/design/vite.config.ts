import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// The design boards' own server, apart from the app's build. design/README.md says how to start it.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react()],
  // npm hoists Base UI to the repository root, where `react` is React 18.
  resolve: { dedupe: ['react', 'react-dom'] },
});
