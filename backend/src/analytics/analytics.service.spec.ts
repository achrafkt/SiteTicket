import { PrismaClient, RoleCode } from '@prisma/client';
import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { PrismaService } from '../prisma/prisma.service';
import {
  ProjectHubAccessService,
  ProjectHubActor,
} from '../project-hub/project-hub-access.service';
import { AnalyticsService } from './analytics.service';
import { AnalyticsQueryDto } from './dto/analytics-query.dto';

function project(id: string, name: string, code: string) {
  // budget_planned/expenses are only read when buildBudgetByProject() runs a
  // second project.findMany() query, but a single mockResolvedValue() (not
  // Once) backs both calls in most tests, so these defaults keep that shared
  // path safe even when the test isn't specifically about budgets.
  return { id, name, code, budget_planned: null, expenses: [] };
}

function ticket(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ticket-default',
    priority: 'medium',
    created_at: new Date('2026-01-01T00:00:00Z'),
    resolved_at: null,
    closed_at: null,
    due_date: null,
    project_id: 'proj-1',
    cost_impact_amount: null,
    schedule_impact_days: null,
    status: { code: 'OPEN', name: 'Ouvert', sort_order: 1, is_terminal: false },
    ticket_type: { code: 'TYPE_A', name: 'Type A' },
    assigned_to_user: null,
    ...overrides,
  };
}

