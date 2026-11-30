import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createDemoApi } from './preview/demo-api.mjs';

const directory = fileURLToPath(new URL('./', import.meta.url));
const demo = createDemoApi(directory);

export default defineConfig({
  root: fileURLToPath(new URL('./client', import.meta.url)),
  cacheDir: fileURLToPath(new URL('./.vite', import.meta.url)),
  envDir: directory,
  define: {
    'import.meta.env.VITE_API_URL': JSON.stringify('/api'),
    'import.meta.env.VITE_APP_URL': JSON.stringify(''),
  },
  plugins: [
    react(),
    {
      name: 'storefront-demo',
      configureServer(server) { server.middlewares.use(demo); },
      configurePreviewServer(server) { server.middlewares.use(demo); },
      resolveId(id) {
        if (id === 'virtual:storefront-workshop') return '\0' + id;
      },
      load(id) {
        if (id === '\0virtual:storefront-workshop') return 'export default null;';
      },
    },
  ],
  server: { fs: { allow: [directory] } },
});
