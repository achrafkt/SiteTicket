import { BadRequestException } from '@nestjs/common';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import type { ProjectHubAccessService } from '../project-hub/project-hub-access.service';
import { PlansController } from './plans.controller';
import { PlansService } from './plans.service';

// Thin delegation layer over PlansService, plus the controller's own guard
// logic (RBAC checks before delegating, missing-file rejection).
describe('PlansController', () => {
  let plansService: jest.Mocked<PlansService>;
  let access: jest.Mocked<ProjectHubAccessService>;
  let controller: PlansController;

  const user: AuthenticatedUser = {
    sub: 'user-1',
    email: 'user@example.com',
    role: 'conducteur_travaux',
  };

  beforeEach(() => {
    plansService = {
      findAllForProject: jest.fn(),
      create: jest.fn(),
      remove: jest.fn(),
    } as unknown as jest.Mocked<PlansService>;
    access = {
      assertCanView: jest.fn(),
      assertCanManageField: jest.fn(),
    } as unknown as jest.Mocked<ProjectHubAccessService>;

    controller = new PlansController(plansService, access);
  });

  it('findAll checks view access then delegates to the service', async () => {
    plansService.findAllForProject.mockResolvedValue(['plan'] as never);

    const result = await controller.findAll('project-1', user);

    expect(access.assertCanView).toHaveBeenCalledWith('project-1', {
      id: 'user-1',
      role: 'conducteur_travaux',
    });
    expect(plansService.findAllForProject).toHaveBeenCalledWith('project-1');
    expect(result).toEqual(['plan']);
  });

  it('create checks field-management access, rejects a missing file, then delegates', async () => {
    await expect(
      controller.create('project-1', undefined as never, 'Plan A', 'Élec', 'v1', user),
    ).rejects.toThrow(BadRequestException);

    expect(access.assertCanManageField).toHaveBeenCalledWith('project-1', {
      id: 'user-1',
      role: 'conducteur_travaux',
    });
    expect(plansService.create).not.toHaveBeenCalled();
  });

  it('create delegates to the service when a file is provided', async () => {
    const file = { buffer: Buffer.from('x'), mimetype: 'application/pdf' } as Express.Multer.File;
    plansService.create.mockResolvedValue({ id: 'plan-1' } as never);

    const result = await controller.create('project-1', file, 'Plan A', 'Élec', 'v1', user);

    expect(plansService.create).toHaveBeenCalledWith(
      'project-1',
      file,
      { name: 'Plan A', discipline: 'Élec', version: 'v1' },
      'user-1',
    );
    expect(result).toEqual({ id: 'plan-1' });
  });

  it('remove checks field-management access then delegates to the service', async () => {
    plansService.remove.mockResolvedValue({ success: true, unpinnedTicketCount: 2 } as never);

    const result = await controller.remove('project-1', 'plan-1', user);

    expect(access.assertCanManageField).toHaveBeenCalledWith('project-1', {
      id: 'user-1',
      role: 'conducteur_travaux',
    });
    expect(plansService.remove).toHaveBeenCalledWith('project-1', 'plan-1');
    expect(result).toEqual({ success: true, unpinnedTicketCount: 2 });
  });
});
