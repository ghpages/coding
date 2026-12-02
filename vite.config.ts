import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        docs: fileURLToPath(new URL('./docs.html', import.meta.url)),
      },
      output: {
        manualChunks(id) {
          if (
            id.includes('@codemirror') ||
            id.includes('@lezer') ||
            id.includes('@replit/codemirror-vim')
          ) {
            return 'codemirror';
          }
          if (
            id.includes('node_modules/yjs') ||
            id.includes('node_modules/y-protocols') ||
            id.includes('node_modules/y-indexeddb') ||
            id.includes('node_modules/y-codemirror') ||
            id.includes('node_modules/lib0')
          ) {
            return 'collab';
          }
          return undefined;
        },
      },
    },
  },
});
