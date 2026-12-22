import { ecsstatic } from '@acab/ecsstatic/vite';
import { playwright } from '@vitest/browser-playwright';
import dotenv from 'dotenv';
import path from 'path';
import solidPlugin from 'vite-plugin-solid';
import { defineConfig } from 'vitest/config';

const projectRoot = path.resolve(__dirname);
const sharedAliases = {
  '~': path.resolve(projectRoot, 'src'),
  '@assets': path.resolve(projectRoot, 'public/assets'),
};
const testEnv = dotenv.config({ path: path.resolve(__dirname, './test/.env.vitest') }).parsed;

export default defineConfig({
  // ecsstatic has to match vite.config.js: without it the `css` tag stays untransformed and any styled
  // component fails to import, which rules out testing components rather than just the modules under them.
  plugins: [ecsstatic(), solidPlugin()],
  resolve: {
    dedupe: ['solid-js', 'solid-js/web', 'solid-js/store'],
    alias: {
      ...sharedAliases,
    },
  },
  optimizeDeps: {
    // ships untranspiled JSX, so it has to reach solidPlugin rather than the dep pre-bundler.
    // vite.config.js excludes it for the same reason.
    exclude: ['@sledge-pdm/ui'],
    include: [
      'solid-js',
      'solid-js/web',
      'solid-js/store',
      'solid-js/h',
      'solid-js/html',
      'mitt',
      'uuid',
      'msgpackr',
      'base64-arraybuffer',
      '@acab/ecsstatic',
      '@sledge-pdm/engine',
      '@sledge-pdm/engine/webgl',
      '@atlaskit/pragmatic-drag-and-drop/element/adapter',
      '@solid-primitives/raf',
      '@solid-primitives/scheduled',
    ],
  },
  test: {
    benchmark: {
      include: ['test/**/*.bench.(js|ts)'],
    },
    environment: 'node',
    setupFiles: [path.resolve(__dirname, './test/vitest.jest-dom.setup.ts')],
    projects: [
      {
        extends: true,
        resolve: {
          alias: {
            ...sharedAliases,
          },
        },
        test: {
          name: 'unit',
          environment: 'node',
          globals: true,
          env: testEnv,
          setupFiles: [path.resolve(__dirname, './test/vitest-unit.setup.ts')],
          include: ['test/unit/**/*.test.ts', 'test/unit/**/*.test.tsx', 'test/**/*.unit.test.tsx'],
          exclude: ['**/dist/**', '**/node_modules/**', '**/target/**', 'packages/**', 'test/e2e/**'],
        },
      },
      {
        extends: true,
        test: {
          name: 'e2e',
          environment: 'node',
          globals: true,
          env: testEnv,
          setupFiles: [path.resolve(__dirname, './test/vitest-e2e.setup.ts')],
          include: ['test/e2e/**/*.test.ts', 'test/e2e/**/*.test.tsx', 'test/**/*.browser.test.tsx'],
          exclude: ['**/dist/**', '**/node_modules/**', '**/target/**', 'packages/**', 'test/unit/**'],
          browser: {
            provider: playwright(),
            enabled: true,
            headless: true,
            instances: [{ browser: 'chromium' }],
            screenshotFailures: false,
          },
        },
      },
    ],
  },
});
