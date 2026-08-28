import { INestApplication } from '@nestjs/common';
import { RoleCode, TicketStatusCode, TicketTypeCode } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { PrismaService } from '../../src/prisma/prisma.service';
import {
  authHeader,
  cleanupTestData,
  createRefs,
  createTestUser,
  getTicketStatusId,
  getTicketTypeId,
  issueTestToken,
  uniqueSuffix,
  TestDataRefs,
} from './utils/fixtures';
import { createIntegrationTestApp } from './utils/test-app';

// End-to-end RBAC scenario through the real admin-only endpoints: create a
// chantier, add a member, and check that member's view is scoped to exactly
// that chantier — nothing mocked, all through POST /projects and
// POST /projects/:id/members.
describe('Chantier + membership RBAC scenario (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let refs: TestDataRefs;

  const suffix = uniqueSuffix();
  let adminToken: string;
  let chefToken: string;
  let chefUserId: string;

  beforeAll(async () => {
    const ctx = await createIntegrationTestApp();
    app = ctx.app;
    prisma = ctx.prisma;
    refs = createRefs();

    const adminUser = await createTestUser(prisma, {
      role: RoleCode.admin,
      email: `rbac-admin-${suffix}@it.test`,
      password: 'Password1234!',
    });
    refs.userIds.push(adminUser.id);
    adminToken = issueTestToken(app, {
      id: adminUser.id,
      email: adminUser.email,
      role: RoleCode.admin,
    });

    const chefUser = await createTestUser(prisma, {
      role: RoleCode.chef_chantier,
      email: `rbac-chef-${suffix}@it.test`,
      password: 'Password1234!',
    });
    refs.userIds.push(chefUser.id);
    chefUserId = chefUser.id;
    chefToken = issueTestToken(app, {
      id: chefUser.id,
      email: chefUser.email,
      role: RoleCode.chef_chantier,
    });
  });

  afterAll(async () => {
    await cleanupTestData(prisma, refs);
    await app.close();
  });

  let chantierAId: string;
  let chantierBId: string;

  it('admin creates two chantiers via POST /projects', async () => {
    const responseA = await request(app.getHttpServer() as App)
      .post('/projects')
      .set(...authHeader(adminToken))
      .send({ name: `Chantier RBAC A ${suffix}`, code: `IT-RBAC-A-${suffix}` })
      .expect(201);
    chantierAId = responseA.body.id as string;
    refs.projectIds.push(chantierAId);

    const responseB = await request(app.getHttpServer() as App)
      .post('/projects')
      .set(...authHeader(adminToken))
      .send({ name: `Chantier RBAC B ${suffix}`, code: `IT-RBAC-B-${suffix}` })
      .expect(201);
    chantierBId = responseB.body.id as string;
    refs.projectIds.push(chantierBId);
  });

  it('non-admin cannot create a chantier (real RolesGuard 403)', async () => {
    await request(app.getHttpServer() as App)
      .post('/projects')
      .set(...authHeader(chefToken))
      .send({ name: 'Chantier interdit', code: `IT-RBAC-DENIED-${suffix}` })
      .expect(403);
  });

  it('admin adds the chef_chantier user as a member of chantier A only, via POST /projects/:id/members', async () => {
    await request(app.getHttpServer() as App)
      .post(`/projects/${chantierAId}/members`)
      .set(...authHeader(adminToken))
      .send({ userId: chefUserId, roleOnProject: 'Chef de chantier' })
      .expect(201);
  });

  it('the member sees chantier A but gets a real 403 on chantier B', async () => {
    const chantierAResponse = await request(app.getHttpServer() as App)
      .get(`/projects/${chantierAId}`)
      .set(...authHeader(chefToken))
      .expect(200);
    expect(chantierAResponse.body.id).toBe(chantierAId);

    await request(app.getHttpServer() as App)
      .get(`/projects/${chantierBId}`)
      .set(...authHeader(chefToken))
      .expect(403);
  });

  it('GET /projects only lists the chantier the member belongs to', async () => {
    const response = await request(app.getHttpServer() as App)
      .get('/projects')
      .set(...authHeader(chefToken))
      .expect(200);

    const ids = response.body.map((p: { id: string }) => p.id);
    expect(ids).toContain(chantierAId);
    expect(ids).not.toContain(chantierBId);
  });

  it('GET /tickets only returns tickets scoped to the member chantier', async () => {
    const ticketTypeId = await getTicketTypeId(prisma, TicketTypeCode.RFI);
    const statusId = await getTicketStatusId(prisma, TicketStatusCode.NEW);

    await prisma.ticket.create({
      data: {
        ticket_number: `TKT-IT-RBAC-A-${suffix}`,
        project_id: chantierAId,
        ticket_type_id: ticketTypeId,
        status_id: statusId,
        title: `Ticket chantier A ${suffix}`,
        created_by: chefUserId,
      },
    });
    await prisma.ticket.create({
      data: {
        ticket_number: `TKT-IT-RBAC-B-${suffix}`,
        project_id: chantierBId,
        ticket_type_id: ticketTypeId,
        status_id: statusId,
        title: `Ticket chantier B ${suffix}`,
        created_by: chefUserId,
      },
    });

    const response = await request(app.getHttpServer() as App)
      .get('/tickets')
      .set(...authHeader(chefToken))
      .expect(200);

    const titles = response.body.map((t: { title: string }) => t.title);
    expect(titles).toContain(`Ticket chantier A ${suffix}`);
    expect(titles).not.toContain(`Ticket chantier B ${suffix}`);
  });
});
