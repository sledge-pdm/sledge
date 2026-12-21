import { ecsstatic } from '@acab/ecsstatic/vite';
import path from 'path';
import { defineConfig } from 'vite';
import glsl from 'vite-plugin-glsl';
import solidPlugin from 'vite-plugin-solid';

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [ecsstatic(), solidPlugin(), glsl()],
  build: {
    outDir: 'dist',
    target: 'esnext',
    // don't minify for debug builds
    minify: !process.env.TAURI_ENV_DEBUG ? 'esbuild' : false,
    // produce sourcemaps for debug builds
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
    chunkSizeWarningLimit: 1000,
  },
  clearScreen: false,
  server: {
    // make sure this port matches the devUrl port in tauri.conf.json file
    port: 5173,
    // Tauri expects a fixed port, fail if that port is not available
    strictPort: true,
    // if the host Tauri is expecting is set, use it
    host: host || false,
    hmr: host
      ? {
          protocol: 'ws',
          host,
          port: 1421,
        }
      : undefined,

    watch: {
      ignored: ['**/src-tauri/**', '**/.vite-inspect/**'],
    },
  },
  publicDir: './public',
  optimizeDeps: {
    exclude: ['@sledge-pdm/ui'],
  },
  resolve: {
    dedupe: ['solid-js', 'solid-js/web', 'solid-js/store'],
    alias: {
      '~': path.join(import.meta.dirname, 'src'),
      '@assets': path.join(import.meta.dirname, 'public/assets'),
    },
  },
});
