import { INestApplication } from '@nestjs/common';
import { KnowledgeCategoryCode, RoleCode } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { PrismaService } from '../../src/prisma/prisma.service';
import {
  authHeader,
  cleanupTestData,
  createRefs,
  createTestProject,
  createTestTicket,
  createTestUser,
  getKnowledgeCategoryId,
  issueTestToken,
  uniqueSuffix,
  TestDataRefs,
} from './utils/fixtures';
import { createIntegrationTestApp } from './utils/test-app';

// KNOWLEDGE_MANAGER_ROLES gate on article creation, and the ticket -> article
// trace-back (source_ticket_id/source_ticket_reference), both through real
// HTTP + Postgres.
describe('Knowledge base — manager RBAC and ticket linking (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let refs: TestDataRefs;

  const suffix = uniqueSuffix();
  let qseToken: string;
  let qseUserId: string;
  let observateurToken: string;
  let categoryId: string;
  let projectId: string;

  beforeAll(async () => {
    const ctx = await createIntegrationTestApp();
    app = ctx.app;
    prisma = ctx.prisma;
    refs = createRefs();

    const qseUser = await createTestUser(prisma, {
      role: RoleCode.qse,
      email: `kb-qse-${suffix}@it.test`,
      password: 'Password1234!',
    });
    refs.userIds.push(qseUser.id);
    qseUserId = qseUser.id;
    qseToken = issueTestToken(app, {
      id: qseUser.id,
      email: qseUser.email,
      role: RoleCode.qse,
    });

    const observateurUser = await createTestUser(prisma, {
      role: RoleCode.observateur,
      email: `kb-obs-${suffix}@it.test`,
      password: 'Password1234!',
    });
    refs.userIds.push(observateurUser.id);
    observateurToken = issueTestToken(app, {
      id: observateurUser.id,
      email: observateurUser.email,
      role: RoleCode.observateur,
    });

    categoryId = await getKnowledgeCategoryId(
      prisma,
      KnowledgeCategoryCode.PROCEDURE,
    );

    const project = await createTestProject(prisma, {
      code: `IT-KB-${suffix}`,
      name: `Chantier KB ${suffix}`,
    });
    refs.projectIds.push(project.id);
    projectId = project.id;
  });

  afterAll(async () => {
    await cleanupTestData(prisma, refs);
    await app.close();
  });

  it('a KNOWLEDGE_MANAGER role (qse) can create an article', async () => {
    const response = await request(app.getHttpServer() as App)
      .post('/knowledge/articles')
      .set(...authHeader(qseToken))
      .send({
        categoryId,
        title: `Procédure béton ${suffix}`,
        content: 'Contenu de la procédure.',
      })
      .expect(201);

    expect(response.body.id).toBeDefined();
    refs.knowledgeArticleIds.push(response.body.id as string);
  });

  it('a non-manager role (observateur) gets a real 403 creating an article', async () => {
    await request(app.getHttpServer() as App)
      .post('/knowledge/articles')
      .set(...authHeader(observateurToken))
      .send({
        categoryId,
        title: 'Procédure interdite',
        content: 'Ne devrait jamais être créée.',
      })
      .expect(403);
  });

  it('the ticket -> article link is retrievable end to end', async () => {
    const ticket = await createTestTicket(prisma, {
      projectId,
      createdBy: qseUserId,
      title: `Incident nécessitant une fiche ${suffix}`,
    });

    const createResponse = await request(app.getHttpServer() as App)
      .post('/knowledge/articles')
      .set(...authHeader(qseToken))
      .send({
        categoryId,
        title: `Fiche issue du ticket ${suffix}`,
        content: 'Rédigée à partir du ticket source.',
        sourceTicketId: ticket.id,
      })
      .expect(201);

    expect(createResponse.body.source_ticket_id).toBe(ticket.id);
    expect(createResponse.body.source_ticket_reference).toBe(
      ticket.ticket_number,
    );

    const articleId = createResponse.body.id as string;
    refs.knowledgeArticleIds.push(articleId);

    // Re-fetched from Postgres, not just the create response — proves the
    // denormalized reference was actually persisted.
    const getResponse = await request(app.getHttpServer() as App)
      .get(`/knowledge/articles/${articleId}`)
      .set(...authHeader(qseToken))
      .expect(200);

    expect(getResponse.body.source_ticket_id).toBe(ticket.id);
    expect(getResponse.body.source_ticket_reference).toBe(ticket.ticket_number);
  });
});
