import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import {
  RoleCode,
  TicketTypeCode,
  TicketStatusCode,
  KnowledgeCategoryCode,
} from '@prisma/client';
import { PrismaService } from '../../../src/prisma/prisma.service';

// Unique per test run so parallel runs (or leftover data from a crashed
// previous run) never collide on unique constraints (email, project code).
export function uniqueSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function createTestUser(
  prisma: PrismaService,
  params: {
    role: RoleCode;
    email: string;
    password: string;
    firstName?: string;
    lastName?: string;
  },
) {
  const role = await prisma.role.findUniqueOrThrow({
    where: { code: params.role },
  });
  const password_hash = await bcrypt.hash(params.password, 10);

  return prisma.user.create({
    data: {
      role_id: role.id,
      first_name: params.firstName ?? 'Test',
      last_name: params.lastName ?? 'User',
      email: params.email,
      password_hash,
      is_active: true,
    },
  });
}

// A real signed JWT via the app's own JwtService — same secret/guards/claims
// as a real login, without spending attempts against the /auth/login rate
// limiter in suites that aren't testing login itself.
export function issueTestToken(
  app: INestApplication,
  user: { id: string; email: string; role: RoleCode },
): string {
  const jwtService = app.get(JwtService);
  return jwtService.sign({ sub: user.id, email: user.email, role: user.role });
}

export function authHeader(token: string): [string, string] {
  return ['Authorization', `Bearer ${token}`];
}

export async function createTestProject(
  prisma: PrismaService,
  params: { code: string; name: string; budgetPlanned?: number },
) {
  return prisma.project.create({
    data: {
      code: params.code,
      name: params.name,
      budget_planned: params.budgetPlanned,
    },
  });
}

export async function addProjectMember(
  prisma: PrismaService,
  projectId: string,
  userId: string,
  roleOnProject?: string,
) {
  return prisma.projectMember.create({
    data: {
      project_id: projectId,
      user_id: userId,
      role_on_project: roleOnProject,
    },
  });
}

export async function getTicketTypeId(
  prisma: PrismaService,
  code: TicketTypeCode,
) {
  const type = await prisma.ticketType.findUniqueOrThrow({ where: { code } });
  return type.id;
}

export async function getTicketStatusId(
  prisma: PrismaService,
  code: TicketStatusCode,
) {
  const status = await prisma.ticketStatus.findUniqueOrThrow({
    where: { code },
  });
  return status.id;
}

export async function getKnowledgeCategoryId(
  prisma: PrismaService,
  code: KnowledgeCategoryCode,
) {
  const category = await prisma.knowledgeCategory.findUniqueOrThrow({
    where: { code },
  });
  return category.id;
}

// Shared ticket fixture — direct Prisma insert (not through POST /tickets)
// for suites where the ticket is setup scaffolding rather than the thing
// under test. ticket_number defaults to a fresh unique value per call.
export async function createTestTicket(
  prisma: PrismaService,
  params: {
    projectId: string;
    createdBy: string;
    title: string;
    typeCode?: TicketTypeCode;
    statusCode?: TicketStatusCode;
    assignedTo?: string;
    costImpactAmount?: number;
    scheduleImpactDays?: number;
  },
) {
  const [typeId, statusId] = await Promise.all([
    getTicketTypeId(prisma, params.typeCode ?? TicketTypeCode.RFI),
    getTicketStatusId(prisma, params.statusCode ?? TicketStatusCode.NEW),
  ]);

  return prisma.ticket.create({
    data: {
      ticket_number: `TKT-IT-${uniqueSuffix()}`,
      project_id: params.projectId,
      ticket_type_id: typeId,
      status_id: statusId,
      title: params.title,
      created_by: params.createdBy,
      assigned_to: params.assignedTo,
      cost_impact_amount: params.costImpactAmount,
      schedule_impact_days: params.scheduleImpactDays,
    },
  });
}

export interface TestDataRefs {
  projectIds: string[];
  userIds: string[];
  knowledgeArticleIds: string[];
}

export function createRefs(): TestDataRefs {
  return { projectIds: [], userIds: [], knowledgeArticleIds: [] };
}

// FK-safe cleanup: tickets/tasks/expenses/members before their project,
// knowledge articles and projects before the users they reference. Ticket
// children (comments, tags, subtasks, attachments, status history) cascade
// off the ticket delete; ProjectTask/ProjectExpense do NOT cascade off the
// project delete, so they must be cleared explicitly or `project.deleteMany`
// fails on a foreign key constraint.
export async function cleanupTestData(
  prisma: PrismaService,
  refs: TestDataRefs,
) {
  if (refs.knowledgeArticleIds.length) {
    await prisma.knowledgeArticle.deleteMany({
      where: { id: { in: refs.knowledgeArticleIds } },
    });
  }

  for (const projectId of refs.projectIds) {
    await prisma.ticket.deleteMany({ where: { project_id: projectId } });
    await prisma.projectTask.deleteMany({ where: { project_id: projectId } });
    await prisma.projectExpense.deleteMany({
      where: { project_id: projectId },
    });
    await prisma.projectMember.deleteMany({ where: { project_id: projectId } });
  }

  if (refs.projectIds.length) {
    await prisma.project.deleteMany({ where: { id: { in: refs.projectIds } } });
  }

  if (refs.userIds.length) {
    await prisma.user.deleteMany({ where: { id: { in: refs.userIds } } });
  }
}
