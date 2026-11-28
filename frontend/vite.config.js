import { defineConfig } from 'vite';

const apiTarget = process.env.TERRALERT_API_URL || 'http://127.0.0.1:8000';

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  server: {
    proxy: { '/api': apiTarget },
  },
});
