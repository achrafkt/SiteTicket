import { INestApplication } from '@nestjs/common';
import { RoleCode } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { PrismaService } from '../../src/prisma/prisma.service';
import {
  cleanupTestData,
  createRefs,
  createTestUser,
  uniqueSuffix,
  TestDataRefs,
} from './utils/fixtures';
import { createIntegrationTestApp } from './utils/test-app';

// POST /auth/login against a real bcrypt hash in Postgres, through the real
// JwtAuthGuard/ThrottlerGuard chain — no mocked AuthService/PrismaService.
describe('POST /auth/login (integration)', () => {
  const suffix = uniqueSuffix();
  const email = `login-${suffix}@it.test`;
  const password = 'CorrectHorseBattery1!';

  describe('credential checks', () => {
    let app: INestApplication;
    let prisma: PrismaService;
    let refs: TestDataRefs;

    beforeAll(async () => {
      const ctx = await createIntegrationTestApp();
      app = ctx.app;
      prisma = ctx.prisma;
      refs = createRefs();

      const user = await createTestUser(prisma, {
        role: RoleCode.conducteur_travaux,
        email,
        password,
      });
      refs.userIds.push(user.id);
    });

    afterAll(async () => {
      await cleanupTestData(prisma, refs);
      await app.close();
    });

    it('succeeds with the real bcrypt-verified password and returns a JWT + user, never the hash', async () => {
      const response = await request(app.getHttpServer() as App)
        .post('/auth/login')
        .send({ email, password })
        .expect(201);

      expect(typeof response.body.accessToken).toBe('string');
      expect(response.body.user.email).toBe(email);
      expect(response.body.user.password_hash).toBeUndefined();

      const updatedUser = await prisma.user.findUniqueOrThrow({
        where: { email },
      });
      expect(updatedUser.last_login_at).not.toBeNull();
    });

    it('rejects a wrong password with 401', async () => {
      await request(app.getHttpServer() as App)
        .post('/auth/login')
        .send({ email, password: 'not-the-password' })
        .expect(401);
    });

    it('rejects an unknown email with 401 (no user enumeration)', async () => {
      await request(app.getHttpServer() as App)
        .post('/auth/login')
        .send({ email: `nobody-${suffix}@it.test`, password })
        .expect(401);
    });
  });

  // Isolated app instance so the in-memory ThrottlerStorage starts clean —
  // shares no counter with the requests fired in the block above.
  describe('rate limiting (5 attempts / 60s, configured on the route)', () => {
    let app: INestApplication;
    let prisma: PrismaService;
    let refs: TestDataRefs;
    const throttleEmail = `throttle-${suffix}@it.test`;

    beforeAll(async () => {
      const ctx = await createIntegrationTestApp();
      app = ctx.app;
      prisma = ctx.prisma;
      refs = createRefs();

      const user = await createTestUser(prisma, {
        role: RoleCode.observateur,
        email: throttleEmail,
        password,
      });
      refs.userIds.push(user.id);
    });

    afterAll(async () => {
      await cleanupTestData(prisma, refs);
      await app.close();
    });

    it('allows the first 5 attempts through and blocks the 6th with 429', async () => {
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        const response = await request(app.getHttpServer() as App)
          .post('/auth/login')
          .send({ email: throttleEmail, password: 'wrong-password' });

        expect(response.status).toBe(401);
      }

      await request(app.getHttpServer() as App)
        .post('/auth/login')
        .send({ email: throttleEmail, password: 'wrong-password' })
        .expect(429);

      // Even the correct password is blocked once the limit is hit — the
      // guard runs before the controller/service.
      await request(app.getHttpServer() as App)
        .post('/auth/login')
        .send({ email: throttleEmail, password })
        .expect(429);
    });
  });
});
