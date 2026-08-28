import { PrismaClient } from '@prisma/client';
import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { PrismaService } from './prisma.service';
import { PrismaSeedService } from './prisma-seed.service';

describe('PrismaSeedService', () => {
  let prisma: DeepMockProxy<PrismaClient>;
  const originalEnv = { ...process.env };

  beforeEach(() => {
    prisma = mockDeep<PrismaClient>();
    process.env = { ...originalEnv };
    delete process.env.SEED_DEMO_DATA;
    delete process.env.ADMIN_EMAIL;
    delete process.env.ADMIN_PASSWORD;
    delete process.env.DEMO_USER_PASSWORD;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  function makeService() {
    return new PrismaSeedService(prisma as unknown as PrismaService);
  }

  it('seeds core reference data and skips the demo dataset when SEED_DEMO_DATA is not set', async () => {
    prisma.role.findUnique.mockResolvedValue(null);

    const service = makeService();
    await service.onApplicationBootstrap();

    expect(prisma.role.upsert).toHaveBeenCalledTimes(8);
    expect(prisma.ticketType.upsert).toHaveBeenCalledTimes(7);
    expect(prisma.ticketStatus.upsert).toHaveBeenCalledTimes(7);
    expect(prisma.knowledgeCategory.upsert).toHaveBeenCalledTimes(6);
    expect(prisma.role.findUnique).toHaveBeenCalledWith({ where: { code: 'admin' } });
    expect(prisma.user.upsert).not.toHaveBeenCalled();
    expect(prisma.project.upsert).not.toHaveBeenCalled();
  });

  it('creates the admin user with a default password when the admin role exists', async () => {
    prisma.role.findUnique.mockResolvedValue({ id: 'role-admin' } as never);
    prisma.user.upsert.mockResolvedValue({ id: 'admin-id' } as never);

    const service = makeService();
    await service.onApplicationBootstrap();

    expect(prisma.user.upsert).toHaveBeenCalledTimes(1);
    const call = prisma.user.upsert.mock.calls[0][0] as {
      where: { email: string };
      create: { role_id: string; password_hash: string };
    };
    expect(call.where.email).toBe('admin@site-ticket.local');
    expect(call.create.role_id).toBe('role-admin');
    expect(call.create.password_hash).toEqual(expect.any(String));
  });

  it('seeds the full Marrakech demo dataset when SEED_DEMO_DATA=true', async () => {
    process.env.SEED_DEMO_DATA = 'true';
    process.env.ADMIN_EMAIL = 'admin@site-ticket.local';

    prisma.role.findUnique.mockImplementation(
      async ({ where }: any) => ({ id: `role-${where.code}`, code: where.code }) as never,
    );

    const upsertedUsers: Array<{ id: string; email: string }> = [];
    prisma.user.upsert.mockImplementation(async ({ where }: any) => {
      const record = { id: `user-${where.email}`, email: where.email };
      upsertedUsers.push(record);
      return record as never;
    });
    prisma.user.findMany.mockImplementation(async () => upsertedUsers as never);
    prisma.user.findUnique.mockImplementation(async ({ where }: any) =>
      (where.email === 'admin@site-ticket.local' ? { id: 'user-admin@site-ticket.local' } : null) as never,
    );

    const upsertedProjects: Array<{ id: string; code: string }> = [];
    prisma.project.upsert.mockImplementation(async ({ where }: any) => {
      const record = { id: `project-${where.code}`, code: where.code };
      upsertedProjects.push(record);
      return record as never;
    });
    prisma.project.findMany.mockImplementation(async () => upsertedProjects as never);

    prisma.projectMember.upsert.mockResolvedValue({} as never);
    prisma.projectTask.count.mockResolvedValue(0);
    prisma.projectTask.createMany.mockResolvedValue({ count: 0 } as never);
    prisma.projectExpense.count.mockResolvedValue(0);
    prisma.projectExpense.createMany.mockResolvedValue({ count: 0 } as never);

    const upsertedTicketTypes: Array<{ id: string; code: string }> = [];
    prisma.ticketType.upsert.mockImplementation(async ({ where }: any) => {
      const record = { id: `type-${where.code}`, code: where.code };
      upsertedTicketTypes.push(record);
      return record as never;
    });
    prisma.ticketType.findMany.mockImplementation(async () => upsertedTicketTypes as never);

    const upsertedTicketStatuses: Array<{ id: string; code: string }> = [];
    prisma.ticketStatus.upsert.mockImplementation(async ({ where }: any) => {
      const record = { id: `status-${where.code}`, code: where.code };
      upsertedTicketStatuses.push(record);
      return record as never;
    });
    prisma.ticketStatus.findMany.mockImplementation(async () => upsertedTicketStatuses as never);

    prisma.ticket.count.mockResolvedValue(0);
    let ticketCallCount = 0;
    prisma.ticket.create.mockImplementation(async () => {
      ticketCallCount += 1;
      return { id: `ticket-${ticketCallCount}` } as never;
    });
    prisma.ticketStatusHistory.createMany.mockResolvedValue({ count: 0 } as never);
    prisma.ticketComment.createMany.mockResolvedValue({ count: 0 } as never);

    const upsertedCategories: Array<{ id: string; code: string }> = [];
    prisma.knowledgeCategory.upsert.mockImplementation(async ({ where }: any) => {
      const record = { id: `category-${where.code}`, code: where.code };
      upsertedCategories.push(record);
      return record as never;
    });
    prisma.knowledgeCategory.findMany.mockImplementation(async () => upsertedCategories as never);
    prisma.knowledgeArticle.findFirst.mockResolvedValue(null);
    prisma.knowledgeArticle.create.mockResolvedValue({} as never);

    const service = makeService();
    await service.onApplicationBootstrap();

    expect(prisma.user.upsert.mock.calls.length).toBeGreaterThan(20);
    expect(prisma.project.upsert).toHaveBeenCalledTimes(upsertedProjects.length);
    expect(prisma.projectMember.upsert).toHaveBeenCalled();
    expect(prisma.projectTask.createMany).toHaveBeenCalled();
    expect(prisma.projectExpense.createMany).toHaveBeenCalled();
    expect(prisma.ticket.create).toHaveBeenCalled();
    expect(prisma.ticketStatusHistory.createMany).toHaveBeenCalled();
    expect(prisma.ticketComment.createMany).toHaveBeenCalled();
    expect(prisma.knowledgeArticle.create).toHaveBeenCalled();
  });

  it('skips the Marrakech ticket batch when tickets already exist and skips articles without an admin user', async () => {
    process.env.SEED_DEMO_DATA = 'true';

    prisma.role.findUnique.mockResolvedValue(null);
    prisma.user.upsert.mockResolvedValue({ id: 'user-x', email: 'x' } as never);
    prisma.user.findMany.mockResolvedValue([] as never);
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.project.upsert.mockResolvedValue({ id: 'p1', code: 'MRK-001' } as never);
    prisma.project.findMany.mockResolvedValue([] as never);
    prisma.ticket.count.mockResolvedValue(5);

    const service = makeService();
    await service.onApplicationBootstrap();

    expect(prisma.ticket.create).not.toHaveBeenCalled();
    expect(prisma.knowledgeArticle.create).not.toHaveBeenCalled();
  });
});
