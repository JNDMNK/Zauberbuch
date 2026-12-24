import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from 'tailwindcss';
import autoprefixer from 'autoprefixer';
import base from '../tailwind.config.js';

/** Entwurf als eigene Seite bauen: npx vite build -c entwurf/vite.config.ts (im Ordner client) */
const here = fileURLToPath(new URL('.', import.meta.url));
export default defineConfig({
  root: here,
  base: './',
  plugins: [react()],
  resolve: { alias: [{ find: /^@fontsource\/.*/, replacement: `${here}leer.css` }] },
  css: { postcss: { plugins: [tailwind({ ...base, content: [`${here}*.{html,tsx}`, `${here}../src/components/maps/builder/*.tsx`] }), autoprefixer()] } },
  build: { outDir: `${here}dist`, emptyOutDir: true, assetsDir: 'a', modulePreload: false },
});
