import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const BACKEND_PORT = 3011;
const WEB_PORT = 3010;
export const BACKEND_URL = `http://localhost:${BACKEND_PORT}`;
export const WEB_URL = `http://localhost:${WEB_PORT}`;

// Same isolated Postgres the backend integration tests use (docker-compose.test.yml).
// Keep in sync with scripts/ensure-test-db.js and global-setup.js.
const TEST_DATABASE_URL =
  'postgresql://site_ticket_test:site_ticket_test@localhost:5433/site_ticket_test?schema=public';

// Reuses the exact admin email/password backend/test/integration/setup-env.ts
// uses against the same shared test database: the seed only sets a user's
// password_hash on first creation, never on later boots, so whichever suite
// (integration tests or this one) creates the admin row first "wins" the
// password for good until the Postgres volume is wiped. Matching the value
// means either order works.
const backendEnv = {
  PORT: String(BACKEND_PORT),
  DATABASE_URL: TEST_DATABASE_URL,
  JWT_SECRET: 'e2e-test-jwt-secret-do-not-use-in-prod',
  JWT_EXPIRES_IN: '8h',
  FRONTEND_URL: WEB_URL,
  NODE_ENV: 'test',
  SEED_DEMO_DATA: 'true',
  ADMIN_EMAIL: 'admin@site-ticket.local',
  ADMIN_PASSWORD: 'IntegrationAdmin1234!',
  // Keep in sync with tests/utils/accounts.ts's DEMO_PASSWORD.
  DEMO_USER_PASSWORD: 'Demo1234!',
};

const webEnv = {
  PORT: String(WEB_PORT),
  NEXT_PUBLIC_API_URL: BACKEND_URL,
};

export default defineConfig({
  testDir: './tests',
  // Shared demo dataset (same test DB across all specs) and a real login
  // rate limiter (POST /auth/login is throttled to 5 req/60s) make a fully
  // parallel run more trouble than it saves for a suite this size — run
  // serially, which also gives a predictable run order to talk through live.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['html', { open: 'never' }], ['list']],
  globalSetup: require.resolve('./global-setup.js'),
  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      // Logs in once per demo role and saves localStorage state to disk, so
      // the tests that don't specifically exercise the login form (ticket
      // creation, RBAC, kanban) start already authenticated instead of each
      // spending one of the login route's 5-requests-per-minute budget.
      name: 'setup',
      testMatch: /auth\.setup\.ts/,
    },
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['setup'],
    },
  ],
  webServer: [
    {
      command: 'npm run start',
      cwd: path.resolve(__dirname, '..', 'backend'),
      url: `${BACKEND_URL}/health`,
      env: backendEnv,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      command: 'npm run dev',
      cwd: path.resolve(__dirname, '..', 'web'),
      url: `${WEB_URL}/login`,
      env: webEnv,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
  ],
});
