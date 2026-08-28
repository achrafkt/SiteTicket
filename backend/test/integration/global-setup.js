// Runs once before the whole integration suite (plain CommonJS: Jest does
// not run globalSetup through the ts-jest transform). Applies pending Prisma
// migrations to the isolated test database defined in docker-compose.test.yml
// so schema is always in sync before any test hits the API.
//
// Keep this connection string in sync with docker-compose.test.yml and
// setup-env.ts.
const TEST_DATABASE_URL =
  'postgresql://site_ticket_test:site_ticket_test@localhost:5433/site_ticket_test?schema=public';

module.exports = async function globalSetup() {
  const { execSync } = require('child_process');
  const path = require('path');

  const backendDir = path.resolve(__dirname, '..', '..');

  try {
    execSync('npx prisma migrate deploy', {
      cwd: backendDir,
      env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
      stdio: 'inherit',
    });
  } catch (error) {
    console.error(
      '\nFailed to migrate the integration test database.\n' +
        'Is the test Postgres container running? Start it with:\n' +
        '  docker compose -f docker-compose.test.yml up -d\n',
    );
    throw error;
  }
};
