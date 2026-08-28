import { INestApplication } from '@nestjs/common';
import { RoleCode, TicketStatusCode, TicketTypeCode } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { PrismaService } from '../../src/prisma/prisma.service';
import {
  addProjectMember,
  authHeader,
  cleanupTestData,
  createRefs,
  createTestProject,
  createTestUser,
  getTicketStatusId,
  getTicketTypeId,
  issueTestToken,
  uniqueSuffix,
  TestDataRefs,
} from './utils/fixtures';
import { createIntegrationTestApp } from './utils/test-app';

// Real HTTP + real Postgres coverage for the qse ticket permission matrix
// (modify/delete scope = 'ticket_type_safety') combined with the chantier
// membership check in ProjectHubAccessService.assertCanView — the 403s here
// come from a real request hitting the real guard/service chain, not a mock.
describe('Tickets lifecycle + chantier-scoped RBAC (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let refs: TestDataRefs;

  const suffix = uniqueSuffix();
  let qseToken: string;
  let projectAId: string; // qse is a member
  let projectBId: string; // qse is NOT a member
  let safetyTicketTypeId: string;

  beforeAll(async () => {
    const ctx = await createIntegrationTestApp();
    app = ctx.app;
    prisma = ctx.prisma;
    refs = createRefs();

    const qseUser = await createTestUser(prisma, {
      role: RoleCode.qse,
      email: `qse-${suffix}@it.test`,
      password: 'Password1234!',
    });
    refs.userIds.push(qseUser.id);
    qseToken = issueTestToken(app, {
      id: qseUser.id,
      email: qseUser.email,
      role: RoleCode.qse,
    });

    const projectA = await createTestProject(prisma, {
      code: `IT-A-${suffix}`,
      name: `Chantier A ${suffix}`,
    });
    refs.projectIds.push(projectA.id);
    projectAId = projectA.id;
    await addProjectMember(prisma, projectAId, qseUser.id, 'QSE');

    const projectB = await createTestProject(prisma, {
      code: `IT-B-${suffix}`,
      name: `Chantier B ${suffix}`,
    });
    refs.projectIds.push(projectB.id);
    projectBId = projectB.id;
    // qse is deliberately NOT added as a member of project B.

    safetyTicketTypeId = await getTicketTypeId(prisma, TicketTypeCode.SAFETY);
  });

  afterAll(async () => {
    await cleanupTestData(prisma, refs);
    await app.close();
  });

  let ticketId: string;

  it('POST /tickets creates a ticket in the qse actor own chantier', async () => {
    const response = await request(app.getHttpServer() as App)
      .post('/tickets')
      .set(...authHeader(qseToken))
      .send({
        projectId: projectAId,
        ticketTypeId: safetyTicketTypeId,
        title: `Garde-corps manquant ${suffix}`,
        description: 'Trémie non protégée, risque de chute.',
      })
      .expect(201);

    expect(response.body.id).toBeDefined();
    expect(response.body.ticket_number).toMatch(/^TKT-\d{4}-\d{4}$/);
    expect(response.body.status.code).toBe(TicketStatusCode.NEW);
    ticketId = response.body.id as string;
  });

  it('GET /tickets/:id reads the ticket back', async () => {
    const response = await request(app.getHttpServer() as App)
      .get(`/tickets/${ticketId}`)
      .set(...authHeader(qseToken))
      .expect(200);

    expect(response.body.id).toBe(ticketId);
    expect(response.body.title).toContain(suffix);
  });

  it('PATCH /tickets/:id updates the ticket (SAFETY type => ticket_type_safety scope allows it)', async () => {
    const response = await request(app.getHttpServer() as App)
      .patch(`/tickets/${ticketId}`)
      .set(...authHeader(qseToken))
      .send({ title: `Garde-corps installé ${suffix}` })
      .expect(200);

    expect(response.body.title).toBe(`Garde-corps installé ${suffix}`);
  });

  it('DELETE /tickets/:id removes the ticket', async () => {
    await request(app.getHttpServer() as App)
      .delete(`/tickets/${ticketId}`)
      .set(...authHeader(qseToken))
      .expect(200);

    await request(app.getHttpServer() as App)
      .get(`/tickets/${ticketId}`)
      .set(...authHeader(qseToken))
      .expect(404);
  });

  describe('a ticket in a chantier the qse actor is not a member of', () => {
    let outsideTicketId: string;

    beforeAll(async () => {
      const statusId = await getTicketStatusId(prisma, TicketStatusCode.NEW);
      const qseUserId = (
        await prisma.user.findFirstOrThrow({
          where: { email: `qse-${suffix}@it.test` },
        })
      ).id;

      const ticket = await prisma.ticket.create({
        data: {
          ticket_number: `TKT-IT-OUT-${suffix}`,
          project_id: projectBId,
          ticket_type_id: safetyTicketTypeId,
          status_id: statusId,
          title: `Ticket hors chantier ${suffix}`,
          created_by: qseUserId,
        },
      });
      outsideTicketId = ticket.id;
    });

    it('GET returns a real 403, not a mock', async () => {
      await request(app.getHttpServer() as App)
        .get(`/tickets/${outsideTicketId}`)
        .set(...authHeader(qseToken))
        .expect(403);
    });

    it('PATCH returns a real 403', async () => {
      await request(app.getHttpServer() as App)
        .patch(`/tickets/${outsideTicketId}`)
        .set(...authHeader(qseToken))
        .send({ title: 'Tentative de modification hors chantier' })
        .expect(403);
    });

    it('DELETE returns a real 403', async () => {
      await request(app.getHttpServer() as App)
        .delete(`/tickets/${outsideTicketId}`)
        .set(...authHeader(qseToken))
        .expect(403);
    });
  });
});
