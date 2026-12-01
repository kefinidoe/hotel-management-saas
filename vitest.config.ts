import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    // 'node', not 'jsdom': no test currently renders a component, and jsdom@30
    // pulls undici@8 which crashes on Node < 22.22 before a single test runs.
    environment: 'node',
    setupFiles: ['./vitest.setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: [
        'node_modules/',
        'vitest.setup.ts',
      ],
    },
    testNamePattern: '.*',
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './'),
      // Next resolves this marker during builds; tests run server modules directly.
      // This does not test Next's server/client import boundary.
      'server-only': path.resolve(__dirname, './node_modules/next/dist/compiled/server-only/empty.js'),
    },
  },
});
