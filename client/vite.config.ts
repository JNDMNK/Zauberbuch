import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8080',
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // Bibliotheken in eigene Pakete: ändern sich selten und bleiben bei App-Updates im Browser-Cache
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|cookie|set-cookie-parser)[\\/]/.test(id)) return 'vendor-react';
          if (/[\\/]node_modules[\\/](react-markdown|remark-[^/\\]+|rehype-[^/\\]+|micromark[^/\\]*|mdast-[^/\\]+|hast-[^/\\]+|unist-[^/\\]+|unified|vfile[^/\\]*|property-information|space-separated-tokens|comma-separated-tokens|decode-named-character-reference|character-entities[^/\\]*|devlop|bail|trough|is-plain-obj|ccount|escape-string-regexp|markdown-table|longest-streak|zwitch|html-url-attributes|trim-lines|estree-util-[^/\\]+|style-to-[^/\\]+|inline-style-parser)[\\/]/.test(id)) return 'vendor-markdown';
          if (/[\\/]node_modules[\\/](zod|i18next|react-i18next|html-parse-stringify|void-elements)[\\/]/.test(id)) return 'vendor-core';
          if (/[\\/]node_modules[\\/]lucide-react[\\/]/.test(id)) return 'vendor-icons';
          return undefined;
        },
      },
    },
  },
});
