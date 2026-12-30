import { existsSync } from 'node:fs';
import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { storefrontWorkshop } from './workshop/archive.mjs';

const defaultPort = 3000;

const isolateDevDependencyCache = {
  name: 'isolate-dev-dependency-cache',
  apply: 'serve',
  config(config) {
    // Concurrent storefront and QA servers must not replace each other's prebundles.
    if (config.cacheDir === undefined) {
      return { cacheDir: `node_modules/.vite-${config.server?.port ?? defaultPort}` };
    }
  },
};

export default defineConfig({
  plugins: [react(), isolateDevDependencyCache, storefrontWorkshop()],
  optimizeDeps: { include: ['fflate'] },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.js',
    // The static suites exercise only the optional Orbi HTML bundle.
    exclude: existsSync(new URL('../demo-orbis-seeds-v1-html/', import.meta.url))
      ? configDefaults.exclude
      : [...configDefaults.exclude, 'src/test/static/*.test.js'],
    testTimeout: 20000,
    fileParallelism: false,
  },
  server: {
    port: defaultPort,
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom', 'axios'],
          mui: ['@mui/material', '@mui/system', '@emotion/react', '@emotion/styled'],
          charts: ['recharts'],
        },
      },
    },
  },
});
