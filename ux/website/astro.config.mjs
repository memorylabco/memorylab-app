import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
    site: 'https://www.memorylab.co',
    integrations: [sitemap(), react()],
    vite: {
        plugins: [tailwindcss()],
        resolve: {
            dedupe: ['react', 'react-dom'],
            alias: {
                '@v1': new URL('./src/v1', import.meta.url).pathname,
            },
        },
        ssr: {
            noExternal: ['@mui/material', '@mui/system', '@mui/utils', '@mui/icons-material', '@emotion/react', '@emotion/styled', '@v1']
        },
        optimizeDeps: {
            include: ['recharts'],
        },
    },
});
