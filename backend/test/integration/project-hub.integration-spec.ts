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
  createTestUser,
  issueTestToken,
  uniqueSuffix,
  TestDataRefs,
} from './utils/fixtures';
import { createIntegrationTestApp } from './utils/test-app';

// Real HTTP against ProjectHubService — the budget-visibility split
// (PROJECT_HUB_BUDGET_VIEWER_ROLES vs BUDGET_MANAGER_ROLES) and the
// field-manager gate on tasks, checked against the actual response bodies
// the server sends, not the HTTP status alone.
describe('Project hub (tasks/expenses/budget) — RBAC (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let refs: TestDataRefs;

  const suffix = uniqueSuffix();
  const BUDGET_PLANNED = 100_000;

  let chefToken: string;
  let sousTraitantToken: string;
  let conducteurToken: string;
  let projectId: string;

  beforeAll(async () => {
    const ctx = await createIntegrationTestApp();
    app = ctx.app;
    prisma = ctx.prisma;
    refs = createRefs();

    const project = await createTestProject(prisma, {
      code: `IT-HUB-${suffix}`,
      name: `Chantier Hub ${suffix}`,
      budgetPlanned: BUDGET_PLANNED,
    });
    refs.projectIds.push(project.id);
    projectId = project.id;

    const chefUser = await createTestUser(prisma, {
      role: RoleCode.chef_chantier,
      email: `hub-chef-${suffix}@it.test`,
      password: 'Password1234!',
    });
    refs.userIds.push(chefUser.id);
    chefToken = issueTestToken(app, {
      id: chefUser.id,
      email: chefUser.email,
      role: RoleCode.chef_chantier,
    });
    await addProjectMember(prisma, projectId, chefUser.id, 'Chef de chantier');

    const sousTraitantUser = await createTestUser(prisma, {
      role: RoleCode.sous_traitant,
      email: `hub-st-${suffix}@it.test`,
      password: 'Password1234!',
    });
    refs.userIds.push(sousTraitantUser.id);
    sousTraitantToken = issueTestToken(app, {
      id: sousTraitantUser.id,
      email: sousTraitantUser.email,
      role: RoleCode.sous_traitant,
    });
    // Also a member — the point is to compare two *members* whose roles
    // differ, so the split is provably about PROJECT_HUB_BUDGET_VIEWER_ROLES
    // and not just chantier membership.
    await addProjectMember(prisma, projectId, sousTraitantUser.id, 'Sous-traitant');

    const conducteurUser = await createTestUser(prisma, {
      role: RoleCode.conducteur_travaux,
      email: `hub-cond-${suffix}@it.test`,
      password: 'Password1234!',
    });
    refs.userIds.push(conducteurUser.id);
    conducteurToken = issueTestToken(app, {
      id: conducteurUser.id,
      email: conducteurUser.email,
      role: RoleCode.conducteur_travaux,
    });
  });

  afterAll(async () => {
    await cleanupTestData(prisma, refs);
    await app.close();
  });

  describe('budget visibility on GET /project-hub/:id', () => {
    it('chef_chantier (budget viewer) sees real planned/spent/variance figures', async () => {
      const response = await request(app.getHttpServer() as App)
        .get(`/project-hub/${projectId}`)
        .set(...authHeader(chefToken))
        .expect(200);

      // budget_planned is a Prisma Decimal, serialized as a string over JSON;
      // budget_spent/budget_variance are computed server-side as plain numbers.
      expect(Number(response.body.budget_planned)).toBe(BUDGET_PLANNED);
      expect(response.body.budget_spent).toBe(0);
      expect(response.body.budget_variance).toBe(BUDGET_PLANNED);
    });

    it('sous_traitant (not a budget viewer) gets null figures, not a masked/omitted field', async () => {
      const response = await request(app.getHttpServer() as App)
        .get(`/project-hub/${projectId}`)
        .set(...authHeader(sousTraitantToken))
        .expect(200);

      expect(response.body.budget_planned).toBeNull();
      expect(response.body.budget_spent).toBeNull();
      expect(response.body.budget_variance).toBeNull();
    });
  });

  describe('task management (field-manager gate)', () => {
    let taskId: string;

    it('chef_chantier (field manager + member) can create a task', async () => {
      const response = await request(app.getHttpServer() as App)
        .post(`/project-hub/${projectId}/tasks`)
        .set(...authHeader(chefToken))
        .send({ title: `Tâche coffrage ${suffix}` })
        .expect(201);

      expect(response.body.title).toBe(`Tâche coffrage ${suffix}`);
      expect(response.body.status).toBe('todo');
      taskId = response.body.id as string;
    });

    it('chef_chantier can update the task it created', async () => {
      const response = await request(app.getHttpServer() as App)
        .patch(`/project-hub/${projectId}/tasks/${taskId}`)
        .set(...authHeader(chefToken))
        .send({ status: 'in_progress' })
        .expect(200);

      expect(response.body.status).toBe('in_progress');
    });

    it('sous_traitant (not a field manager) gets a real 403 creating a task', async () => {
      await request(app.getHttpServer() as App)
        .post(`/project-hub/${projectId}/tasks`)
        .set(...authHeader(sousTraitantToken))
        .send({ title: 'Tâche interdite' })
        .expect(403);
    });
  });

  describe('expense creation (budget-manager gate)', () => {
    const EXPENSE_AMOUNT = 15_000;

    it('conducteur_travaux (budget manager) can create an expense', async () => {
      const response = await request(app.getHttpServer() as App)
        .post(`/project-hub/${projectId}/expenses`)
        .set(...authHeader(conducteurToken))
        .send({ label: `Location matériel ${suffix}`, amount: EXPENSE_AMOUNT })
        .expect(201);

      expect(response.body.label).toBe(`Location matériel ${suffix}`);
      expect(Number(response.body.amount)).toBe(EXPENSE_AMOUNT);
    });

    it('the new expense is reflected in the budget figures a viewer sees', async () => {
      const response = await request(app.getHttpServer() as App)
        .get(`/project-hub/${projectId}`)
        .set(...authHeader(chefToken))
        .expect(200);

      expect(response.body.budget_spent).toBe(EXPENSE_AMOUNT);
      expect(response.body.budget_variance).toBe(BUDGET_PLANNED - EXPENSE_AMOUNT);
    });

    it('chef_chantier (budget viewer but not a budget manager) gets a real 403 creating an expense', async () => {
      await request(app.getHttpServer() as App)
        .post(`/project-hub/${projectId}/expenses`)
        .set(...authHeader(chefToken))
        .send({ label: 'Dépense interdite', amount: 1_000 })
        .expect(403);
    });
  });
});
