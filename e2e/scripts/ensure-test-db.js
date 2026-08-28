// Brings up the isolated test Postgres (docker-compose.test.yml, port 5433 —
// same container the backend integration tests use) and applies pending
// Prisma migrations, so `npm run test:e2e` is a single command from a clean
// checkout. Never touches the dev database (port 5432, docker-compose.yml).
//
// Runs BEFORE `playwright test` starts (chained in package.json), not as a
// Playwright globalSetup: the backend webServer needs a migrated schema to
// boot at all, and globalSetup only runs once webServer is already healthy.
//
// Keep TEST_DATABASE_URL in sync with playwright.config.ts and
// backend/test/integration/global-setup.js.
const { execSync } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const BACKEND_DIR = path.join(REPO_ROOT, 'backend');
const DB_HOST = '127.0.0.1';
const DB_PORT = 5433;
const TEST_DATABASE_URL =
  'postgresql://site_ticket_test:site_ticket_test@localhost:5433/site_ticket_test?schema=public';

function waitForPort(host, port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    (function attempt() {
      const socket = net.createConnection({ host, port });
      socket.once('connect', () => {
        socket.end();
        resolve();
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() > deadline) {
          reject(new Error(`Timed out waiting for Postgres on ${host}:${port}`));
        } else {
          setTimeout(attempt, 500);
        }
      });
    })();
  });
}

async function main() {
  console.log('[e2e] Starting the isolated test Postgres (docker-compose.test.yml, port 5433)...');
  execSync('docker compose -f docker-compose.test.yml up -d', {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });

  console.log('[e2e] Waiting for Postgres to accept connections...');
  await waitForPort(DB_HOST, DB_PORT, 30_000);

  console.log('[e2e] Generating the Prisma client and applying migrations...');
  execSync('npx prisma generate', { cwd: BACKEND_DIR, stdio: 'inherit' });
  execSync('npx prisma migrate deploy', {
    cwd: BACKEND_DIR,
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    stdio: 'inherit',
  });

  console.log('[e2e] Test database ready.');
}

main().catch((error) => {
  console.error('[e2e] Failed to prepare the test database:\n', error.message);
  console.error(
    '\nIs Docker running? You can also start the container yourself with:\n' +
      '  docker compose -f docker-compose.test.yml up -d\n',
  );
  process.exit(1);
});
