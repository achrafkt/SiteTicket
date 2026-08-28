// Loaded via Jest `setupFiles` before AppModule (and its providers, incl.
// JwtModule/ConfigModule reading process.env) is ever imported.
//
// Keep DATABASE_URL in sync with docker-compose.test.yml and global-setup.js.
process.env.DATABASE_URL =
  'postgresql://site_ticket_test:site_ticket_test@localhost:5433/site_ticket_test?schema=public';
process.env.JWT_SECRET = 'integration-test-secret-do-not-use-in-prod';
process.env.JWT_EXPIRES_IN = '8h';
process.env.FRONTEND_URL = 'http://localhost:3000';
process.env.NODE_ENV = 'test';
process.env.SEED_DEMO_DATA = 'false';
process.env.ADMIN_EMAIL = 'admin@site-ticket.local';
process.env.ADMIN_PASSWORD = 'IntegrationAdmin1234!';
