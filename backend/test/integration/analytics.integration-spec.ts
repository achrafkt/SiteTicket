import { INestApplication } from '@nestjs/common';
import { RoleCode } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { PrismaService } from '../../src/prisma/prisma.service';
import {
  addProjectMember,
  authHeader,
  cleanupTestData,
  createRefs,
  createTestProject,
  createTestTicket,
  createTestUser,
  issueTestToken,
  uniqueSuffix,
  TestDataRefs,
} from './utils/fixtures';
import { createIntegrationTestApp } from './utils/test-app';

// GET /analytics/tickets: the budget block must never reach the response for
// a role that can't see budget (server-side omission, not a frontend hide),
// and chantier scoping must actually filter the aggregates, not just the
// project list.
describe('GET /analytics/tickets — budget visibility and chantier scoping (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let refs: TestDataRefs;

  const suffix = uniqueSuffix();
  const BUDGET_PLANNED = 50_000;
  const EXPENSE_AMOUNT = 10_000;

  let adminToken: string;
  let sousTraitantToken: string;
  let chefToken: string;
  let chantierAId: string;
  let chantierBId: string;

  beforeAll(async () => {
    const ctx = await createIntegrationTestApp();
    app = ctx.app;
    prisma = ctx.prisma;
    refs = createRefs();

    const adminUser = await createTestUser(prisma, {
      role: RoleCode.admin,
      email: `an-admin-${suffix}@it.test`,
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
      email: `an-chef-${suffix}@it.test`,
      password: 'Password1234!',
    });
    refs.userIds.push(chefUser.id);
    chefToken = issueTestToken(app, {
      id: chefUser.id,
      email: chefUser.email,
      role: RoleCode.chef_chantier,
    });

    const sousTraitantUser = await createTestUser(prisma, {
      role: RoleCode.sous_traitant,
      email: `an-st-${suffix}@it.test`,
      password: 'Password1234!',
    });
    refs.userIds.push(sousTraitantUser.id);
    sousTraitantToken = issueTestToken(app, {
      id: sousTraitantUser.id,
      email: sousTraitantUser.email,
      role: RoleCode.sous_traitant,
    });

    const chantierA = await createTestProject(prisma, {
      code: `IT-AN-A-${suffix}`,
      name: `Chantier Analytics A ${suffix}`,
      budgetPlanned: BUDGET_PLANNED,
    });
    refs.projectIds.push(chantierA.id);
    chantierAId = chantierA.id;
    await addProjectMember(prisma, chantierAId, chefUser.id, 'Chef de chantier');
    await addProjectMember(prisma, chantierAId, sousTraitantUser.id, 'Sous-traitant');

    const chantierB = await createTestProject(prisma, {
      code: `IT-AN-B-${suffix}`,
      name: `Chantier Analytics B ${suffix}`,
      budgetPlanned: 999_999,
    });
    refs.projectIds.push(chantierB.id);
    chantierBId = chantierB.id;
    // Deliberately no member added — chef/sous-traitant must not see this
    // chantier's stats.

    await prisma.projectExpense.create({
      data: {
        project_id: chantierAId,
        label: `Dépense analytics ${suffix}`,
        amount: EXPENSE_AMOUNT,
        created_by: chefUser.id,
      },
    });

    await createTestTicket(prisma, {
      projectId: chantierAId,
      createdBy: chefUser.id,
      title: `Ticket analytics A1 ${suffix}`,
    });
    await createTestTicket(prisma, {
      projectId: chantierAId,
      createdBy: chefUser.id,
      title: `Ticket analytics A2 ${suffix}`,
    });
    await createTestTicket(prisma, {
      projectId: chantierBId,
      createdBy: chefUser.id,
      title: `Ticket analytics B1 ${suffix}`,
    });
  });

  afterAll(async () => {
    await cleanupTestData(prisma, refs);
    await app.close();
  });

  it('a broad-view role (admin) receives the budget block with real figures', async () => {
    const response = await request(app.getHttpServer() as App)
      .get('/analytics/tickets')
      .query({ projectId: chantierAId })
      .set(...authHeader(adminToken))
      .expect(200);

    expect(response.body.budgetByProject).not.toBeNull();
    const entry = response.body.budgetByProject.find(
      (b: { projectId: string }) => b.projectId === chantierAId,
    );
    expect(entry).toBeDefined();
    expect(entry.planned).toBe(BUDGET_PLANNED);
    expect(entry.spent).toBe(EXPENSE_AMOUNT);
    expect(entry.variance).toBe(BUDGET_PLANNED - EXPENSE_AMOUNT);
    expect(Array.isArray(response.body.impactByProject)).toBe(true);
  });

  it('a scoped, non-budget-viewer role (sous_traitant) never receives the budget block, not even masked', async () => {
    const response = await request(app.getHttpServer() as App)
      .get('/analytics/tickets')
      .query({ projectId: chantierAId })
      .set(...authHeader(sousTraitantToken))
      .expect(200);

    expect(response.body.budgetByProject).toBeNull();
    expect(response.body.impactByProject).toBeNull();
    // The rest of the payload is still real — this isn't just a stripped
    // error response.
    expect(response.body.kpis.total).toBeGreaterThan(0);
  });

  it('chantier scoping is real: chef_chantier only sees stats for chantiers they belong to', async () => {
    const response = await request(app.getHttpServer() as App)
      .get('/analytics/tickets')
      .set(...authHeader(chefToken))
      .expect(200);

    const visibleProjectIds = response.body.visibleProjects.map(
      (p: { id: string }) => p.id,
    );
    expect(visibleProjectIds).toContain(chantierAId);
    expect(visibleProjectIds).not.toContain(chantierBId);

    // Exactly the 2 chantier-A tickets, not the 3rd one seeded in chantier B.
    expect(response.body.kpis.total).toBe(2);
  });
});
