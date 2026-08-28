import { NotFoundException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectHubAccessService, ProjectHubActor } from './project-hub-access.service';
import { ProjectHubReportService } from './project-hub-report.service';

// pdfkit does real layout/font work when driven for real, which is slow and
// irrelevant here — this suite only cares about *what* gets written to the
// document (branch coverage of the report builder), not PDF rendering.
let textCalls: string[];
jest.mock('pdfkit', () =>
  jest.fn().mockImplementation(() => {
    const doc: Record<string, jest.Mock> = {};
    const chain = () => doc;
    doc.fontSize = jest.fn(chain);
    doc.fillColor = jest.fn(chain);
    doc.moveDown = jest.fn(chain);
    doc.text = jest.fn((text: string) => {
      textCalls.push(text);
      return doc;
    });
    doc.end = jest.fn();
    return doc;
  }),
);

describe('ProjectHubReportService', () => {
  let prisma: DeepMockProxy<PrismaClient>;
  let access: jest.Mocked<ProjectHubAccessService>;
  let service: ProjectHubReportService;

  const actor: ProjectHubActor = { id: 'actor-1', role: 'conducteur_travaux' as never };

  const baseProject = {
    id: 'p1',
    name: 'Villa Zellige',
    code: 'MRK-001',
    address: 'Route de Fès',
    client_name: 'Karim Tazi',
    description: 'Villa avec patio',
    status: 'actif',
    progress_percent: 42,
    budget_planned: 1_000_000,
    start_date: new Date('2026-01-01'),
    end_date_planned: new Date('2026-06-01'),
    end_date_actual: null as Date | null,
    expenses: [{ amount: 200_000 }, { amount: 50_000 }],
    tasks: [
      { title: 'Coffrage', status: 'in_progress' },
      { title: 'Statut inconnu', status: 'other' },
    ],
  };

  beforeEach(() => {
    textCalls = [];
    prisma = mockDeep<PrismaClient>();
    access = {
      assertCanView: jest.fn(),
      canSeeBudget: jest.fn(),
    } as unknown as jest.Mocked<ProjectHubAccessService>;
    service = new ProjectHubReportService(prisma as unknown as PrismaService, access);
  });

  it('throws NotFound when the project does not exist', async () => {
    prisma.project.findUnique.mockResolvedValue(null as never);

    await expect(service.buildReport('missing', actor, 'user@example.com')).rejects.toThrow(
      NotFoundException,
    );
    expect(access.assertCanView).toHaveBeenCalledWith('missing', actor);
  });

  it('writes budget and blocking-ticket delay details when the actor can see the budget', async () => {
    access.canSeeBudget.mockReturnValue(true);
    prisma.project.findUnique.mockResolvedValue(baseProject as never);
    prisma.ticket.findMany.mockResolvedValue([
      { is_blocking: true, schedule_impact_days: 5, status: { is_terminal: false } },
      { is_blocking: false, schedule_impact_days: null, status: { is_terminal: true } },
    ] as never);

    const result = await service.buildReport('p1', actor, 'user@example.com');

    expect(result.filename).toBe('rapport-MRK-001.pdf');
    expect(textCalls.some((t) => t.includes('Budget prévisionnel'))).toBe(true);
    expect(textCalls.some((t) => t.includes('Écart'))).toBe(true);
    expect(textCalls.some((t) => t.includes('Retard cumulé lié aux tickets : 5 j'))).toBe(true);
    expect(textCalls.some((t) => t === 'Ouverts : 1')).toBe(true);
    expect(textCalls.some((t) => t === 'Fermés : 1')).toBe(true);
    expect(textCalls.some((t) => t === 'Bloquants : 1')).toBe(true);
    expect(textCalls.some((t) => t.includes('Coffrage'))).toBe(true);
    expect(textCalls.some((t) => t.includes('Statut inconnu — other'))).toBe(true);
  });

  it('omits budget details and reports "Dans les délais" when the actor cannot see the budget', async () => {
    access.canSeeBudget.mockReturnValue(false);
    prisma.project.findUnique.mockResolvedValue({
      ...baseProject,
      address: null,
      end_date_actual: new Date('2026-05-01'),
      tasks: [],
    } as never);
    prisma.ticket.findMany.mockResolvedValue([] as never);

    await service.buildReport('p1', actor, 'user@example.com');

    expect(textCalls.some((t) => t.includes('Budget prévisionnel'))).toBe(false);
    expect(textCalls.some((t) => t.includes('Retard cumulé'))).toBe(false);
    expect(textCalls.some((t) => t.includes('Dans les délais'))).toBe(true);
    expect(textCalls.some((t) => t === 'Aucune tâche.')).toBe(true);
  });

  it('reports a delay in days when the actual end date is after the planned one', async () => {
    access.canSeeBudget.mockReturnValue(false);
    prisma.project.findUnique.mockResolvedValue({
      ...baseProject,
      end_date_actual: new Date('2026-06-10'),
    } as never);
    prisma.ticket.findMany.mockResolvedValue([] as never);

    await service.buildReport('p1', actor, 'user@example.com');

    expect(textCalls.some((t) => t.includes('Retard de 9 j'))).toBe(true);
  });
});
