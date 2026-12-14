import { defineConfig } from 'vite';

export const config = defineConfig({
  server: { host: '127.0.0.1' },
  optimizeDeps: { entries: ['index.html'] },
  // Three.js core is one ~630 kB library chunk. It loads after the panel is interactive, when the
  // character first mounts; the entry bundle stays small. Warn if anything grows beyond that.
  build: { target: 'es2022', chunkSizeWarningLimit: 700, assetsInlineLimit: 0 },
  resolve: { dedupe: ['three'] },
});
export { config as default };
