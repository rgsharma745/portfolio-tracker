// Unit tests for the Cloudflare Worker (npm run test:worker). The Angular unit-test builder
// only covers src/, so the Worker has its own Vitest run and lcov report.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ['**/*.spec.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      reportsDirectory: '../coverage/worker',
      include: ['*.ts'],
      exclude: ['**/*.spec.ts', 'raw.d.ts'],
    },
  },
});