describe('AnalyticsService', () => {
  let prisma: DeepMockProxy<PrismaClient>;
  let access: jest.Mocked<ProjectHubAccessService>;
  let service: AnalyticsService;

  const actor: ProjectHubActor = { id: 'user-1', role: RoleCode.chef_chantier };

  beforeEach(() => {
    prisma = mockDeep<PrismaClient>();
    access = {
      assertCanView: jest.fn(),
      assertCanManageInfo: jest.fn(),
      assertCanManageField: jest.fn(),
      assertCanManageBudget: jest.fn(),
      canSeeBudget: jest.fn(),
      visibleProjectIdsFilter: jest.fn(),
    } as unknown as jest.Mocked<ProjectHubAccessService>;

    service = new AnalyticsService(
      prisma as unknown as PrismaService,
      access,
    );

    access.visibleProjectIdsFilter.mockResolvedValue(undefined as never);
    access.canSeeBudget.mockReturnValue(false);
    prisma.project.findMany.mockResolvedValue([] as never);
    prisma.ticket.findMany.mockResolvedValue([] as never);
  });

  describe('scoping and filters', () => {
    it('checks chantier access when a projectId is given', async () => {
      access.assertCanView.mockResolvedValue(undefined);

      await service.getTicketAnalytics({ projectId: 'proj-1' }, actor);

      expect(access.assertCanView).toHaveBeenCalledWith('proj-1', actor);
    });

    it('propagates the Forbidden error and never queries tickets when access is denied', async () => {
      access.assertCanView.mockRejectedValue(new Error('forbidden'));

      await expect(
        service.getTicketAnalytics({ projectId: 'proj-1' }, actor),
      ).rejects.toThrow('forbidden');

      expect(prisma.ticket.findMany).not.toHaveBeenCalled();
    });

    it('does not check chantier access when no projectId is given', async () => {
      await service.getTicketAnalytics({}, actor);

      expect(access.assertCanView).not.toHaveBeenCalled();
    });

    it('scopes tickets to the explicit projectId when given, ignoring visible-project ids', async () => {
      access.assertCanView.mockResolvedValue(undefined);
      prisma.project.findMany.mockResolvedValue([
        project('proj-1', 'Chantier A', 'CA'),
      ] as never);

      await service.getTicketAnalytics({ projectId: 'proj-1' }, actor);

      const call = prisma.ticket.findMany.mock.calls[0][0] as {
        where: { project_id: unknown };
      };
      expect(call.where.project_id).toBe('proj-1');
    });

    it('scopes tickets to the visible project ids when no projectId is given', async () => {
      prisma.project.findMany.mockResolvedValue([
        project('proj-1', 'Chantier A', 'CA'),
        project('proj-2', 'Chantier B', 'CB'),
      ] as never);

      await service.getTicketAnalytics({}, actor);

      const call = prisma.ticket.findMany.mock.calls[0][0] as {
        where: { project_id: unknown };
      };
      expect(call.where.project_id).toEqual({ in: ['proj-1', 'proj-2'] });
    });

    it('adds a ticket_type_id filter when ticketTypeId is given', async () => {
      await service.getTicketAnalytics({ ticketTypeId: 'type-1' }, actor);

      const call = prisma.ticket.findMany.mock.calls[0][0] as {
        where: { ticket_type_id?: unknown };
      };
      expect(call.where.ticket_type_id).toBe('type-1');
    });

    it('does not add a ticket_type_id filter when ticketTypeId is omitted', async () => {
      await service.getTicketAnalytics({}, actor);

      const call = prisma.ticket.findMany.mock.calls[0][0] as {
        where: { ticket_type_id?: unknown };
      };
      expect(call.where.ticket_type_id).toBeUndefined();
    });
  });

  describe('budget visibility', () => {
    it('returns null budget/impact and skips the budget query when the role cannot see budget', async () => {
      access.canSeeBudget.mockReturnValue(false);
      prisma.project.findMany.mockResolvedValue([
        project('proj-1', 'Chantier A', 'CA'),
      ] as never);

      const result = await service.getTicketAnalytics({}, actor);

      expect(result.budgetByProject).toBeNull();
      expect(result.impactByProject).toBeNull();
      // Only the visible-projects lookup, no second (budget) query.
      expect(prisma.project.findMany).toHaveBeenCalledTimes(1);
    });

    it('returns [] budget when the role can see budget but there are no visible projects', async () => {
      access.canSeeBudget.mockReturnValue(true);
      prisma.project.findMany.mockResolvedValue([] as never);

      const result = await service.getTicketAnalytics({}, actor);

      expect(result.budgetByProject).toEqual([]);
      // No second query since projectIds is empty.
      expect(prisma.project.findMany).toHaveBeenCalledTimes(1);
    });

    it('computes budget totals with planned/variance null when budget_planned is null', async () => {
      access.canSeeBudget.mockReturnValue(true);
      prisma.project.findMany
        .mockResolvedValueOnce([
          project('proj-1', 'Chantier A', 'CA'),
          project('proj-2', 'Chantier B', 'CB'),
        ] as never)
        .mockResolvedValueOnce([
          {
            id: 'proj-1',
            name: 'Chantier A',
            budget_planned: 1000,
            expenses: [{ amount: 200 }, { amount: 100 }],
          },
          {
            id: 'proj-2',
            name: 'Chantier B',
            budget_planned: null,
            expenses: [],
          },
        ] as never);

      const result = await service.getTicketAnalytics({}, actor);

      expect(result.budgetByProject).toEqual([
        {
          projectId: 'proj-1',
          projectName: 'Chantier A',
          planned: 1000,
          spent: 300,
          variance: 700,
        },
        {
          projectId: 'proj-2',
          projectName: 'Chantier B',
          planned: null,
          spent: 0,
          variance: null,
        },
      ]);
    });

    it('scopes the budget query to a single project when projectId is given', async () => {
      access.assertCanView.mockResolvedValue(undefined);
      access.canSeeBudget.mockReturnValue(true);
      prisma.project.findMany
        .mockResolvedValueOnce([project('proj-1', 'Chantier A', 'CA')] as never)
        .mockResolvedValueOnce([] as never);

      await service.getTicketAnalytics({ projectId: 'proj-1' }, actor);

      const budgetCall = prisma.project.findMany.mock.calls[1][0] as {
        where: { id: { in: string[] } };
      };
      expect(budgetCall.where.id.in).toEqual(['proj-1']);
    });
  });

  describe('full analytics aggregation', () => {
    const u1 = { id: 'u1', first_name: 'Jean', last_name: 'Dupont' };
    const u2 = { id: 'u2', first_name: 'Marie', last_name: 'Curie' };

    const OPEN = { code: 'OPEN', name: 'Ouvert', sort_order: 1, is_terminal: false };
    const RESOLVED = {
      code: 'RESOLVED',
      name: 'Résolu',
      sort_order: 2,
      is_terminal: true,
    };
    const TYPE_A = { code: 'TYPE_A', name: 'Type A' };
    const TYPE_B = { code: 'TYPE_B', name: 'Type B' };

    function buildTickets() {
      return [
        ticket({
          id: 't1',
          project_id: 'proj-1',
          status: OPEN,
          priority: 'high',
          ticket_type: TYPE_A,
          assigned_to_user: u1,
          due_date: new Date('2000-01-01T00:00:00Z'), // overdue
          created_at: new Date('2026-01-01T00:00:00Z'),
        }),
        ticket({
          id: 't2',
          project_id: 'proj-1',
          status: RESOLVED,
          priority: 'low',
          ticket_type: TYPE_A,
          assigned_to_user: u1,
          created_at: new Date('2026-01-01T00:00:00Z'),
          resolved_at: new Date('2026-01-02T00:00:00Z'), // +24h
          cost_impact_amount: 100,
          schedule_impact_days: 2,
        }),
        ticket({
          id: 't3',
          project_id: 'proj-2',
          status: RESOLVED,
          priority: 'critical',
          ticket_type: TYPE_B,
          assigned_to_user: null,
          created_at: new Date('2026-01-02T00:00:00Z'),
          closed_at: new Date('2026-01-03T12:00:00Z'), // +36h
        }),
        ticket({
          id: 't4',
          project_id: 'proj-2',
          status: OPEN,
          priority: 'medium',
          ticket_type: TYPE_B,
          assigned_to_user: u2,
          due_date: new Date('2999-01-01T00:00:00Z'), // not overdue (future)
          created_at: new Date('2026-01-03T00:00:00Z'),
        }),
        ticket({
          id: 't5',
          project_id: 'proj-1',
          status: RESOLVED,
          priority: 'medium',
          ticket_type: TYPE_A,
          assigned_to_user: null,
          created_at: new Date('2026-01-02T00:00:00Z'),
          resolved_at: new Date('2026-01-01T00:00:00Z'), // negative duration, excluded from avg
        }),
      ];
    }

    beforeEach(() => {
      prisma.project.findMany.mockResolvedValue([
        project('proj-1', 'Chantier A', 'CA'),
        project('proj-2', 'Chantier B', 'CB'),
      ] as never);
      prisma.ticket.findMany.mockResolvedValue(buildTickets() as never);
      access.canSeeBudget.mockReturnValue(true);
    });

    it('computes kpis (total, open, resolutionRate, avgResolutionHours, overdue)', async () => {
      const result = await service.getTicketAnalytics({}, actor);

      expect(result.kpis).toEqual({
        total: 5,
        open: 2,
        resolutionRate: 60,
        avgResolutionHours: 30,
        overdue: 1,
      });
    });

    it('groups tickets by status, sorted by sort_order', async () => {
      const result = await service.getTicketAnalytics({}, actor);

      expect(result.byStatus).toEqual([
        { statusCode: 'OPEN', statusName: 'Ouvert', count: 2 },
        { statusCode: 'RESOLVED', statusName: 'Résolu', count: 3 },
      ]);
    });

    it('groups tickets by priority over the full fixed priority order', async () => {
      const result = await service.getTicketAnalytics({}, actor);

      expect(result.byPriority).toEqual([
        { priority: 'low', count: 1 },
        { priority: 'medium', count: 2 },
        { priority: 'high', count: 1 },
        { priority: 'critical', count: 1 },
      ]);
    });

    it('groups tickets by type, sorted descending by count', async () => {
      const result = await service.getTicketAnalytics({}, actor);

      expect(result.byType).toEqual([
        { typeCode: 'TYPE_A', typeName: 'Type A', count: 3 },
        { typeCode: 'TYPE_B', typeName: 'Type B', count: 2 },
      ]);
    });

    it('computes average resolution time by type, excluding negative durations', async () => {
      const result = await service.getTicketAnalytics({}, actor);

      expect(result.avgResolutionByType).toEqual([
        { typeCode: 'TYPE_B', typeName: 'Type B', avgHours: 36 },
        { typeCode: 'TYPE_A', typeName: 'Type A', avgHours: 24 },
      ]);
    });

    it('groups tickets by assignee, including an "unassigned" bucket', async () => {
      const result = await service.getTicketAnalytics({}, actor);

      expect(result.byAssignee).toEqual([
        { personId: 'u1', name: 'Jean Dupont', count: 2 },
        { personId: null, name: 'Non assigné', count: 2 },
        { personId: 'u2', name: 'Marie Curie', count: 1 },
      ]);
    });

    it('groups tickets by project, omitting visible projects with no tickets', async () => {
      const result = await service.getTicketAnalytics({}, actor);

      expect(result.byProject).toEqual([
        { projectId: 'proj-1', projectName: 'Chantier A', open: 1, resolved: 2 },
        { projectId: 'proj-2', projectName: 'Chantier B', open: 1, resolved: 1 },
      ]);
    });

    it('computes cost/schedule impact by project when budget is visible, omitting zero-impact projects', async () => {
      const result = await service.getTicketAnalytics({}, actor);

      expect(result.impactByProject).toEqual([
        {
          projectId: 'proj-1',
          projectName: 'Chantier A',
          costImpactTotal: 100,
          scheduleImpactDaysTotal: 2,
        },
      ]);
    });

    it('caps byAssignee to the top 8 plus an "Autres" bucket beyond that', async () => {
      const manyAssignees = Array.from({ length: 9 }, (_, i) =>
        ticket({
          id: `assignee-ticket-${i}`,
          assigned_to_user: {
            id: `user-${i}`,
            first_name: `Prenom${i}`,
            last_name: `Nom${i}`,
          },
        }),
      );
      prisma.ticket.findMany.mockResolvedValue(manyAssignees as never);

      const result = await service.getTicketAnalytics({}, actor);

      expect(result.byAssignee).toHaveLength(9);
      expect(result.byAssignee[8]).toEqual({
        personId: null,
        name: 'Autres',
        count: 1,
      });
    });
  });

  describe('date range handling', () => {
    it('filters kpis to the requested period while overdue stays independent of it', async () => {
      const tickets = [
        ticket({
          id: 'in-range',
          created_at: new Date('2026-02-15T00:00:00Z'),
          due_date: new Date('2000-01-01T00:00:00Z'),
        }),
        ticket({
          id: 'out-of-range',
          created_at: new Date('2026-05-01T00:00:00Z'),
          due_date: new Date('2000-01-01T00:00:00Z'),
        }),
      ];
      prisma.ticket.findMany.mockResolvedValue(tickets as never);

      const result = await service.getTicketAnalytics(
        { from: '2026-02-01', to: '2026-02-28' } as AnalyticsQueryDto,
        actor,
      );

      expect(result.kpis.total).toBe(1);
      // Both tickets are overdue right now regardless of the selected period.
      expect(result.kpis.overdue).toBe(2);
    });

    it('defaults "from" to the earliest ticket creation date when omitted', async () => {
      const tickets = [
        ticket({ id: 't-early', created_at: new Date('2026-01-05T00:00:00Z') }),
        ticket({ id: 't-late', created_at: new Date('2026-03-01T00:00:00Z') }),
      ];
      prisma.ticket.findMany.mockResolvedValue(tickets as never);

      const result = await service.getTicketAnalytics({}, actor);

      // No explicit from/to => periodTickets is the full scoped set.
      expect(result.kpis.total).toBe(2);
    });

    it('falls back to a bucketed volumeOverTime entry when "from" is after "to"', async () => {
      const result = await service.getTicketAnalytics(
        { from: '2026-03-01', to: '2026-01-01' } as AnalyticsQueryDto,
        actor,
      );

      expect(result.volumeOverTime).toHaveLength(1);
      expect(result.volumeOverTime[0]).toEqual({
        bucket: '2026-03-01',
        created: 0,
        resolved: 0,
      });
    });

    it('buckets created/resolved counts weekly across the requested range', async () => {
      const tickets = [
        ticket({
          id: 'created-week1',
          created_at: new Date('2026-01-02T00:00:00Z'),
        }),
        ticket({
          id: 'created-week2',
          created_at: new Date('2026-01-10T00:00:00Z'),
        }),
        ticket({
          id: 'resolved-week1',
          status: {
            code: 'RESOLVED',
            name: 'Résolu',
            sort_order: 2,
            is_terminal: true,
          },
          created_at: new Date('2026-01-01T00:00:00Z'),
          resolved_at: new Date('2026-01-03T00:00:00Z'),
        }),
      ];
      prisma.ticket.findMany.mockResolvedValue(tickets as never);

      const result = await service.getTicketAnalytics(
        { from: '2026-01-01', to: '2026-01-15' } as AnalyticsQueryDto,
        actor,
      );

      const totalCreated = result.volumeOverTime.reduce(
        (sum, bucket) => sum + bucket.created,
        0,
      );
      const totalResolved = result.volumeOverTime.reduce(
        (sum, bucket) => sum + bucket.resolved,
        0,
      );
      // scoped (not period-filtered) tickets are used for the bucketing, and
      // all three fall within [from, to] by created_at.
      expect(totalCreated).toBe(3);
      expect(totalResolved).toBe(1);
      expect(result.volumeOverTime.length).toBeGreaterThanOrEqual(2);
    });
  });
});
