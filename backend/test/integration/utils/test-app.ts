import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../../src/app.module';
import { PrismaService } from '../../../src/prisma/prisma.service';

export interface IntegrationTestContext {
  app: INestApplication;
  prisma: PrismaService;
}

// Builds the real AppModule (real Prisma connection to the test DB, real
// guards/throttler/RBAC) behind Supertest, mirroring the pipes main.ts wires
// up in bootstrap() — bootstrap() itself never runs in tests.
export async function createIntegrationTestApp(): Promise<IntegrationTestContext> {
  const moduleFixture = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleFixture.createNestApplication();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  await app.init();

  return { app, prisma: app.get(PrismaService) };
}
