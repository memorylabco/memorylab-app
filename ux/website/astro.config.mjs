import { defineConfig } from 'astro/config';
import react from '@astrojs/react';

export default defineConfig({
    integrations: [react()],
    vite: {
        resolve: {
            dedupe: ['react', 'react-dom', '@mui/material', '@mui/system', '@mui/utils', '@mui/icons-material', '@emotion/react', '@emotion/styled'],
            alias: {
                '@shared': new URL('../shared', import.meta.url).pathname,
            },
        },
        ssr: {
            noExternal: ['@mui/material', '@mui/system', '@mui/utils', '@mui/icons-material', '@emotion/react', '@emotion/styled', '@shared']
        }
    },
});
