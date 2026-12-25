import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  build: {
    rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), parent: resolve(import.meta.dirname, 'parent.html') } }
  },
  test: { include: ['test/unit/**/*.test.js'], environment: 'node' }
});
