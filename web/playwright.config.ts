import { defineConfig, devices } from '@playwright/test';
import { E2E_PORT } from './e2e/support/port';

/**
 * E2E runs against the local Supabase stack, never production. It starts its own
 * `npm run start:local` on port 4310, so a server you have open on 4200 or 4300 is left alone.
 * Viewports from docs/UI_SPEC.md: every page is checked at mobile and desktop size, and in
 * WebKit as an iPhone.
 */
const SERVE = `npm run start:local -- --port ${E2E_PORT} --live-reload=false`;

function iphoneWorkers(): number | undefined {
  if (process.env['CI']) return 2;
  return process.platform === 'darwin' ? 3 : undefined;
}

export default defineConfig({
  testDir: './e2e',
  // E2E code coverage, only with E2E_COVERAGE=1 (e2e/support/coverage.ts).
  globalSetup: './e2e/support/coverage-setup.ts',
  globalTeardown: './e2e/support/coverage-teardown.ts',
  // Parallel. Each worker has its own e2e users (e2e/support/fixtures.ts); tests that rewrite
  // shared rows take a lock (`exclusive`). Locally Playwright's default (half the cores).
  // GitHub's runner for this public repo has 4 cores, shared with the database and dev server.
  workers: process.env['CI'] ? 3 : undefined,
  // The long add/edit/delete journeys (FD, PPF, PF) take about 15 s locally; on GitHub's
  // slower runner, shared with other workers, they passed the default 30 s.
  timeout: process.env['CI'] ? 60_000 : 30_000,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${E2E_PORT}`,
    trace: 'on-first-retry',
  },
  projects: [
    {
      // Start WebKit early so Chromium can use the remaining slots throughout the run.
      // Limit concurrent WebKit sessions: memory pressure on macOS, and taps were sometimes
      // lost on GitHub's busy runner.
      name: 'iphone',
      workers: iphoneWorkers(),
      use: devices['iPhone 15'],
    },
    {
      name: 'mobile',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        hasTouch: true,
      },
    },
    {
      name: 'desktop',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
  webServer: {
    // Not `npm start`: that would rewrite the env.ts a dev server on 4200 is using.
    command:
      process.env['E2E_COVERAGE'] === '1'
        ? SERVE
        : `${SERVE} --build-target=portfolio-tracker:build:local,e2e`,
    url: `http://localhost:${E2E_PORT}`,
    // Never share a server: a second run, or one left over, fails at once instead of hanging.
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
