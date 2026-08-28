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

// The 3 global-search endpoints (GET /tickets/search, /projects/search,
// /knowledge/articles/search) against real data — checking that RBAC scoping
// (chantier membership for tickets/projects, visible_roles for knowledge)
// is enforced by the real service, not filtered client-side.
describe('Global search endpoints — RBAC scoping (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let refs: TestDataRefs;

  const suffix = uniqueSuffix();
  const token = `Recherche-${suffix}`;

  let qseToken: string;
  let sousTraitantToken: string;
  let observateurToken: string;
  let adminToken: string;

  let projectAId: string; // qse member
  let projectBId: string; // qse NOT a member

  beforeAll(async () => {
    const ctx = await createIntegrationTestApp();
    app = ctx.app;
    prisma = ctx.prisma;
    refs = createRefs();

    const qseUser = await createTestUser(prisma, {
      role: RoleCode.qse,
      email: `search-qse-${suffix}@it.test`,
      password: 'Password1234!',
    });
    refs.userIds.push(qseUser.id);
    qseToken = issueTestToken(app, {
      id: qseUser.id,
      email: qseUser.email,
      role: RoleCode.qse,
    });

    const sousTraitantUser = await createTestUser(prisma, {
      role: RoleCode.sous_traitant,
      email: `search-st-${suffix}@it.test`,
      password: 'Password1234!',
    });
    refs.userIds.push(sousTraitantUser.id);
    sousTraitantToken = issueTestToken(app, {
      id: sousTraitantUser.id,
      email: sousTraitantUser.email,
      role: RoleCode.sous_traitant,
    });

    // Non-manager role (KNOWLEDGE_MANAGER_ROLES = admin/conducteur_travaux/moe/qse)
    // — needed because qse is itself a knowledge manager and would see every
    // article regardless of visible_roles, which would make the "restricted"
    // half of the knowledge-search assertion meaningless.
    const observateurUser = await createTestUser(prisma, {
      role: RoleCode.observateur,
      email: `search-obs-${suffix}@it.test`,
      password: 'Password1234!',
    });
    refs.userIds.push(observateurUser.id);
    observateurToken = issueTestToken(app, {
      id: observateurUser.id,
      email: observateurUser.email,
      role: RoleCode.observateur,
    });

    const adminUser = await createTestUser(prisma, {
      role: RoleCode.admin,
      email: `search-admin-${suffix}@it.test`,
      password: 'Password1234!',
    });
    refs.userIds.push(adminUser.id);
    adminToken = issueTestToken(app, {
      id: adminUser.id,
      email: adminUser.email,
      role: RoleCode.admin,
    });

    const projectA = await createTestProject(prisma, {
      code: `IT-SRCH-A-${suffix}`,
      name: `${token} Chantier A`,
    });
    refs.projectIds.push(projectA.id);
    projectAId = projectA.id;
    await addProjectMember(prisma, projectAId, qseUser.id, 'QSE');

    const projectB = await createTestProject(prisma, {
      code: `IT-SRCH-B-${suffix}`,
      name: `${token} Chantier B`,
    });
    refs.projectIds.push(projectB.id);
    projectBId = projectB.id;
    // qse is deliberately NOT a member of project B.

    const ticketTypeId = await getTicketTypeId(prisma, TicketTypeCode.RFI);
    const statusId = await getTicketStatusId(prisma, TicketStatusCode.NEW);

    await prisma.ticket.create({
      data: {
        ticket_number: `TKT-IT-SRCH-A-${suffix}`,
        project_id: projectAId,
        ticket_type_id: ticketTypeId,
        status_id: statusId,
        title: `${token} ticket dans chantier A`,
        created_by: qseUser.id,
      },
    });
    await prisma.ticket.create({
      data: {
        ticket_number: `TKT-IT-SRCH-B-${suffix}`,
        project_id: projectBId,
        ticket_type_id: ticketTypeId,
        status_id: statusId,
        title: `${token} ticket dans chantier B`,
        created_by: qseUser.id,
      },
    });

    const procedureCategory = await prisma.knowledgeCategory.findFirstOrThrow({
      where: { code: 'PROCEDURE' },
    });

    const observateurArticle = await prisma.knowledgeArticle.create({
      data: {
        category_id: procedureCategory.id,
        title: `${token} article réservé observateur`,
        content: 'Contenu visible uniquement par le rôle observateur.',
        visible_roles: [RoleCode.observateur],
        created_by: qseUser.id,
      },
    });
    refs.knowledgeArticleIds.push(observateurArticle.id);

    const sousTraitantArticle = await prisma.knowledgeArticle.create({
      data: {
        category_id: procedureCategory.id,
        title: `${token} article réservé sous-traitant`,
        content: 'Contenu visible uniquement par le rôle sous-traitant.',
        visible_roles: [RoleCode.sous_traitant],
        created_by: qseUser.id,
      },
    });
    refs.knowledgeArticleIds.push(sousTraitantArticle.id);
  });

  afterAll(async () => {
    await cleanupTestData(prisma, refs);
    await app.close();
  });

  describe('GET /tickets/search', () => {
    it('scopes results to the chantiers the qse actor is a member of', async () => {
      const response = await request(app.getHttpServer() as App)
        .get('/tickets/search')
        .query({ q: token })
        .set(...authHeader(qseToken))
        .expect(200);

      const titles = response.body.map((t: { title: string }) => t.title);
      expect(titles).toContain(`${token} ticket dans chantier A`);
      expect(titles).not.toContain(`${token} ticket dans chantier B`);
    });

    it('returns tickets from every chantier for a broad-view role (admin)', async () => {
      const response = await request(app.getHttpServer() as App)
        .get('/tickets/search')
        .query({ q: token })
        .set(...authHeader(adminToken))
        .expect(200);

      const titles = response.body.map((t: { title: string }) => t.title);
      expect(titles).toContain(`${token} ticket dans chantier A`);
      expect(titles).toContain(`${token} ticket dans chantier B`);
    });
  });

  describe('GET /projects/search', () => {
    it('only returns chantiers the qse actor is a member of', async () => {
      const response = await request(app.getHttpServer() as App)
        .get('/projects/search')
        .query({ q: token })
        .set(...authHeader(qseToken))
        .expect(200);

      const names = response.body.map((p: { name: string }) => p.name);
      expect(names).toContain(`${token} Chantier A`);
      expect(names).not.toContain(`${token} Chantier B`);
    });
  });

  describe('GET /knowledge/articles/search', () => {
    it('only returns articles visible to the actor role', async () => {
      const obsResults = await request(app.getHttpServer() as App)
        .get('/knowledge/articles/search')
        .query({ q: token })
        .set(...authHeader(observateurToken))
        .expect(200);

      const obsTitles = obsResults.body.map((a: { title: string }) => a.title);
      expect(obsTitles).toContain(`${token} article réservé observateur`);
      expect(obsTitles).not.toContain(`${token} article réservé sous-traitant`);

      const stResults = await request(app.getHttpServer() as App)
        .get('/knowledge/articles/search')
        .query({ q: token })
        .set(...authHeader(sousTraitantToken))
        .expect(200);

      const stTitles = stResults.body.map((a: { title: string }) => a.title);
      expect(stTitles).toContain(`${token} article réservé sous-traitant`);
      expect(stTitles).not.toContain(`${token} article réservé observateur`);
    });
  });
});
