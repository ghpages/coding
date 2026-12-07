import { copyFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** Copies dist/index.html -> dist/404.html so GitHub Pages serves path-based room URLs (/coding/<roomId>). */
function githubPagesSpaFallbackPlugin(): Plugin {
  return {
    name: 'github-pages-spa-404',
    closeBundle() {
      const distDir = fileURLToPath(new URL('./dist', import.meta.url));
      const indexHtml = resolve(distDir, 'index.html');
      const fallbackHtml = resolve(distDir, '404.html');
      if (existsSync(indexHtml)) {
        copyFileSync(indexHtml, fallbackHtml);
      }
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? './',
  plugins: [react(), tailwindcss(), githubPagesSpaFallbackPlugin()],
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
