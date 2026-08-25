import { RoleCode } from '@prisma/client';
import type { Response } from 'express';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { ProjectHubController } from './project-hub.controller';
import { ProjectHubService } from './project-hub.service';
import { ProjectHubReportService } from './project-hub-report.service';

// Thin delegation layer: every handler forwards to ProjectHubService with a
// ProjectHubActor built from the authenticated user. These tests verify the
// wiring, not any business/permission logic (covered elsewhere).
describe('ProjectHubController', () => {
  let service: jest.Mocked<ProjectHubService>;
  let reportService: jest.Mocked<ProjectHubReportService>;
  let controller: ProjectHubController;

  const user: AuthenticatedUser = {
    sub: 'user-1',
    email: 'user@example.com',
    role: RoleCode.conducteur_travaux,
  };
  const expectedActor = { id: 'user-1', role: RoleCode.conducteur_travaux };

  beforeEach(() => {
    service = {
      findAll: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateProgress: jest.fn(),
      listTasks: jest.fn(),
      createTask: jest.fn(),
      updateTask: jest.fn(),
      removeTask: jest.fn(),
      getActivityLog: jest.fn(),
      listExpenses: jest.fn(),
      createExpense: jest.fn(),
      removeExpense: jest.fn(),
    } as unknown as jest.Mocked<ProjectHubService>;

    reportService = {
      buildReport: jest.fn(),
    } as unknown as jest.Mocked<ProjectHubReportService>;

    controller = new ProjectHubController(service, reportService);
  });

  it('findAll delegates to the service with the built actor', async () => {
    service.findAll.mockResolvedValue(['project'] as never);

    const result = await controller.findAll(user);

    expect(service.findAll).toHaveBeenCalledWith(expectedActor);
    expect(result).toEqual(['project']);
  });

  it('findOne delegates with the project id and actor', async () => {
    service.findOne.mockResolvedValue({ id: 'project-1' } as never);

    const result = await controller.findOne('project-1', user);

    expect(service.findOne).toHaveBeenCalledWith('project-1', expectedActor);
    expect(result).toEqual({ id: 'project-1' });
  });

  it('create delegates with the dto and actor', async () => {
    const dto = { name: 'Chantier A' } as never;
    service.create.mockResolvedValue({ id: 'project-1' } as never);

    const result = await controller.create(dto, user);

    expect(service.create).toHaveBeenCalledWith(dto, expectedActor);
    expect(result).toEqual({ id: 'project-1' });
  });

  it('update delegates with id, dto and actor', async () => {
    const dto = { name: 'Chantier renomme' } as never;
    service.update.mockResolvedValue({ id: 'project-1' } as never);

    const result = await controller.update('project-1', dto, user);

    expect(service.update).toHaveBeenCalledWith(
      'project-1',
      dto,
      expectedActor,
    );
    expect(result).toEqual({ id: 'project-1' });
  });

  it('updateProgress delegates with id, dto and actor', async () => {
    const dto = { progress: 50 } as never;
    service.updateProgress.mockResolvedValue({ id: 'project-1' } as never);

    const result = await controller.updateProgress('project-1', dto, user);

    expect(service.updateProgress).toHaveBeenCalledWith(
      'project-1',
      dto,
      expectedActor,
    );
    expect(result).toEqual({ id: 'project-1' });
  });

  it('listTasks delegates with project id and actor', async () => {
    service.listTasks.mockResolvedValue(['task'] as never);

    const result = await controller.listTasks('project-1', user);

    expect(service.listTasks).toHaveBeenCalledWith('project-1', expectedActor);
    expect(result).toEqual(['task']);
  });

  it('createTask delegates with project id, dto and actor', async () => {
    const dto = { title: 'Task' } as never;
    service.createTask.mockResolvedValue({ id: 'task-1' } as never);

    const result = await controller.createTask('project-1', dto, user);

    expect(service.createTask).toHaveBeenCalledWith(
      'project-1',
      dto,
      expectedActor,
    );
    expect(result).toEqual({ id: 'task-1' });
  });

  it('updateTask delegates with project id, task id, dto and actor', async () => {
    const dto = { title: 'Task updated' } as never;
    service.updateTask.mockResolvedValue({ id: 'task-1' } as never);

    const result = await controller.updateTask(
      'project-1',
      'task-1',
      dto,
      user,
    );

    expect(service.updateTask).toHaveBeenCalledWith(
      'project-1',
      'task-1',
      dto,
      expectedActor,
    );
    expect(result).toEqual({ id: 'task-1' });
  });

  it('removeTask delegates with project id, task id and actor', async () => {
    service.removeTask.mockResolvedValue(undefined as never);

    const result = await controller.removeTask('project-1', 'task-1', user);

    expect(service.removeTask).toHaveBeenCalledWith(
      'project-1',
      'task-1',
      expectedActor,
    );
    expect(result).toBeUndefined();
  });

  it('getReport delegates with project id, actor and email, and sets PDF headers', async () => {
    const stream = { pipe: jest.fn() } as never;
    reportService.buildReport.mockResolvedValue({
      stream,
      filename: 'rapport-CH-001.pdf',
    });
    const res = { set: jest.fn() } as unknown as jest.Mocked<Response>;

    const result = await controller.getReport('project-1', user, res);

    expect(reportService.buildReport).toHaveBeenCalledWith(
      'project-1',
      expectedActor,
      user.email,
    );
    expect(res.set).toHaveBeenCalledWith({
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="rapport-CH-001.pdf"',
    });
    expect(result.getStream()).toBe(stream);
  });

  it('getActivityLog delegates with project id and actor', async () => {
    service.getActivityLog.mockResolvedValue(['entry'] as never);

    const result = await controller.getActivityLog('project-1', user);

    expect(service.getActivityLog).toHaveBeenCalledWith(
      'project-1',
      expectedActor,
    );
    expect(result).toEqual(['entry']);
  });

  it('listExpenses delegates with project id and actor', async () => {
    service.listExpenses.mockResolvedValue(['expense'] as never);

    const result = await controller.listExpenses('project-1', user);

    expect(service.listExpenses).toHaveBeenCalledWith(
      'project-1',
      expectedActor,
    );
    expect(result).toEqual(['expense']);
  });

  it('createExpense delegates with project id, dto and actor', async () => {
    const dto = { amount: 100 } as never;
    service.createExpense.mockResolvedValue({ id: 'expense-1' } as never);

    const result = await controller.createExpense('project-1', dto, user);

    expect(service.createExpense).toHaveBeenCalledWith(
      'project-1',
      dto,
      expectedActor,
    );
    expect(result).toEqual({ id: 'expense-1' });
  });

  it('removeExpense delegates with project id, expense id and actor', async () => {
    service.removeExpense.mockResolvedValue(undefined as never);

    const result = await controller.removeExpense(
      'project-1',
      'expense-1',
      user,
    );

    expect(service.removeExpense).toHaveBeenCalledWith(
      'project-1',
      'expense-1',
      expectedActor,
    );
    expect(result).toBeUndefined();
  });
});
