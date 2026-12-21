import { playwright } from '@vitest/browser-playwright';
import dotenv from 'dotenv';
import path from 'path';
import solidPlugin from 'vite-plugin-solid';
import { defineConfig } from 'vitest/config';

const projectRoot = path.resolve(__dirname);

export default defineConfig({
  plugins: [solidPlugin()],
  resolve: {
    alias: {
      '~': path.resolve(projectRoot, 'src'),
      '@assets': path.resolve(projectRoot, 'public/assets'),
    },
  },
  test: {
    environment: 'node',
    globals: true,
    env: dotenv.config({ path: path.resolve(__dirname, './test/.env.vitest') }).parsed,
    setupFiles: [path.resolve(__dirname, './test/vitest-e2e.setup.ts')],
    exclude: ['**/dist/**', '**/node_modules/**', '**/target/**', 'packages/**'],
    benchmark: {
      include: ['test/**/*.bench.(js|ts)'],
      outputJson: './test/bench/result.json',
    },
    browser: {
      provider: playwright(),
      enabled: true,
      headless: true,
      instances: [{ browser: 'chromium' }],
      screenshotFailures: false,
    },
  },
});
